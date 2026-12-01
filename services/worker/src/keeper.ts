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

import { createPublicClient, createWalletClient, defineChain, http, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CURATED_QUOTES_99901, findCuratedAsset, UNISWAP_V4_99901 } from "@sent/config";
import {
  protocolFeeVaultAbi,
  sentFactoryAbi,
  sentHookAbi,
  sentRouterAbi,
  sentVaultAbi,
} from "@sent/contracts";
import type { Database } from "@sent/database";
import { listAllMarkets } from "@sent/database";
import type { Logger } from "@sent/observability/logger";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as const;

interface VaultStaticMeta {
  readonly requiresSwap: boolean;
  readonly creatorTotalBps: number;
  readonly buybackBps: number;
  readonly holderBps: number;
  readonly rewardToken: `0x${string}`;
  readonly tokenIs0: boolean;
  readonly poolKey: RewardRoutePoolKey;
}

const vaultMetaCache = new Map<string, VaultStaticMeta>();
const publicClientCache = new Map<string, PublicClient>();

function getBatchedPublicClient(chainId: number, rpcUrl: string): PublicClient {
  const key = `${chainId}:${rpcUrl}`;
  const existing = publicClientCache.get(key);
  if (existing !== undefined) return existing;
  const chain = defineChain({
    id: chainId,
    name: `Elysium-${chainId}`,
    nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
    contracts: { multicall3: { address: UNISWAP_V4_99901.multicall3 } },
  });
  const client = createPublicClient({
    chain,
    transport: http(rpcUrl, { retryCount: 2, retryDelay: 500 }),
    batch: { multicall: { batchSize: 4096, wait: 16 } },
  });
  publicClientCache.set(key, client);
  return client;
}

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
  if (minFlushUsd === 0) return 0n;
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

export async function runKeeperTick(
  db: Database,
  cfg: KeeperRunConfig,
  log?: Logger,
): Promise<KeeperTickResult> {
  const publicClient = getBatchedPublicClient(cfg.chainId, cfg.rpcUrl);
  const walletClient =
    cfg.privateKey !== null
      ? createWalletClient({
          account: privateKeyToAccount(cfg.privateKey),
          transport: http(cfg.rpcUrl, { retryCount: 2, retryDelay: 500 }),
        })
      : null;

  const [markets, usdPrices] = await Promise.all([listAllMarkets(db), getCachedQuoteUsdPrices()]);
  let vaultsFlushed = 0;

  // Per-tick cache for factory.maxSwapChunk(quote) so we read once per quote asset
  const maxChunkCache = new Map<string, bigint>();
  const getMaxChunk = async (quote: `0x${string}`): Promise<bigint> => {
    const key = quote.toLowerCase();
    const cached = maxChunkCache.get(key);
    if (cached !== undefined) return cached;
    const val = await publicClient.readContract({
      address: cfg.factory,
      abi: sentFactoryAbi,
      functionName: "maxSwapChunk",
      args: [quote],
    });
    maxChunkCache.set(key, val);
    return val;
  };

  // Batch pending vault fee + quote buffer reads in chunks of 50 vaults (2 HTTP calls per 100 pools instead of 100).
  const VAULT_SCAN_CHUNK_SIZE = 50;
  const vaultMarkets = markets.filter(
    (m): m is (typeof markets)[number] & { vault: `0x${string}` } => m.vault !== null,
  );
  const flushCandidates: Array<{
    market: (typeof vaultMarkets)[number];
    pendingHook: bigint;
    pendingBuffer: bigint;
  }> = [];

  for (let offset = 0; offset < vaultMarkets.length; offset += VAULT_SCAN_CHUNK_SIZE) {
    const chunk = vaultMarkets.slice(offset, offset + VAULT_SCAN_CHUNK_SIZE);
    try {
      const calls = chunk.flatMap((m) => [
        {
          address: cfg.hook,
          abi: sentHookAbi,
          functionName: "pendingVaultFees" as const,
          args: [m.poolId] as const,
        },
        {
          address: m.vault,
          abi: sentVaultAbi,
          functionName: "pendingQuoteBuffer" as const,
        },
      ]);
      const results = await publicClient.multicall({ contracts: calls, allowFailure: true });
      for (let i = 0; i < chunk.length; i++) {
        const m = chunk[i]!;
        const hookRes = results[i * 2];
        const bufRes = results[i * 2 + 1];
        if (hookRes?.status !== "success" || bufRes?.status !== "success") continue;
        const pendingHook = typeof hookRes.result === "bigint" ? hookRes.result : 0n;
        const pendingBuffer = typeof bufRes.result === "bigint" ? bufRes.result : 0n;
        const available = pendingHook + pendingBuffer;
        const quoteDecimals = findCuratedAsset(m.quote)?.decimals ?? 18;
        const quotePrice = usdPrices[m.quote.toLowerCase()] ?? null;
        const threshold = computeFlushThresholdWei(
          quoteDecimals,
          quotePrice,
          cfg.minFlushUsd,
          cfg.minFlushQuoteWei,
        );
        if (available < threshold || available <= 0n || walletClient === null) continue;
        flushCandidates.push({ market: m, pendingHook, pendingBuffer });
      }
    } catch (err) {
      log?.warn("keeper_vault_scan_failed", {
        offset,
        count: chunk.length,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  for (const { market: m, pendingHook, pendingBuffer } of flushCandidates) {
    if (walletClient === null) break;
    try {

      const vaultKey = m.vault.toLowerCase();
      let staticMeta = vaultMetaCache.get(vaultKey);
      if (staticMeta === undefined) {
        const [requiresSwap, creatorTotalBps, buybackBps, holderBps, rewardToken, tokenIs0, poolKey] =
          await Promise.all([
            publicClient.readContract({ address: m.vault, abi: sentVaultAbi, functionName: "requiresSwapOnFlush" }),
            publicClient.readContract({ address: m.vault, abi: sentVaultAbi, functionName: "creatorTotalBps" }),
            publicClient.readContract({ address: m.vault, abi: sentVaultAbi, functionName: "buybackBurnBps" }),
            publicClient.readContract({ address: m.vault, abi: sentVaultAbi, functionName: "holderBps" }),
            publicClient.readContract({ address: m.vault, abi: sentVaultAbi, functionName: "rewardToken" }),
            publicClient.readContract({ address: m.vault, abi: sentVaultAbi, functionName: "tokenIs0" }),
            publicClient.readContract({
              address: cfg.hook,
              abi: sentHookAbi,
              functionName: "getPoolKey",
              args: [m.poolId],
            }),
          ]);
        staticMeta = {
          requiresSwap,
          creatorTotalBps,
          buybackBps,
          holderBps,
          rewardToken,
          tokenIs0,
          poolKey,
        };
        vaultMetaCache.set(vaultKey, staticMeta);
      }

      const maxChunk = await getMaxChunk(m.quote);
      const effectivePull = computeEffectiveFlushAmount(
        pendingHook,
        pendingBuffer,
        maxChunk,
        staticMeta.requiresSwap,
      );
      if (effectivePull <= 0n) continue;

      const { buybackQuote, holderQuote } = computeVaultFlushSplits(
        effectivePull,
        staticMeta.creatorTotalBps,
        staticMeta.buybackBps,
        staticMeta.holderBps,
      );

      let minBuybackOut = 0n;
      let minRewardOut = 0n;

      if (cfg.router !== null && buybackQuote > 0n) {
        const sim = await publicClient.simulateContract({
          address: cfg.router,
          abi: sentRouterAbi,
          functionName: "quoteExactIn",
          args: [staticMeta.poolKey, !staticMeta.tokenIs0, buybackQuote],
        });
        minBuybackOut = computeMinOut(sim.result[0], cfg.maxSlippageBps);
      }

      if (
        cfg.router !== null &&
        holderQuote > 0n &&
        staticMeta.rewardToken.toLowerCase() !== m.quote.toLowerCase()
      ) {
        const route = await publicClient.readContract({
          address: cfg.factory,
          abi: sentFactoryAbi,
          functionName: "getRewardRoute",
          args: [m.quote, staticMeta.rewardToken],
        });
        if (!route.enabled) continue;
        const quotedReward = await quoteRouteOut(publicClient, cfg.router, route, m.quote, holderQuote);
        minRewardOut = computeMinOut(quotedReward, cfg.maxSlippageBps);
      }

      const hash = await walletClient.writeContract({
        address: m.vault,
        abi: sentVaultAbi,
        functionName: "flush",
        args: [minBuybackOut, minRewardOut],
        chain: null,
      });
      await publicClient.waitForTransactionReceipt({ hash, timeout: 45_000 });
      vaultsFlushed += 1;
    } catch (err) {
      log?.warn("keeper_vault_flush_failed", {
        vault: m.vault,
        poolId: m.poolId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Sweep protocol fees across ALL curated Elysium quotes (50/30/20 allocation + $SENT buyback)
  let protocolQuotesCollected = 0;
  let protocolBuybacksExecuted = 0;

  if (walletClient !== null) {
    // Deduplicate quotes case-insensitively so checksummed CURATED_QUOTES_99901 and lowercase DB rows never fire twice.
    const quoteAddresses = new Set<`0x${string}`>(
      CURATED_QUOTES_99901.map((q) => q.address.toLowerCase() as `0x${string}`),
    );
    for (const m of markets) quoteAddresses.add(m.quote.toLowerCase() as `0x${string}`);
    const quoteList = Array.from(quoteAddresses);

    // Batch sentToken + all quote pendingProtocolFees & buybackBuffer reads into 1 Multicall3 request.
    let sentConfigured = false;
    const pendingProtoByQuote = new Map<string, bigint>();
    const buybackBufByQuote = new Map<string, bigint>();
    try {
      const protoCalls = [
        {
          address: cfg.protocolFeeVault,
          abi: protocolFeeVaultAbi,
          functionName: "sentToken" as const,
        },
        ...quoteList.flatMap((quoteAddr) => [
          {
            address: cfg.hook,
            abi: sentHookAbi,
            functionName: "pendingProtocolFees" as const,
            args: [quoteAddr] as const,
          },
          {
            address: cfg.protocolFeeVault,
            abi: protocolFeeVaultAbi,
            functionName: "buybackBuffer" as const,
            args: [quoteAddr] as const,
          },
        ]),
      ];
      const protoResults = await publicClient.multicall({ contracts: protoCalls, allowFailure: true });
      const sentRes = protoResults[0];
      if (sentRes?.status === "success" && typeof sentRes.result === "string") {
        sentConfigured = sentRes.result.toLowerCase() !== ZERO_ADDRESS;
      }
      for (let i = 0; i < quoteList.length; i++) {
        const qAddr = quoteList[i]!;
        const pRes = protoResults[1 + i * 2];
        const bRes = protoResults[1 + i * 2 + 1];
        if (pRes?.status === "success" && typeof pRes.result === "bigint") {
          pendingProtoByQuote.set(qAddr, pRes.result);
        }
        if (bRes?.status === "success" && typeof bRes.result === "bigint") {
          buybackBufByQuote.set(qAddr, bRes.result);
        }
      }
    } catch (err) {
      log?.warn("keeper_protocol_scan_failed", {
        quotes: quoteList.length,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    for (const quoteAddr of quoteList) {
      try {
        const meta = findCuratedAsset(quoteAddr);
        const decimals = meta?.decimals ?? 18;
        const usdPrice = usdPrices[quoteAddr] ?? null;
        const threshold = computeFlushThresholdWei(
          decimals,
          usdPrice,
          cfg.minFlushUsd,
          cfg.minFlushQuoteWei,
        );

        // Permissionless 50/30/20 collection works even before $SENT token is launched
        const pendingProto = pendingProtoByQuote.get(quoteAddr) ?? 0n;
        let collectedNow = false;
        if (pendingProto >= threshold && pendingProto > 0n) {
          const hash = await walletClient.writeContract({
            address: cfg.protocolFeeVault,
            abi: protocolFeeVaultAbi,
            functionName: "collectAndAllocate",
            args: [quoteAddr],
            chain: null,
          });
          await publicClient.waitForTransactionReceipt({ hash, timeout: 45_000 });
          protocolQuotesCollected += 1;
          collectedNow = true;
        }

        if (!sentConfigured) continue;

        const buf = collectedNow
          ? await publicClient.readContract({
              address: cfg.protocolFeeVault,
              abi: protocolFeeVaultAbi,
              functionName: "buybackBuffer",
              args: [quoteAddr],
            })
          : (buybackBufByQuote.get(quoteAddr) ?? 0n);
        if (buf < threshold || buf <= 0n) continue;

        const maxChunk = await getMaxChunk(quoteAddr);
        const swapAmt = maxChunk > 0n && buf > maxChunk ? maxChunk : buf;
        if (swapAmt <= 0n) continue;

        // Simulate executeSentBuyback directly as the keeper account for exact fee-exempt multi-hop output
        const simBuyback = await publicClient.simulateContract({
          account: walletClient.account,
          address: cfg.protocolFeeVault,
          abi: protocolFeeVaultAbi,
          functionName: "executeSentBuyback",
          args: [quoteAddr, swapAmt, 0n],
        });
        const quotedSentOut = simBuyback.result;
        if (quotedSentOut <= 0n) continue;
        const minSentOut = computeMinOut(quotedSentOut, cfg.maxSlippageBps);

        const hash = await walletClient.writeContract({
          address: cfg.protocolFeeVault,
          abi: protocolFeeVaultAbi,
          functionName: "executeSentBuyback",
          args: [quoteAddr, swapAmt, minSentOut],
          chain: null,
        });
        await publicClient.waitForTransactionReceipt({ hash, timeout: 45_000 });
        protocolBuybacksExecuted += 1;
      } catch (err) {
        log?.warn("keeper_protocol_sweep_failed", {
          quote: quoteAddr,
          error: err instanceof Error ? err.message : String(err),
        });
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
