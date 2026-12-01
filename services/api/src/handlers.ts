/**
 * SENT v2 — pure HTTP API handlers for Kinetiq Elysium (99901 / 99801).
 */

import { formatUnits } from "viem";
import {
  CURATED_QUOTES_99901,
  PROTOCOL_CONSTANTS,
  RELAY_BRIDGE_URL,
  STOCK_REWARDS_99901,
  UNISWAP_V4_99901,
  findCuratedAsset,
} from "@sent/config";
import type {
  CandleRow,
  DexScreenerSwapRow,
  FlywheelSummary,
  MarketRow,
  SwapRow,
  VaultEventRow,
} from "@sent/database";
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
let inFlightPrices: Promise<PriceSnapshot> | null = null;
const PRICE_TTL_MS = 30_000;
const PRICE_ERROR_BACKOFF_MS = 5_000;

/**
 * Fetches live USD spot mid-prices for all curated Elysium quotes/stocks from HyperCore (`allMids`).
 * Cached for 30s in-memory with single-flight coalescing; fails softly so API never stalls.
 */
export async function getLiveAssetPrices(): Promise<PriceSnapshot> {
  const now = Date.now();
  if (cachedPrices !== null && now - lastPriceFetchMs < PRICE_TTL_MS) {
    return cachedPrices;
  }
  if (inFlightPrices !== null) return inFlightPrices;

  inFlightPrices = (async () => {
    const byAddress: Record<string, number> = {};
    const bySymbol: Record<string, number> = {};

    for (const asset of CURATED_QUOTES_99901) {
      if (asset.kind === "stable") {
        byAddress[asset.address.toLowerCase()] = 1;
        bySymbol[asset.symbol] = 1;
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4_000);
    try {
      const res = await fetch("https://api.hyperliquid.xyz/info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "allMids" }),
        signal: controller.signal,
      });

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
    } finally {
      clearTimeout(timer);
    }

    // Back off retries for 5s on HyperCore outage so traffic doesn't stall 4s per request
    lastPriceFetchMs = now - PRICE_TTL_MS + PRICE_ERROR_BACKOFF_MS;
    if (cachedPrices !== null) return cachedPrices;
    return { updatedAt: Math.floor(now / 1000), byAddress, bySymbol };
  })().finally(() => {
    inFlightPrices = null;
  });

  return inFlightPrices;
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
        buybackSpentQuote: (q.buybackSpentQuote ?? 0n).toString(),
        pendingBuybackQuote: (q.pendingBuybackQuote ?? q.buybackQuote).toString(),
        marketingQuote: q.marketingQuote.toString(),
        treasuryQuote: q.treasuryQuote.toString(),
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Screener, Bot & GMGN Metadata / Image / TokenList / DexScreener Adapters
// ---------------------------------------------------------------------------

export interface ParsedMarketMetadata {
  readonly image: string | null;
  readonly description: string | null;
  readonly twitter: string | null;
  readonly website: string | null;
  readonly telegram: string | null;
}

const DATA_IMAGE_RE = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i;
const CONTROL_OR_SPACE_RE = /[\r\n\x00-\x1f\x7f\s]/;
const SAFE_IPFS_PATH_RE = /^[A-Za-z0-9._/-]+$/;

function safeHttpLink(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const t = val.trim();
  if (!t || CONTROL_OR_SPACE_RE.test(t)) return null;
  try {
    const parsed = new URL(t);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function safeIpfsCid(raw: string): string | null {
  const cid = raw.slice("ipfs://".length).replace(/^\/+/, "");
  if (!cid || cid.includes("..") || !SAFE_IPFS_PATH_RE.test(cid)) return null;
  return cid;
}

function safeImageSource(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const t = val.trim();
  if (!t) return null;
  if (DATA_IMAGE_RE.test(t)) return t;
  if (t.startsWith("ipfs://")) {
    const cid = safeIpfsCid(t);
    return cid !== null ? `ipfs://${cid}` : null;
  }
  return safeHttpLink(t);
}

/** Fast check whether a market metadataUri carries a valid image without allocating a decoded Buffer. */
export function hasMarketImage(metadataUri: string): boolean {
  const { image } = parseMarketMetadataUri(metadataUri);
  return image !== null;
}

export function parseMarketMetadataUri(uri: string | null | undefined): ParsedMarketMetadata {
  const empty: ParsedMarketMetadata = {
    image: null,
    description: null,
    twitter: null,
    website: null,
    telegram: null,
  };
  if (!uri) return empty;
  const trimmed = uri.trim();
  if (!trimmed) return empty;

  if (
    DATA_IMAGE_RE.test(trimmed) ||
    trimmed.startsWith("ipfs://") ||
    (/\.(png|jpg|jpeg|webp|gif)(\?.*)?$/i.test(trimmed) && safeHttpLink(trimmed) !== null)
  ) {
    return { ...empty, image: safeImageSource(trimmed) };
  }

  let jsonText: string | null = null;
  if (trimmed.startsWith("{")) {
    jsonText = trimmed;
  } else if (trimmed.startsWith("data:application/json;utf8,")) {
    try {
      jsonText = decodeURIComponent(trimmed.slice("data:application/json;utf8,".length));
    } catch {
      return empty;
    }
  } else if (trimmed.startsWith("data:application/json;base64,")) {
    try {
      jsonText = Buffer.from(trimmed.slice("data:application/json;base64,".length), "base64").toString(
        "utf8",
      );
    } catch {
      return empty;
    }
  }

  if (!jsonText) return empty;
  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    return {
      image: safeImageSource(parsed.image),
      description:
        typeof parsed.description === "string" && parsed.description.trim()
          ? parsed.description.trim()
          : null,
      twitter: safeHttpLink(parsed.twitter),
      website: safeHttpLink(parsed.website),
      telegram: safeHttpLink(parsed.telegram),
    };
  } catch {
    return empty;
  }
}

export type DecodedMarketImage =
  | { readonly kind: "buffer"; readonly contentType: string; readonly body: Buffer }
  | { readonly kind: "redirect"; readonly url: string };

/** Extracts a renderable binary image or canonical HTTPS redirect from a market's on-chain metadataUri. */
export function decodeMarketImage(metadataUri: string): DecodedMarketImage | null {
  const { image } = parseMarketMetadataUri(metadataUri);
  if (!image) return null;
  const dataMatch = DATA_IMAGE_RE.exec(image);
  if (dataMatch) {
    const rawType = dataMatch[1]!.toLowerCase();
    const contentType = rawType === "image/jpg" ? "image/jpeg" : rawType;
    const body = Buffer.from(dataMatch[2]!, "base64");
    if (body.length === 0) return null;
    return { kind: "buffer", contentType, body };
  }
  if (image.startsWith("ipfs://")) {
    const cid = safeIpfsCid(image);
    if (!cid) return null;
    return { kind: "redirect", url: `https://ipfs.io/ipfs/${cid}` };
  }
  const safeUrl = safeHttpLink(image);
  if (safeUrl !== null) {
    return { kind: "redirect", url: safeUrl };
  }
  return null;
}

export function buildMarketMetadataJson(market: MarketRow, chainId: number, apiBaseUrl: string) {
  const parsed = parseMarketMetadataUri(market.metadataUri);
  const quoteMeta = findCuratedAsset(market.quote);
  const rewardMeta = findCuratedAsset(market.rewardToken);
  const hasImage = hasMarketImage(market.metadataUri);
  const imageUrl = hasImage ? `${apiBaseUrl}/v1/markets/${market.token}/image` : null;

  return {
    name: market.name,
    symbol: market.symbol,
    decimals: 18,
    address: market.token,
    chainId,
    description:
      parsed.description ??
      `${market.name} ($${market.symbol}) launched on SENT Markets (Uniswap V4, Kinetiq Elysium ${chainId}).`,
    image: imageUrl,
    logoURI: imageUrl,
    external_url: `https://sentmarkets.com/t/${market.token}`,
    extensions: {
      poolId: market.poolId,
      vault: market.vault,
      quote: market.quote,
      quoteSymbol: quoteMeta?.symbol ?? "QUOTE",
      rewardToken: market.rewardToken,
      rewardSymbol: rewardMeta?.symbol ?? quoteMeta?.symbol ?? "QUOTE",
      twitter: parsed.twitter,
      website: parsed.website,
      telegram: parsed.telegram,
    },
  };
}

export function buildTokenList(markets: readonly MarketRow[], chainId: number, apiBaseUrl: string) {
  return {
    name: "SENT Markets Elysium",
    timestamp: new Date().toISOString(),
    version: { major: 1, minor: 0, patch: markets.length },
    logoURI: "https://sentmarkets.com/opengraph-image.png",
    keywords: ["sent", "elysium", "kinetiq", "uniswap-v4", "launchpad"],
    tokens: markets.map((m) => {
      const hasImage = hasMarketImage(m.metadataUri);
      return {
        chainId,
        address: m.token,
        name: m.name,
        symbol: m.symbol,
        decimals: 18,
        ...(hasImage ? { logoURI: `${apiBaseUrl}/v1/markets/${m.token}/image` } : {}),
      };
    }),
  };
}

export function formatDexScreenerAsset(address: string, market: MarketRow | null) {
  if (market !== null) {
    const totalWei = PROTOCOL_CONSTANTS.totalSupplyWei;
    const circulatingWei = market.totalBurned < totalWei ? totalWei - market.totalBurned : 0n;
    return {
      asset: {
        id: market.token.toLowerCase(),
        name: market.name,
        symbol: market.symbol,
        decimals: 18,
        totalSupply: formatUnits(totalWei, 18),
        circulatingSupply: formatUnits(circulatingWei, 18),
      },
    };
  }
  const curated = findCuratedAsset(address);
  if (!curated) return null;
  return {
    asset: {
      id: curated.address.toLowerCase(),
      name: curated.name,
      symbol: curated.symbol,
      decimals: curated.decimals,
    },
  };
}

export function formatDexScreenerPair(market: MarketRow, factory: `0x${string}`) {
  const asset0Id = (market.tokenIs0 ? market.token : market.quote).toLowerCase();
  const asset1Id = (market.tokenIs0 ? market.quote : market.token).toLowerCase();
  return {
    pair: {
      id: market.poolId.toLowerCase(),
      dexKey: "sent-v4",
      asset0Id,
      asset1Id,
      factoryAddress: factory.toLowerCase(),
      createdAtBlockNumber: Number(market.launchedAtBlock),
      createdAtBlockTimestamp: market.launchedAt,
      feeBps: Math.round((market.creatorFeePips + market.protocolFeePips) / 100),
    },
  };
}

export function formatDexScreenerSwapEvent(row: DexScreenerSwapRow) {
  const tokenQty = formatUnits(row.tokenAmount, 18);
  const quoteQty = formatUnits(row.quoteAmount, row.quoteDecimals);
  // isBuy: trader pays quote, receives token. Sell: trader pays token, receives quote.
  const tokenIn = row.isBuy ? "0" : tokenQty;
  const tokenOut = row.isBuy ? tokenQty : "0";
  const quoteIn = row.isBuy ? quoteQty : "0";
  const quoteOut = row.isBuy ? "0" : quoteQty;

  const asset0In = row.tokenIs0 ? tokenIn : quoteIn;
  const asset0Out = row.tokenIs0 ? tokenOut : quoteOut;
  const asset1In = row.tokenIs0 ? quoteIn : tokenIn;
  const asset1Out = row.tokenIs0 ? quoteOut : tokenOut;

  return {
    eventType: "swap" as const,
    block: {
      blockNumber: Number(row.blockNumber),
      blockTimestamp: row.timestamp,
    },
    txnId: row.txHash,
    txnIndex: 0,
    eventIndex: row.logIndex,
    maker: row.sender,
    pairId: row.poolId,
    asset0In,
    asset0Out,
    asset1In,
    asset1Out,
    priceNative: formatUnits(row.priceWad, 18),
  };
}
