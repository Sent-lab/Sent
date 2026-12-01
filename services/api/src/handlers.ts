/**
 * SENT v2 — pure HTTP API handlers for Kinetiq Elysium (99901 / 99801).
 */

import {
  CURATED_QUOTES_99901,
  PROTOCOL_CONSTANTS,
  RELAY_BRIDGE_URL,
  STOCK_REWARDS_99901,
  UNISWAP_V4_99901,
  findCuratedAsset,
} from "@sent/config";
import type { CandleRow, FlywheelSummary, MarketRow, SwapRow, VaultEventRow } from "@sent/database";
import { graduationProgressBps, tickToMarketCapQuote, tickToPriceQuotePerToken } from "@sent/economics";

export interface MarketView {
  readonly poolId: `0x${string}`;
  readonly token: `0x${string}`;
  readonly vault: `0x${string}` | null;
  readonly creator: `0x${string}`;
  readonly quote: `0x${string}`;
  readonly quoteSymbol: string;
  readonly quoteDecimals: number;
  readonly rewardToken: `0x${string}`;
  readonly rewardSymbol: string;
  readonly tokenIs0: boolean;
  readonly name: string;
  readonly symbol: string;
  readonly metadataUri: string;
  readonly creatorFeePips: number;
  readonly protocolFeePips: number;
  readonly earlyBuyFeeStartPips: number;
  readonly earlyBuyFeeWindow: number;
  readonly feeLocked: boolean;
  readonly creatorBps: number;
  readonly buybackBurnBps: number;
  readonly holderBps: number;
  readonly startTick: number;
  readonly graduationTick: number;
  readonly currentTick: number;
  readonly graduated: boolean;
  readonly graduatedAt: number | null;
  readonly graduationProgressBps: number;
  readonly priceQuote: number;
  readonly marketCapQuote: number;
  readonly volumeQuote: string;
  readonly totalBurned: string;
  readonly totalDividends: string;
  readonly swapCount: number;
  readonly launchedAt: number;
}

export function toMarketView(m: MarketRow): MarketView {
  const quoteMeta = findCuratedAsset(m.quote);
  const rewardMeta = findCuratedAsset(m.rewardToken);
  return {
    poolId: m.poolId,
    token: m.token,
    vault: m.vault,
    creator: m.creator,
    quote: m.quote,
    quoteSymbol: quoteMeta?.symbol ?? "QUOTE",
    quoteDecimals: m.quoteDecimals,
    rewardToken: m.rewardToken,
    rewardSymbol: rewardMeta?.symbol ?? quoteMeta?.symbol ?? "QUOTE",
    tokenIs0: m.tokenIs0,
    name: m.name,
    symbol: m.symbol,
    metadataUri: m.metadataUri,
    creatorFeePips: m.creatorFeePips,
    protocolFeePips: m.protocolFeePips,
    earlyBuyFeeStartPips: m.earlyBuyFeeStartPips,
    earlyBuyFeeWindow: m.earlyBuyFeeWindow,
    feeLocked: m.feeLocked,
    creatorBps: m.creatorBps,
    buybackBurnBps: m.buybackBurnBps,
    holderBps: m.holderBps,
    startTick: m.startTick,
    graduationTick: m.graduationTick,
    currentTick: m.currentTick,
    graduated: m.graduated,
    graduatedAt: m.graduatedAt,
    graduationProgressBps: m.graduated
      ? 10_000
      : graduationProgressBps(m.currentTick, m.startTick, m.graduationTick, m.tokenIs0),
    priceQuote: tickToPriceQuotePerToken(m.currentTick, m.quoteDecimals, m.tokenIs0),
    marketCapQuote: tickToMarketCapQuote(m.currentTick, m.quoteDecimals, m.tokenIs0),
    volumeQuote: m.volumeQuote.toString(),
    totalBurned: m.totalBurned.toString(),
    totalDividends: m.totalDividends.toString(),
    swapCount: m.swapCount,
    launchedAt: m.launchedAt,
  };
}

export function buildConfigResponse(cfg: {
  chainId: number;
  factory: `0x${string}`;
  hook: `0x${string}`;
  router: `0x${string}` | null;
  protocolFeeVault: `0x${string}`;
}) {
  return {
    chainId: cfg.chainId,
    contracts: {
      factory: cfg.factory,
      hook: cfg.hook,
      router: cfg.router,
      protocolFeeVault: cfg.protocolFeeVault,
      uniswapV4: UNISWAP_V4_99901,
    },
    protocol: {
      launchFeeWei: PROTOCOL_CONSTANTS.launchFeeWei.toString(),
      protocolFeePips: PROTOCOL_CONSTANTS.defaultProtocolFeePips,
      maxCreatorFeePips: PROTOCOL_CONSTANTS.maxCreatorFeePips,
      maxEarlyBuyFeePips: PROTOCOL_CONSTANTS.maxEarlyBuyFeePips,
      maxEarlyBuyWindowSec: PROTOCOL_CONSTANTS.maxEarlyBuyWindowSec,
      dividendStreamDurationSec: PROTOCOL_CONSTANTS.dividendStreamDurationSec,
      flywheelSplitBps: {
        buybackBurnSent: PROTOCOL_CONSTANTS.protocolBuybackBps,
        marketing: PROTOCOL_CONSTANTS.protocolMarketingBps,
        treasury: PROTOCOL_CONSTANTS.protocolTreasuryBps,
      },
    },
    quotes: CURATED_QUOTES_99901,
    stockRewards: STOCK_REWARDS_99901,
    bridgeUrl: RELAY_BRIDGE_URL,
  };
}

export function formatSwapView(s: SwapRow) {
  return {
    blockNumber: s.blockNumber.toString(),
    logIndex: s.logIndex,
    txHash: s.txHash,
    poolId: s.poolId,
    sender: s.sender,
    side: s.isBuy ? "BUY" : "SELL",
    quoteAmount: s.quoteAmount.toString(),
    tokenAmount: s.tokenAmount.toString(),
    protocolFee: s.protocolFee.toString(),
    vaultFee: s.vaultFee.toString(),
    tickAfter: s.tickAfter,
    priceWad: s.priceWad.toString(),
    timestamp: s.timestamp,
  };
}

export function formatCandleView(c: CandleRow) {
  return {
    time: c.bucket,
    open: c.open.toString(),
    high: c.high.toString(),
    low: c.low.toString(),
    close: c.close.toString(),
    volume: c.volume.toString(),
    tradeCount: c.tradeCount,
  };
}

export function formatVaultEventView(e: VaultEventRow) {
  const assetMeta = e.asset ? findCuratedAsset(e.asset) : undefined;
  return {
    blockNumber: e.blockNumber.toString(),
    logIndex: e.logIndex,
    txHash: e.txHash,
    poolId: e.poolId,
    kind: e.kind,
    actor: e.actor,
    asset: e.asset,
    assetSymbol: assetMeta?.symbol ?? null,
    assetDecimals: assetMeta?.decimals ?? 18,
    amountA: e.amountA.toString(),
    amountB: e.amountB.toString(),
    timestamp: e.timestamp,
  };
}

export interface PriceSnapshot {
  readonly updatedAt: number;
  readonly byAddress: Record<string, number>;
  readonly bySymbol: Record<string, number>;
}

let cachedPrices: PriceSnapshot | null = null;
let lastPriceFetchMs = 0;
const PRICE_TTL_MS = 30_000;

/**
 * Fetches live USD spot mid-prices for all curated Elysium quotes/stocks from HyperCore (`allMids`).
 * Cached for 30s in-memory; fails softly to last known values or USDC=$1 so API never stalls.
 */
export async function getLiveAssetPrices(): Promise<PriceSnapshot> {
  const now = Date.now();
  if (cachedPrices !== null && now - lastPriceFetchMs < PRICE_TTL_MS) {
    return cachedPrices;
  }

  const byAddress: Record<string, number> = {};
  const bySymbol: Record<string, number> = {};

  for (const asset of CURATED_QUOTES_99901) {
    if (asset.kind === "stable") {
      byAddress[asset.address.toLowerCase()] = 1;
      bySymbol[asset.symbol] = 1;
    }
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
            byAddress[asset.address.toLowerCase()] = px;
            bySymbol[asset.symbol] = px;
          }
        }
      }
      cachedPrices = { updatedAt: Math.floor(now / 1000), byAddress, bySymbol };
      lastPriceFetchMs = now;
      return cachedPrices;
    }
  } catch {
    // Graceful fallback to last cached snapshot
  }

  if (cachedPrices !== null) return cachedPrices;
  return { updatedAt: Math.floor(now / 1000), byAddress, bySymbol };
}

export function formatFlywheelView(summary: FlywheelSummary) {
  return {
    splitBps: {
      buybackBurnSent: PROTOCOL_CONSTANTS.protocolBuybackBps,
      marketing: PROTOCOL_CONSTANTS.protocolMarketingBps,
      treasury: PROTOCOL_CONSTANTS.protocolTreasuryBps,
    },
    totalSentBurned: summary.totalSentBurned.toString(),
    totalBuybackQuote: summary.totalBuybackQuote.toString(),
    totalMarketingQuote: summary.totalMarketingQuote.toString(),
    totalTreasuryQuote: summary.totalTreasuryQuote.toString(),
    burnEvents: summary.burnEvents,
    byQuote: (summary.byQuote ?? []).map((q) => {
      const meta = findCuratedAsset(q.quote);
      return {
        quote: q.quote,
        symbol: meta?.symbol ?? "QUOTE",
        decimals: meta?.decimals ?? 18,
        buybackQuote: q.buybackQuote.toString(),
        marketingQuote: q.marketingQuote.toString(),
        treasuryQuote: q.treasuryQuote.toString(),
      };
    }),
  };
}
