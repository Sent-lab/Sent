/**
 * SENT v2 — MEV-safe auto-flush & $SENT buyback keeper for Kinetiq Elysium (99901).
 *
 * Quotes every vault flush and protocol $SENT buyback against Elysium's Uniswap V4
 * Quoter before submitting with tight `minOut` slippage bounds. Handles 6/8/18-decimal
 * quote tokens via USD-normalized flush thresholds, respects `pendingQuoteBuffer` and
 * `factory.maxSwapChunk(quote)`, supports 1-hop and 2-hop `factory.getRewardRoute`
 * swaps, and sweeps protocol fees across all curated Elysium quotes.
 *
 * Runs watch-only when `KEEPER_PRIVATE_KEY` is unset.
 */

import { createPublicClient, createWalletClient, http, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CURATED_QUOTES_99901, findCuratedAsset } from "@sent/config";
import {
  protocolFeeVaultAbi,
  sentFactoryAbi,
  sentHookAbi,
  sentRouterAbi,
  sentVaultAbi,
} from "@sent/contracts";
import type { Database } from "@sent/database";
import { listAllMarkets } from "@sent/database";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as const;

export interface KeeperRunConfig {
  readonly rpcUrl: string;
  readonly chainId: number;
  readonly factory: `0x${string}`;
  readonly hook: `0x${string}`;
  readonly protocolFeeVault: `0x${string}`;
  readonly router: `0x${string}` | null;
  readonly privateKey: `0x${string}` | null;
  readonly maxSlippageBps: number;
  readonly minFlushQuoteWei: bigint;
  readonly minFlushUsd: number;
}

export interface RewardRoutePoolKey {
  readonly currency0: `0x${string}`;
  readonly currency1: `0x${string}`;
  readonly fee: number;
  readonly tickSpacing: number;
  readonly hooks: `0x${string}`;
}

export interface RewardRouteConfig {
  readonly enabled: boolean;
  readonly hop1: RewardRoutePoolKey;
  readonly hasHop2: boolean;
  readonly hop2: RewardRoutePoolKey;
}

/** Applies slippage guard to a quoted output, never returning 0 when quoted > 0. */
export function computeMinOut(quotedOut: bigint, maxSlippageBps: number): bigint {
  if (quotedOut <= 0n) return 0n;
  if (maxSlippageBps < 0 || maxSlippageBps >= 10_000) {
    throw new RangeError(`invalid slippage bps: ${maxSlippageBps}`);
  }
  const min = (quotedOut * BigInt(10_000 - maxSlippageBps)) / 10_000n;
  return min > 0n ? min : 1n;
}

/**
 * Computes minimum raw quote units required to trigger a flush.
 * Uses `minFlushUsd / usdPrice` scaled to the quote token's decimals when priced,
 * and falls back to scaling `fallback18Wei` into `decimals` when unpriced so 6/8-decimal
 * assets never inherit an 18-decimal HYPE threshold.
 */
export function computeFlushThresholdWei(
  decimals: number,
  usdPrice: number | null,
  minFlushUsd: number,
  fallback18Wei: bigint,
): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new RangeError(`invalid token decimals: ${decimals}`);
  }
  if (usdPrice !== null && Number.isFinite(usdPrice) && usdPrice > 0 && minFlushUsd > 0) {
    const tokensNeeded = minFlushUsd / usdPrice;
    const microTokens = BigInt(Math.max(1, Math.ceil(tokensNeeded * 1_000_000)));
    if (decimals >= 6) {
      return microTokens * 10n ** BigInt(decimals - 6);
    }
    const scaled = microTokens / 10n ** BigInt(6 - decimals);
    return scaled > 0n ? scaled : 1n;
  }
  if (fallback18Wei <= 0n) return 0n;
  if (decimals === 18) return fallback18Wei;
  if (decimals < 18) {
    const scaled = fallback18Wei / 10n ** BigInt(18 - decimals);
    return scaled > 0n ? scaled : 1n;
  }
  return fallback18Wei * 10n ** BigInt(decimals - 18);
}

/**
 * Mirrors SentVault.flush() pull capping: `available = pendingHook + pendingBuffer`,
 * capped to `maxSwapChunk` whenever the vault performs an AMM swap on flush.
 */
export function computeEffectiveFlushAmount(
  pendingHook: bigint,
  pendingBuffer: bigint,
  maxSwapChunk: bigint,
  needsSwap: boolean,
): bigint {
  const available = pendingHook + pendingBuffer;
  if (available <= 0n) return 0n;
  if (needsSwap && maxSwapChunk > 0n && available > maxSwapChunk) {
    return maxSwapChunk;
  }
  return available;
}

/** Computes exact buyback & holder quote legs matching SentVault.flush() arithmetic. */
export function computeVaultFlushSplits(
  pulled: bigint,
  creatorTotalBps: number,
  buybackBurnBps: number,
  holderBps: number,
): { readonly buybackQuote: bigint; readonly holderQuote: bigint } {
  if (pulled <= 0n) return { buybackQuote: 0n, holderQuote: 0n };
  const creatorAllocated = (pulled * BigInt(creatorTotalBps)) / 10_000n;
  let buybackQuote = (pulled * BigInt(buybackBurnBps)) / 10_000n;
  let holderQuote = pulled - creatorAllocated - buybackQuote;
  if (holderBps === 0 && holderQuote > 0n) {
    if (buybackBurnBps > 0) buybackQuote += holderQuote;
    holderQuote = 0n;
  }
  return { buybackQuote, holderQuote };
}

let cachedUsdByAddress: Record<string, number> = {};
let lastPriceFetchMs = 0;
const PRICE_CACHE_TTL_MS = 60_000;

async function getCachedQuoteUsdPrices(): Promise<Record<string, number>> {
  const now = Date.now();
  if (now - lastPriceFetchMs < PRICE_CACHE_TTL_MS && Object.keys(cachedUsdByAddress).length > 0) {
    return cachedUsdByAddress;
  }
  const prices: Record<string, number> = {};
  for (const asset of CURATED_QUOTES_99901) {
    if (asset.kind === "stable") prices[asset.address.toLowerCase()] = 1;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4_000);
    const res = await fetch("https://api.hyperliquid.xyz/info", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "allMids" }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const mids = (await res.json()) as Record<string, string>;
      for (const asset of CURATED_QUOTES_99901) {
        if (asset.hypercoreMarket && mids[asset.hypercoreMarket]) {
          const px = Number(mids[asset.hypercoreMarket]);
          if (Number.isFinite(px) && px > 0) {
            prices[asset.address.toLowerCase()] = px;
          }
        }
      }
      cachedUsdByAddress = prices;
      lastPriceFetchMs = now;
      return cachedUsdByAddress;
    }
  } catch {
    // Soft fallback to last cached snapshot or stablecoin defaults
  }
  if (Object.keys(cachedUsdByAddress).length > 0) return cachedUsdByAddress;
  return prices;
}

async function quoteRouteOut(
  publicClient: PublicClient,
  router: `0x${string}`,
  route: RewardRouteConfig,
  tokenIn: `0x${string}`,
  amountIn: bigint,
): Promise<bigint> {
  if (!route.enabled || amountIn <= 0n) return 0n;
  const zfo1 = route.hop1.currency0.toLowerCase() === tokenIn.toLowerCase();
  const sim1 = await publicClient.simulateContract({
    address: router,
    abi: sentRouterAbi,
    functionName: "quoteExactIn",
    args: [route.hop1, zfo1, amountIn],
  });
  const hop1Out = sim1.result[0];
  if (!route.hasHop2 || hop1Out <= 0n) return hop1Out;

  const mid = zfo1 ? route.hop1.currency1 : route.hop1.currency0;
  const zfo2 = route.hop2.currency0.toLowerCase() === mid.toLowerCase();
  const sim2 = await publicClient.simulateContract({
    address: router,
    abi: sentRouterAbi,
    functionName: "quoteExactIn",
    args: [route.hop2, zfo2, hop1Out],
  });
  return sim2.result[0];
}

export interface KeeperTickResult {
  readonly vaultsChecked: number;
  readonly vaultsFlushed: number;
  readonly protocolQuotesCollected: number;
  readonly protocolBuybacksExecuted: number;
  readonly protocolBuybackExecuted: boolean;
  readonly dryRun: boolean;
}

export async function runKeeperTick(db: Database, cfg: KeeperRunConfig): Promise<KeeperTickResult> {
  const publicClient = createPublicClient({ transport: http(cfg.rpcUrl) });
  const walletClient =
    cfg.privateKey !== null
      ? createWalletClient({
          account: privateKeyToAccount(cfg.privateKey),
          transport: http(cfg.rpcUrl),
        })
      : null;

  const [markets, usdPrices] = await Promise.all([listAllMarkets(db), getCachedQuoteUsdPrices()]);
  let vaultsFlushed = 0;

  for (const m of markets) {
    if (m.vault === null) continue;
    try {
      const [pendingHook, pendingBuffer, requiresSwap, maxChunk] = await Promise.all([
        publicClient.readContract({
          address: cfg.hook,
          abi: sentHookAbi,
          functionName: "pendingVaultFees",
          args: [m.poolId],
        }),
        publicClient.readContract({
          address: m.vault,
          abi: sentVaultAbi,
          functionName: "pendingQuoteBuffer",
        }),
        publicClient.readContract({
          address: m.vault,
          abi: sentVaultAbi,
          functionName: "requiresSwapOnFlush",
        }),
        publicClient.readContract({
          address: cfg.factory,
          abi: sentFactoryAbi,
          functionName: "maxSwapChunk",
          args: [m.quote],
        }),
      ]);

      const available = pendingHook + pendingBuffer;
      const quoteDecimals = findCuratedAsset(m.quote)?.decimals ?? 18;
      const quotePrice = usdPrices[m.quote.toLowerCase()] ?? null;
      const threshold = computeFlushThresholdWei(
        quoteDecimals,
        quotePrice,
        cfg.minFlushUsd,
        cfg.minFlushQuoteWei,
      );
      if (available < threshold || walletClient === null) continue;

      const effectivePull = computeEffectiveFlushAmount(pendingHook, pendingBuffer, maxChunk, requiresSwap);
      if (effectivePull <= 0n) continue;

      const [creatorTotalBps, buybackBps, holderBps, rewardToken, tokenIs0] = await Promise.all([
        publicClient.readContract({ address: m.vault, abi: sentVaultAbi, functionName: "creatorTotalBps" }),
        publicClient.readContract({ address: m.vault, abi: sentVaultAbi, functionName: "buybackBurnBps" }),
        publicClient.readContract({ address: m.vault, abi: sentVaultAbi, functionName: "holderBps" }),
        publicClient.readContract({ address: m.vault, abi: sentVaultAbi, functionName: "rewardToken" }),
        publicClient.readContract({ address: m.vault, abi: sentVaultAbi, functionName: "tokenIs0" }),
      ]);

      const { buybackQuote, holderQuote } = computeVaultFlushSplits(
        effectivePull,
        creatorTotalBps,
        buybackBps,
        holderBps,
      );

      let minBuybackOut = 0n;
      let minRewardOut = 0n;

      if (cfg.router !== null && buybackQuote > 0n) {
        const poolKey = await publicClient.readContract({
          address: cfg.hook,
          abi: sentHookAbi,
          functionName: "getPoolKey",
          args: [m.poolId],
        });
        const sim = await publicClient.simulateContract({
          address: cfg.router,
          abi: sentRouterAbi,
          functionName: "quoteExactIn",
          args: [poolKey, !tokenIs0, buybackQuote],
        });
        minBuybackOut = computeMinOut(sim.result[0], cfg.maxSlippageBps);
      }

      if (cfg.router !== null && holderQuote > 0n && rewardToken.toLowerCase() !== m.quote.toLowerCase()) {
        const route = await publicClient.readContract({
          address: cfg.factory,
          abi: sentFactoryAbi,
          functionName: "getRewardRoute",
          args: [m.quote, rewardToken],
        });
        if (!route.enabled) continue;
        const quotedReward = await quoteRouteOut(publicClient, cfg.router, route, m.quote, holderQuote);
        minRewardOut = computeMinOut(quotedReward, cfg.maxSlippageBps);
      }

      await walletClient.writeContract({
        address: m.vault,
        abi: sentVaultAbi,
        functionName: "flush",
        args: [minBuybackOut, minRewardOut],
        chain: null,
      });
      vaultsFlushed += 1;
    } catch {
      // Isolate individual vault failures so remaining vaults and protocol sweeps still run
    }
  }

  // Sweep protocol fees across ALL curated Elysium quotes (50/30/20 allocation + $SENT buyback)
  let protocolQuotesCollected = 0;
  let protocolBuybacksExecuted = 0;

  if (walletClient !== null) {
    const sentToken = await publicClient.readContract({
      address: cfg.protocolFeeVault,
      abi: protocolFeeVaultAbi,
      functionName: "sentToken",
    });

    const sentConfigured = sentToken.toLowerCase() !== ZERO_ADDRESS;
    const [sentQuote, sentPoolTuple, sentIs0] = sentConfigured
      ? await Promise.all([
          publicClient.readContract({
            address: cfg.protocolFeeVault,
            abi: protocolFeeVaultAbi,
            functionName: "sentQuote",
          }),
          publicClient.readContract({
            address: cfg.protocolFeeVault,
            abi: protocolFeeVaultAbi,
            functionName: "sentPoolKey",
          }),
          publicClient.readContract({
            address: cfg.protocolFeeVault,
            abi: protocolFeeVaultAbi,
            functionName: "sentIs0",
          }),
        ])
      : [ZERO_ADDRESS, null, false];

    const quoteAddresses = new Set<`0x${string}`>(CURATED_QUOTES_99901.map((q) => q.address));
    for (const m of markets) quoteAddresses.add(m.quote);

    for (const quoteAddr of quoteAddresses) {
      try {
        const meta = findCuratedAsset(quoteAddr);
        const decimals = meta?.decimals ?? 18;
        const usdPrice = usdPrices[quoteAddr.toLowerCase()] ?? null;
        const threshold = computeFlushThresholdWei(
          decimals,
          usdPrice,
          cfg.minFlushUsd,
          cfg.minFlushQuoteWei,
        );

        // Permissionless 50/30/20 collection works even before $SENT token is launched
        const pendingProto = await publicClient.readContract({
          address: cfg.hook,
          abi: sentHookAbi,
          functionName: "pendingProtocolFees",
          args: [quoteAddr],
        });
        if (pendingProto >= threshold) {
          await walletClient.writeContract({
            address: cfg.protocolFeeVault,
            abi: protocolFeeVaultAbi,
            functionName: "collectAndAllocate",
            args: [quoteAddr],
            chain: null,
          });
          protocolQuotesCollected += 1;
        }

        if (!sentConfigured || cfg.router === null || sentPoolTuple === null) continue;

        const buf = await publicClient.readContract({
          address: cfg.protocolFeeVault,
          abi: protocolFeeVaultAbi,
          functionName: "buybackBuffer",
          args: [quoteAddr],
        });
        if (buf < threshold) continue;

        const maxChunk = await publicClient.readContract({
          address: cfg.factory,
          abi: sentFactoryAbi,
          functionName: "maxSwapChunk",
          args: [quoteAddr],
        });
        const swapAmt = maxChunk > 0n && buf > maxChunk ? maxChunk : buf;
        if (swapAmt <= 0n) continue;

        let sentQuoteAmt = swapAmt;
        if (quoteAddr.toLowerCase() !== sentQuote.toLowerCase()) {
          const route = await publicClient.readContract({
            address: cfg.factory,
            abi: sentFactoryAbi,
            functionName: "getRewardRoute",
            args: [quoteAddr, sentQuote],
          });
          if (!route.enabled) continue;
          sentQuoteAmt = await quoteRouteOut(publicClient, cfg.router, route, quoteAddr, swapAmt);
          if (sentQuoteAmt <= 0n) continue;
        }

        const [c0, c1, fee, tickSpacing, hooks] = sentPoolTuple;
        const simSent = await publicClient.simulateContract({
          address: cfg.router,
          abi: sentRouterAbi,
          functionName: "quoteExactIn",
          args: [{ currency0: c0, currency1: c1, fee, tickSpacing, hooks }, !sentIs0, sentQuoteAmt],
        });
        const minSentOut = computeMinOut(simSent.result[0], cfg.maxSlippageBps);

        await walletClient.writeContract({
          address: cfg.protocolFeeVault,
          abi: protocolFeeVaultAbi,
          functionName: "executeSentBuyback",
          args: [quoteAddr, swapAmt, minSentOut],
          chain: null,
        });
        protocolBuybacksExecuted += 1;
      } catch {
        // Isolate per-quote protocol sweep errors so other quotes still execute
      }
    }
  }

  return {
    vaultsChecked: markets.length,
    vaultsFlushed,
    protocolQuotesCollected,
    protocolBuybacksExecuted,
    protocolBuybackExecuted: protocolBuybacksExecuted > 0,
    dryRun: walletClient === null,
  };
}
