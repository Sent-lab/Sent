/**
 * SENT v2 — typed API client for Kinetiq Elysium (99901 / 99801).
 */

import {
  CURATED_QUOTES_99901,
  ELYSIUM_MAINNET_CHAIN_ID,
  PROTOCOL_CONSTANTS,
  RELAY_BRIDGE_URL,
  SENT_DEPLOYMENTS,
  STOCK_REWARDS_99901,
  UNISWAP_V4_99901,
  type CuratedQuoteAsset,
} from "@sent/config";

function resolveApiUrl(): string {
  const loc = (globalThis as { location?: { hostname: string; origin: string } }).location;
  if (!loc) {
    if (process.env.INTERNAL_API_URL) return process.env.INTERNAL_API_URL;
    if (process.env.NEXT_PUBLIC_API_URL) return process.env.NEXT_PUBLIC_API_URL;
    return "http://localhost:8080";
  }
  if (process.env.NEXT_PUBLIC_API_URL) return process.env.NEXT_PUBLIC_API_URL;
  if (loc.hostname !== "localhost" && loc.hostname !== "127.0.0.1") return `${loc.origin}/api`;
  return "http://localhost:8080";
}

export const API_URL = resolveApiUrl();

export interface WireIntentRow {
  readonly label: string;
  readonly value: string;
  readonly emphasis?: "normal" | "accent" | "warning";
}

export interface WireIntent {
  readonly kind: string;
  readonly chainId: number;
  readonly to: `0x${string}`;
  readonly data: `0x${string}`;
  readonly value: string;
  readonly review: {
    readonly kind: string;
    readonly summary: string;
    readonly rows: readonly WireIntentRow[];
    readonly minimumReceived?: string;
  };
}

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

export interface SwapView {
  readonly blockNumber: string;
  readonly logIndex: number;
  readonly txHash: `0x${string}`;
  readonly poolId: `0x${string}`;
  readonly sender: `0x${string}`;
  readonly side: "BUY" | "SELL";
  readonly quoteAmount: string;
  readonly tokenAmount: string;
  readonly protocolFee: string;
  readonly vaultFee: string;
  readonly tickAfter: number;
  readonly priceWad: string;
  readonly timestamp: number;
}

export interface FlywheelQuoteView {
  readonly quote: `0x${string}`;
  readonly symbol: string;
  readonly decimals: number;
  readonly buybackQuote: string;
  readonly marketingQuote: string;
  readonly treasuryQuote: string;
}

export interface FlywheelView {
  readonly splitBps: {
    readonly buybackBurnSent: number;
    readonly marketing: number;
    readonly treasury: number;
  };
  readonly totalSentBurned: string;
  readonly totalBuybackQuote: string;
  readonly totalMarketingQuote: string;
  readonly totalTreasuryQuote: string;
  readonly burnEvents: number;
  readonly byQuote?: readonly FlywheelQuoteView[];
}

export interface AppConfig {
  readonly chainId: number;
  readonly contracts: {
    readonly factory: `0x${string}` | null;
    readonly hook: `0x${string}` | null;
    readonly router: `0x${string}` | null;
    readonly protocolFeeVault: `0x${string}` | null;
    readonly uniswapV4: typeof UNISWAP_V4_99901;
  };
  readonly protocol: {
    readonly launchFeeWei: string;
    readonly protocolFeePips: number;
    readonly maxCreatorFeePips: number;
    readonly maxEarlyBuyFeePips: number;
    readonly maxEarlyBuyWindowSec: number;
    readonly dividendStreamDurationSec: number;
    readonly flywheelSplitBps: {
      readonly buybackBurnSent: number;
      readonly marketing: number;
      readonly treasury: number;
    };
  };
  readonly quotes: readonly CuratedQuoteAsset[];
  readonly stockRewards: readonly CuratedQuoteAsset[];
  readonly bridgeUrl: string;
}

export function fallbackAppConfig(): AppConfig {
  const chainId = Number(process.env.NEXT_PUBLIC_CHAIN_ID || ELYSIUM_MAINNET_CHAIN_ID);
  const dep = SENT_DEPLOYMENTS[chainId] ?? SENT_DEPLOYMENTS[ELYSIUM_MAINNET_CHAIN_ID]!;
  return {
    chainId,
    contracts: {
      factory: ((process.env.NEXT_PUBLIC_FACTORY_ADDRESS || undefined) as `0x${string}` | undefined) ?? dep.factory,
      hook: ((process.env.NEXT_PUBLIC_HOOK_ADDRESS || undefined) as `0x${string}` | undefined) ?? dep.hook,
      router: ((process.env.NEXT_PUBLIC_ROUTER_ADDRESS || undefined) as `0x${string}` | undefined) ?? dep.router,
      protocolFeeVault:
        ((process.env.NEXT_PUBLIC_PROTOCOL_FEE_VAULT_ADDRESS || undefined) as `0x${string}` | undefined) ?? dep.protocolFeeVault,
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

async function fetchJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_URL}${path}`, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function getConfig(): Promise<AppConfig> {
  const live = await fetchJson<AppConfig>("/v1/config");
  return live ?? fallbackAppConfig();
}

export async function getMarkets(opts?: {
  filter?: "all" | "new" | "graduated" | "stocks_dividend";
  sort?: "new" | "volume";
  limit?: number;
}): Promise<MarketView[]> {
  const params = new URLSearchParams();
  if (opts?.filter) params.set("filter", opts.filter);
  if (opts?.sort) params.set("sort", opts.sort);
  if (opts?.limit) params.set("limit", String(opts.limit));
  const data = await fetchJson<{ markets: MarketView[] }>(`/v1/markets?${params.toString()}`);
  return data?.markets ?? [];
}

export async function getMarket(id: string): Promise<MarketView | null> {
  const data = await fetchJson<{ market: MarketView }>(`/v1/markets/${encodeURIComponent(id)}`);
  return data?.market ?? null;
}

export async function getSwaps(id: string, limit = 50): Promise<SwapView[]> {
  const data = await fetchJson<{ swaps: SwapView[] }>(`/v1/markets/${encodeURIComponent(id)}/swaps?limit=${limit}`);
  return data?.swaps ?? [];
}

export interface CandleView {
  readonly time?: number;
  readonly bucket?: number;
  readonly open: string;
  readonly high: string;
  readonly low: string;
  readonly close: string;
  readonly volume: string;
  readonly tradeCount: number;
}

export interface HealthView {
  readonly ok: boolean;
  readonly chainId: number;
  readonly indexedBlock: string;
}

export async function getHealth(): Promise<HealthView | null> {
  return fetchJson<HealthView>("/health");
}

export async function getCandles(id: string, interval = 300, limit = 200): Promise<CandleView[]> {
  const data = await fetchJson<{ candles: CandleView[] }>(
    `/v1/markets/${encodeURIComponent(id)}/candles?interval=${interval}&limit=${limit}`,
  );
  return data?.candles ?? [];
}

export interface VaultEventView {
  readonly blockNumber: string;
  readonly logIndex: number;
  readonly txHash: `0x${string}`;
  readonly poolId: `0x${string}`;
  readonly kind: "FLUSH" | "BUYBACK_BURN" | "DIVIDENDS_STREAMED" | "DIVIDENDS_CLAIMED" | "CREATOR_CLAIMED";
  readonly actor: `0x${string}` | null;
  readonly asset: `0x${string}` | null;
  readonly assetSymbol: string | null;
  readonly assetDecimals: number;
  readonly amountA: string;
  readonly amountB: string;
  readonly timestamp: number;
}

export interface PriceSnapshot {
  readonly updatedAt: number;
  readonly byAddress: Record<string, number>;
  readonly bySymbol: Record<string, number>;
}

const EMPTY_PRICES: PriceSnapshot = {
  updatedAt: 0,
  byAddress: { "0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65": 1 },
  bySymbol: { USDC: 1 },
};

export async function getPrices(): Promise<PriceSnapshot> {
  const data = await fetchJson<PriceSnapshot>("/v1/prices");
  return data ?? EMPTY_PRICES;
}

export async function getVaultEvents(id: string, limit = 60): Promise<VaultEventView[]> {
  const data = await fetchJson<{ events: VaultEventView[] }>(`/v1/markets/${encodeURIComponent(id)}/events?limit=${limit}`);
  return data?.events ?? [];
}

export function resolveUsdPrice(prices: PriceSnapshot | undefined, address: string, symbol?: string): number | null {
  if (!prices) return null;
  const byAddr = prices.byAddress[address.toLowerCase()];
  if (typeof byAddr === "number" && Number.isFinite(byAddr) && byAddr > 0) return byAddr;
  if (symbol) {
    const bySym = prices.bySymbol[symbol];
    if (typeof bySym === "number" && Number.isFinite(bySym) && bySym > 0) return bySym;
  }
  return null;
}

export function formatUsdCompact(usd: number | null | undefined): string | null {
  if (usd === null || usd === undefined || !Number.isFinite(usd) || usd < 0) return null;
  if (usd === 0) return "$0";
  if (usd >= 1_000_000_000) return `$${(usd / 1_000_000_000).toFixed(2)}B`;
  if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(2)}M`;
  if (usd >= 1_000) return `$${(usd / 1_000).toFixed(2)}K`;
  if (usd >= 1) return `$${usd.toFixed(2)}`;
  if (usd >= 0.0001) return `$${usd.toFixed(4)}`;
  if (usd >= 0.000001) return `$${usd.toFixed(6)}`;
  return "<$0.000001";
}

export async function getFlywheel(): Promise<FlywheelView> {
  const data = await fetchJson<FlywheelView>("/v1/flywheel");
  return (
    data ?? {
      splitBps: { buybackBurnSent: 5000, marketing: 3000, treasury: 2000 },
      totalSentBurned: "0",
      totalBuybackQuote: "0",
      totalMarketingQuote: "0",
      totalTreasuryQuote: "0",
      burnEvents: 0,
    }
  );
}
