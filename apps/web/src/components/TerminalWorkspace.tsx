"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { JSX } from "react";
import { erc20Abi, formatUnits } from "viem";
import {
  DEAD_ADDRESS,
  PROTOCOL_CONSTANTS,
  SENT_DEPLOYMENTS,
  UNISWAP_V4_99901,
  findCuratedAsset,
} from "@sent/config";
import {
  graduationProgressBps,
  tickToMarketCapQuote,
  tickToPriceQuotePerToken,
} from "@sent/economics";
import type { Channel, FreshnessState } from "@sent/realtime";
import {
  formatUsdCompact,
  getCandles,
  getVaultEvents,
  resolveUsdPrice,
  type AppConfig,
  type CandleView,
  type MarketView,
  type PriceSnapshot,
  type SwapView,
  type VaultEventView,
} from "../lib/api.ts";
import { formatRelativeTime, truncateAddress, truncateHash } from "../lib/format.ts";
import { mergeLiveTradesIntoCandles } from "../lib/chart-scale.ts";
import { useLive } from "../lib/live.ts";
import { parseTokenMetadata } from "../lib/metadata.ts";
import { getElysiumPublicClient } from "../lib/rpc.ts";
import { useWatchlist } from "../lib/watchlist.ts";
import { Chart, TIMEFRAMES, type Candle } from "./Chart.tsx";
import { DividendClaimCard } from "./DividendClaimCard.tsx";
import { SwapPanelV4 } from "./SwapPanelV4.tsx";

interface Props {
  readonly config: AppConfig;
  readonly market: MarketView;
  readonly initialSwaps: readonly SwapView[];
  readonly initialCandles: readonly CandleView[];
  readonly initialVaultEvents: readonly VaultEventView[];
  readonly prices: PriceSnapshot;
}

type BottomTab = "trades" | "vault" | "supply";
type MobilePane = "trade" | "chart" | "activity";

interface SupplySnapshot {
  readonly poolLocked: bigint;
  readonly burned: bigint;
  readonly creatorHolding: bigint;
  readonly circulating: bigint;
  readonly totalSupply: bigint;
}

const EXPLORER_TX_BASE = "https://elysium.kinetiq.xyz/explorer/tx";
const EXPLORER_ADDRESS_BASE = "https://elysium.kinetiq.xyz/explorer/address";
const EXPLORER_TOKEN_BASE = "https://elysium.kinetiq.xyz/explorer/token";

const UTC_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

function safeBigInt(raw: string | undefined): bigint {
  if (!raw) return 0n;
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) return 0n;
  try {
    return BigInt(trimmed);
  } catch {
    return 0n;
  }
}

function toBigIntDecimalString(raw: string | undefined): string {
  return safeBigInt(raw).toString();
}

function toChartCandles(views: readonly CandleView[]): Candle[] {
  const out: Candle[] = [];
  for (const c of views) {
    const rawWithTime = c as CandleView & { readonly time?: number };
    const bucket = typeof c.bucket === "number" ? c.bucket : typeof rawWithTime.time === "number" ? rawWithTime.time : 0;
    const o = toBigIntDecimalString(c.open);
    const h = toBigIntDecimalString(c.high);
    const l = toBigIntDecimalString(c.low);
    const close = toBigIntDecimalString(c.close);
    const v = toBigIntDecimalString(c.volume);
    out.push({
      t: bucket,
      o,
      h,
      l,
      c: close,
      v,
      n: Number.isFinite(c.tradeCount) ? c.tradeCount : 0,
    });
  }
  return out;
}

function formatCompactNumber(value: number, maxFrac = 2): string {
  if (!Number.isFinite(value)) return "0";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${(value / 1_000).toFixed(2)}K`;
  return value.toLocaleString("en-US", { maximumFractionDigits: maxFrac });
}

function formatUnitsCompact(raw: string, decimals: number, maxFrac = 2): string {
  const bi = safeBigInt(raw);
  if (bi === 0n) return "0";
  const num = Number(formatUnits(bi, decimals));
  const floor = 10 ** -maxFrac;
  if (num > 0 && num < floor) return `<${floor.toFixed(maxFrac)}`;
  return formatCompactNumber(num, maxFrac);
}

function formatSpotNumber(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1_000) return formatCompactNumber(value, 2);
  if (value >= 1) return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  if (value >= 0.01) return value.toFixed(4);
  if (value >= 0.0001) return value.toFixed(6);
  if (value >= 0.000001) return value.toFixed(8).replace(/0+$/, "");
  return value.toExponential(2);
}

function formatCountdown(remainingSec: number): string {
  const clamped = Math.max(0, Math.floor(remainingSec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatUtcShort(tsSec: number): string {
  if (!Number.isFinite(tsSec) || tsSec <= 0) return "—";
  const d = new Date(tsSec * 1000);
  const mon = UTC_MONTHS[d.getUTCMonth()] ?? "";
  const day = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${mon} ${day}, ${hh}:${mm} UTC`;
}

function formatWholeTokens(raw: bigint): string {
  const num = Number(formatUnits(raw, 18));
  if (!Number.isFinite(num) || num <= 0) return "0";
  return Math.round(num).toLocaleString("en-US");
}

function pctOfSupply(part: bigint, total: bigint): number {
  if (total <= 0n || part <= 0n) return 0;
  // Scale by 10_000 for 0.01% precision in integer arithmetic before converting to number
  const bps = Number((part * 10_000n) / total);
  return Math.max(0, Math.min(100, bps / 100));
}

export function TerminalWorkspace({
  config,
  market,
  initialSwaps,
  initialCandles,
  initialVaultEvents,
  prices,
}: Props): JSX.Element {
  const channels = useMemo<readonly Channel[]>(
    () => [{ kind: "market", market: market.poolId }],
    [market.poolId],
  );
  const live = useLive(channels);
  const watchlist = useWatchlist();
  const isSaved = watchlist.has(market.token);

  const [intervalSeconds, setIntervalSeconds] = useState<number>(300);
  const [candles, setCandles] = useState<readonly CandleView[]>(initialCandles);
  const [chartLoading, setChartLoading] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState<number | null>(null);
  const [avatarFailed, setAvatarFailed] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<BottomTab>("trades");
  const [mobilePane, setMobilePane] = useState<MobilePane>("trade");

  // Vault ledger state (seeded from SSR, soft-refreshed when viewing the Vault tab)
  const [vaultEvents, setVaultEvents] = useState<readonly VaultEventView[]>(initialVaultEvents);
  const [vaultRefreshing, setVaultRefreshing] = useState<boolean>(false);

  // Live on-chain Supply & Distribution snapshot (fetched via viem when Supply tab is viewed)
  const [supply, setSupply] = useState<SupplySnapshot | null>(null);
  const [supplyLoading, setSupplyLoading] = useState<boolean>(false);
  const [supplyError, setSupplyError] = useState<boolean>(false);
  const [supplyReloadTick, setSupplyReloadTick] = useState<number>(0);

  const reqIdRef = useRef(0);

  const tokenMeta = useMemo(() => parseTokenMetadata(market.metadataUri), [market.metadataUri]);
  const showAvatarImg = Boolean(tokenMeta.image) && !avatarFailed;

  // Tick 1s clock client-side for live anti-sniper countdown & relative timestamps without SSR hydration mismatch
  useEffect(() => {
    const updateNow = () => setNowSec(Math.floor(Date.now() / 1000));
    updateNow();
    const timer = setInterval(updateNow, 1_000);
    return () => clearInterval(timer);
  }, []);

  // Soft-refresh vault events when switching to the Vault Ledger tab
  useEffect(() => {
    if (activeTab !== "vault") return;
    let cancelled = false;
    setVaultRefreshing(true);
    void getVaultEvents(market.poolId, 60)
      .then((fresh) => {
        if (!cancelled) setVaultEvents(fresh);
      })
      .finally(() => {
        if (!cancelled) setVaultRefreshing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, market.poolId]);

  // Fetch live on-chain balanceOf distribution for PoolManager, 0xdead, and Creator
  const poolManagerAddress = config.contracts.uniswapV4.poolManager ?? UNISWAP_V4_99901.poolManager;

  useEffect(() => {
    if (activeTab !== "supply") return;
    let cancelled = false;
    setSupplyLoading(true);
    setSupplyError(false);

    const client = getElysiumPublicClient(config.chainId);

    void Promise.all([
      client.readContract({
        address: market.token,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [poolManagerAddress],
      }),
      client.readContract({
        address: market.token,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [DEAD_ADDRESS],
      }),
      client.readContract({
        address: market.token,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [market.creator],
      }),
    ])
      .then(([poolLocked, burned, creatorHolding]) => {
        if (cancelled) return;
        const totalSupply = PROTOCOL_CONSTANTS.totalSupplyWei;
        const creatorLower = market.creator.toLowerCase();
        const dedupedCreator =
          creatorLower === poolManagerAddress.toLowerCase() || creatorLower === DEAD_ADDRESS.toLowerCase()
            ? 0n
            : creatorHolding;
        const accounted = poolLocked + burned + dedupedCreator;
        const circulating = totalSupply > accounted ? totalSupply - accounted : 0n;
        setSupply({
          poolLocked,
          burned,
          creatorHolding,
          circulating,
          totalSupply,
        });
      })
      .catch(() => {
        if (!cancelled) setSupplyError(true);
      })
      .finally(() => {
        if (!cancelled) setSupplyLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab, market.token, market.creator, poolManagerAddress, config.chainId, supplyReloadTick]);

  const [candleWatermarkSec, setCandleWatermarkSec] = useState<number>(0);

  const handleIntervalChange = useCallback(
    (nextSeconds: number) => {
      const reqId = ++reqIdRef.current;
      const fetchedAt = Math.floor(Date.now() / 1000);
      setIntervalSeconds(nextSeconds);
      setChartLoading(true);
      void getCandles(market.poolId, nextSeconds, 200)
        .then((next) => {
          if (reqId === reqIdRef.current) {
            setCandles(next);
            setCandleWatermarkSec(fetchedAt);
          }
        })
        .finally(() => {
          if (reqId === reqIdRef.current) setChartLoading(false);
        });
    },
    [market.poolId],
  );

  // Merge live WebSocket TradeMessages on top of initialSwaps cleanly (deduplicated by txHash:logIndex)
  const swaps = useMemo<readonly SwapView[]>(() => {
    const liveTrades: SwapView[] = [];
    const seenKeys = new Set<string>();
    const targetPool = market.poolId.toLowerCase();
    const targetToken = market.token.toLowerCase();

    for (const msg of live.messages) {
      if (!msg || msg.type !== "trade") continue;
      const raw = msg as unknown as Record<string, unknown>;
      const rawMarket =
        typeof raw.market === "string"
          ? raw.market
          : typeof raw.poolId === "string"
            ? raw.poolId
            : "";
      if (!rawMarket) continue;
      const m = rawMarket.toLowerCase();
      if (m !== targetPool && m !== targetToken) continue;

      const rawHash =
        typeof raw.txHash === "string"
          ? raw.txHash
          : typeof raw.hash === "string"
            ? raw.hash
            : "";
      if (!rawHash) continue;
      const hashLower = rawHash.toLowerCase();
      const logIndex =
        typeof raw.logIndex === "number" && Number.isFinite(raw.logIndex)
          ? raw.logIndex
          : liveTrades.length;
      const dedupKey = `${hashLower}:${logIndex}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);

      const rawTrader =
        typeof raw.trader === "string"
          ? raw.trader
          : typeof raw.sender === "string"
            ? raw.sender
            : "0x0000000000000000000000000000000000000000";

      const txHash = (rawHash.startsWith("0x") ? rawHash : `0x${rawHash}`) as `0x${string}`;
      const sender = (rawTrader.startsWith("0x") ? rawTrader : `0x${rawTrader}`) as `0x${string}`;
      const rawSide = typeof raw.side === "string" ? raw.side.toUpperCase() : "BUY";
      const side: "BUY" | "SELL" = rawSide === "SELL" ? "SELL" : "BUY";
      const quoteAmount =
        typeof raw.quoteAmount === "string"
          ? raw.quoteAmount
          : typeof raw.notional === "string"
            ? raw.notional
            : "0";
      const tokenAmount =
        typeof raw.tokenAmount === "string"
          ? raw.tokenAmount
          : typeof raw.tokens === "string"
            ? raw.tokens
            : "0";
      const protocolFee =
        typeof raw.protocolFee === "string"
          ? raw.protocolFee
          : typeof raw.platformFee === "string"
            ? raw.platformFee
            : "0";
      const vaultFee =
        typeof raw.vaultFee === "string"
          ? raw.vaultFee
          : typeof raw.creatorFee === "string"
            ? raw.creatorFee
            : "0";
      const priceWad =
        typeof raw.priceWad === "string"
          ? raw.priceWad
          : typeof raw.priceAfter === "string"
            ? raw.priceAfter
            : "0";
      const tickAfter =
        typeof raw.tickAfter === "number" && Number.isFinite(raw.tickAfter)
          ? raw.tickAfter
          : market.currentTick;
      const blockNumber =
        typeof raw.blockNumber === "string"
          ? raw.blockNumber
          : typeof raw.blockNumber === "number"
            ? String(raw.blockNumber)
            : "0";
      const timestamp =
        typeof raw.timestamp === "number" && Number.isFinite(raw.timestamp)
          ? raw.timestamp
          : Math.floor(Date.now() / 1000);

      liveTrades.push({
        blockNumber,
        logIndex,
        txHash,
        poolId: market.poolId,
        sender,
        side,
        quoteAmount,
        tokenAmount,
        protocolFee,
        vaultFee,
        tickAfter,
        priceWad,
        timestamp,
      });
    }

    const merged: SwapView[] = [...liveTrades];
    for (const s of initialSwaps) {
      const key = `${s.txHash.toLowerCase()}:${s.logIndex}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      merged.push(s);
    }
    return merged.slice(0, 60);
  }, [live.messages, initialSwaps, market.poolId, market.token, market.currentTick]);

  // Overlay live WebSocket trades & graduation events onto SSR market so header KPIs & SwapPanel stay live
  const liveMarket = useMemo<MarketView>(() => {
    const initialKeys = new Set(initialSwaps.map((s) => `${s.txHash.toLowerCase()}:${s.logIndex}`));
    const freshTrades = swaps.filter((s) => !initialKeys.has(`${s.txHash.toLowerCase()}:${s.logIndex}`));
    const targetPool = market.poolId.toLowerCase();
    const targetToken = market.token.toLowerCase();

    let graduated = market.graduated;
    let graduatedAt = market.graduatedAt;
    let currentTick = market.currentTick;

    for (const msg of live.messages) {
      const raw = msg as unknown as Record<string, unknown>;
      if (raw?.type !== "graduated" && raw?.type !== "graduation") continue;
      const m = typeof raw.market === "string" ? raw.market.toLowerCase() : "";
      if (m !== targetPool && m !== targetToken) continue;
      graduated = true;
      if (typeof raw.timestamp === "number" && Number.isFinite(raw.timestamp)) {
        graduatedAt = graduatedAt ?? raw.timestamp;
      }
      if (typeof raw.tick === "number" && Number.isFinite(raw.tick)) {
        currentTick = raw.tick;
      }
    }

    if (freshTrades.length === 0 && graduated === market.graduated && currentTick === market.currentTick) {
      return market;
    }

    const newest = freshTrades[0];
    if (newest) {
      currentTick = newest.tickAfter;
    }

    let extraVolume = 0n;
    for (const t of freshTrades) extraVolume += safeBigInt(t.quoteAmount);

    const priceQuote = tickToPriceQuotePerToken(currentTick, market.quoteDecimals, market.tokenIs0);
    const marketCapQuote = tickToMarketCapQuote(currentTick, market.quoteDecimals, market.tokenIs0);
    const progress = graduated
      ? 10_000
      : graduationProgressBps(currentTick, market.startTick, market.graduationTick, market.tokenIs0);

    return {
      ...market,
      currentTick,
      priceQuote: Number.isFinite(priceQuote) && priceQuote > 0 ? priceQuote : market.priceQuote,
      marketCapQuote: Number.isFinite(marketCapQuote) && marketCapQuote > 0 ? marketCapQuote : market.marketCapQuote,
      volumeQuote: (safeBigInt(market.volumeQuote) + extraVolume).toString(),
      swapCount: market.swapCount + freshTrades.length,
      graduated,
      graduatedAt,
      graduationProgressBps: progress,
    };
  }, [market, swaps, initialSwaps, live.messages]);

  const chartCandles = useMemo(() => {
    const base = toChartCandles(candles);
    if (live.messages.length === 0) return base;
    const initialKeys = new Set(initialSwaps.map((s) => `${s.txHash.toLowerCase()}:${s.logIndex}`));
    const freshLiveTrades = swaps
      .filter(
        (s) =>
          !initialKeys.has(`${s.txHash.toLowerCase()}:${s.logIndex}`) &&
          s.timestamp > candleWatermarkSec,
      )
      .map((s) => ({
        timestamp: s.timestamp,
        priceWad: s.priceWad,
        quoteAmount: s.quoteAmount,
      }));
    return mergeLiveTradesIntoCandles(base, freshLiveTrades, intervalSeconds);
  }, [candles, swaps, initialSwaps, live.messages.length, intervalSeconds, candleWatermarkSec]);

  const rewardMeta = useMemo(() => findCuratedAsset(liveMarket.rewardToken), [liveMarket.rewardToken]);
  const rewardDecimals = rewardMeta?.decimals ?? liveMarket.quoteDecimals;

  const graduatedAtBucket = useMemo(() => {
    if (liveMarket.graduatedAt === null) return undefined;
    return Math.floor(liveMarket.graduatedAt / intervalSeconds) * intervalSeconds;
  }, [liveMarket.graduatedAt, intervalSeconds]);

  // Live $USD spot pricing resolved from HyperCore price snapshot
  const quoteUsd = useMemo(
    () => resolveUsdPrice(prices, liveMarket.quote, liveMarket.quoteSymbol),
    [prices, liveMarket.quote, liveMarket.quoteSymbol],
  );
  const rewardUsd = useMemo(
    () => resolveUsdPrice(prices, liveMarket.rewardToken, liveMarket.rewardSymbol),
    [prices, liveMarket.rewardToken, liveMarket.rewardSymbol],
  );

  const marketCapUsd = quoteUsd !== null ? liveMarket.marketCapQuote * quoteUsd : null;
  const priceUsd = quoteUsd !== null ? liveMarket.priceQuote * quoteUsd : null;
  const volumeQuoteNum = Number(formatUnits(safeBigInt(liveMarket.volumeQuote), liveMarket.quoteDecimals));
  const volumeUsd = quoteUsd !== null ? volumeQuoteNum * quoteUsd : null;

  const burnedWei = safeBigInt(liveMarket.totalBurned);
  const burnedTokensNum = Number(formatUnits(burnedWei, 18));
  const burnedPctSupply = (burnedTokensNum / 1_000_000_000) * 100;

  const dividendsNum = Number(formatUnits(safeBigInt(liveMarket.totalDividends), rewardDecimals));
  const dividendsUsd = rewardUsd !== null && dividendsNum > 0 ? dividendsNum * rewardUsd : null;

  // Derive WebSocket Freshness Pill state
  const freshnessState: FreshnessState = useMemo(() => {
    if (live.freshness) return live.freshness.state;
    if (live.connection === "open") return "LIVE";
    if (live.connection === "connecting") return "SYNCING";
    if (live.connection === "degraded") return "DELAYED";
    return "RECONNECTING";
  }, [live.freshness, live.connection]);

  // Anti-sniper live countdown state (extra fee above base protocol + creator fee)
  const antiSniperEndSec = liveMarket.launchedAt + liveMarket.earlyBuyFeeWindow;
  const antiSniperRemaining =
    liveMarket.earlyBuyFeeWindow > 0 && nowSec !== null ? Math.max(0, antiSniperEndSec - nowSec) : 0;
  const antiSniperActive = antiSniperRemaining > 0;
  const extraSniperPips = Math.max(
    0,
    liveMarket.earlyBuyFeeStartPips - liveMarket.protocolFeePips - liveMarket.creatorFeePips,
  );
  const currentSniperPct =
    antiSniperActive && liveMarket.earlyBuyFeeWindow > 0
      ? ((extraSniperPips / 10_000) * antiSniperRemaining) / liveMarket.earlyBuyFeeWindow
      : 0;

  const officialSent = SENT_DEPLOYMENTS[config.chainId]?.sentToken?.toLowerCase();
  const isOfficialSent = Boolean(officialSent && market.token.toLowerCase() === officialSent);

  const progressPct = Math.max(0, Math.min(100, liveMarket.graduationProgressBps / 100));
  const vaultTaxPct = (liveMarket.creatorFeePips / 10_000).toFixed(2);
  const protocolFeePct = (liveMarket.protocolFeePips / 10_000).toFixed(2);

  const shareIntentUrl = useMemo(() => {
    const shareText = `Trading $${market.symbol} (${market.name}) on @sentmarkets — Uniswap V4 on Kinetiq Elysium with permanently locked LP${
      market.holderBps > 0 ? ` & on-chain ${market.rewardSymbol} dividends` : ""
    }.`;
    const marketUrl = `https://sentmarkets.com/t/${market.token}`;
    return `https://x.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(marketUrl)}`;
  }, [market.symbol, market.name, market.holderBps, market.rewardSymbol, market.token]);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div
      className="container-wide"
      style={{ paddingTop: "24px", paddingBottom: "64px", display: "grid", gap: "16px" }}
    >
      {/* 1. Institutional Token Header Bar */}
      <header
        className="glass-card terminal-header-grid"
        style={{
          padding: "18px 20px",
        }}
      >
        {/* Left Identity Cluster */}
        <div style={{ display: "grid", gap: "10px", minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
            <div
              className="mono"
              style={{
                width: "54px",
                height: "54px",
                borderRadius: "14px",
                overflow: "hidden",
                background: "linear-gradient(135deg, rgba(198,246,0,0.2) 0%, rgba(16,20,24,0.95) 100%)",
                border: "1.5px solid var(--volt-border)",
                boxShadow: showAvatarImg ? "0 0 18px rgba(198, 246, 0, 0.18)" : "none",
                display: "grid",
                placeItems: "center",
                fontWeight: 800,
                fontSize: "15px",
                color: "var(--volt)",
                flexShrink: 0,
              }}
            >
              {showAvatarImg && tokenMeta.image ? (
                <img
                  src={tokenMeta.image}
                  alt={`${market.symbol} token logo`}
                  onError={() => setAvatarFailed(true)}
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : (
                market.symbol.slice(0, 3).toUpperCase()
              )}
            </div>

            <div style={{ display: "grid", gap: "5px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                <h1
                  style={{
                    fontSize: "clamp(1.4rem, 2.2vw, 1.85rem)",
                    fontWeight: 800,
                    letterSpacing: "-0.025em",
                    lineHeight: 1.1,
                  }}
                >
                  ${market.symbol}
                </h1>
                <span style={{ fontSize: "15px", color: "var(--text-dim)", fontWeight: 500 }}>
                  {market.name}
                </span>

                {/* Watchlist Star + Share on X */}
                <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", marginLeft: "2px" }}>
                  <button
                    type="button"
                    onClick={() => watchlist.toggle(market.token)}
                    aria-pressed={isSaved}
                    title={isSaved ? `Remove $${market.symbol} from watchlist` : `Save $${market.symbol} to watchlist`}
                    className="mono"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      padding: "4px 10px",
                      borderRadius: "999px",
                      fontSize: "11px",
                      fontWeight: 700,
                      border: isSaved ? "1px solid var(--volt-border)" : "1px solid var(--border-strong)",
                      background: isSaved ? "var(--volt-dim)" : "rgba(255, 255, 255, 0.03)",
                      color: isSaved ? "var(--volt)" : "var(--text-secondary)",
                      transition: "all var(--dur-fast) var(--ease-out)",
                    }}
                  >
                    <span style={{ fontSize: "12.5px", lineHeight: 1 }}>{isSaved ? "★" : "☆"}</span>
                    <span>{isSaved ? "Saved" : "Watch"}</span>
                  </button>

                  <a
                    href={shareIntentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-subtle mono"
                    title={`Share $${market.symbol} on X`}
                    style={{
                      padding: "4px 10px",
                      borderRadius: "999px",
                      fontSize: "11px",
                      fontWeight: 700,
                    }}
                  >
                    Share 𝕏
                  </a>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                {isOfficialSent && (
                  <span
                    className="pill-volt mono"
                    style={{ fontWeight: 800, letterSpacing: "0.05em" }}
                  >
                    ✓ OFFICIAL PROTOCOL TOKEN
                  </span>
                )}
                <span className="pill mono">{liveMarket.quoteSymbol} PAIR</span>
                <span className={liveMarket.graduated ? "pill-up mono" : "pill-volt mono"}>
                  {liveMarket.graduated ? "GRADUATED V4" : `${progressPct.toFixed(1)}% CURVE`}
                </span>
                {market.holderBps > 0 && (
                  <span className="pill-stock mono">
                    {market.holderBps / 100}% {market.rewardSymbol}
                  </span>
                )}
                <FreshnessPill state={freshnessState} lagBlocks={live.freshness?.lagBlocks} />
              </div>
            </div>
          </div>

          {tokenMeta.description && (
            <p
              style={{
                fontSize: "13px",
                color: "var(--text-secondary)",
                lineHeight: 1.5,
                maxWidth: "600px",
              }}
            >
              {tokenMeta.description}
            </p>
          )}

          {/* 1-Click Copy Address Chips + Optional Social Links */}
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <CopyAddressChip
              label="Token"
              address={market.token}
              copied={copiedKey === "token"}
              onCopy={() => void handleCopy("token", market.token)}
            />
            {market.vault && (
              <CopyAddressChip
                label="Vault"
                address={market.vault}
                copied={copiedKey === "vault"}
                onCopy={() => void handleCopy("vault", market.vault!)}
              />
            )}
            <CopyAddressChip
              label="Creator"
              address={market.creator}
              copied={copiedKey === "creator"}
              onCopy={() => void handleCopy("creator", market.creator)}
            />
            {tokenMeta.twitter && (
              <a
                href={tokenMeta.twitter}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-subtle mono"
                style={{ padding: "4px 9px", fontSize: "11px", color: "var(--volt)" }}
              >
                X ↗
              </a>
            )}
            {tokenMeta.website && (
              <a
                href={tokenMeta.website}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-subtle mono"
                style={{ padding: "4px 9px", fontSize: "11px", color: "var(--volt)" }}
              >
                Website ↗
              </a>
            )}
            {tokenMeta.telegram && (
              <a
                href={tokenMeta.telegram}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-subtle mono"
                style={{ padding: "4px 9px", fontSize: "11px", color: "var(--volt)" }}
              >
                Telegram ↗
              </a>
            )}
          </div>
        </div>

        {/* Right KPI Strip — Live $USD + Quote Subtitles (3×2 Bento Grid) */}
        <div className="terminal-kpi-grid">
          <KpiCell
            label="Market Cap"
            value={
              formatUsdCompact(marketCapUsd) ??
              `${formatCompactNumber(liveMarket.marketCapQuote)} ${liveMarket.quoteSymbol}`
            }
            sub={
              marketCapUsd !== null
                ? `${formatCompactNumber(liveMarket.marketCapQuote)} ${liveMarket.quoteSymbol}`
                : undefined
            }
          />
          <KpiCell
            label="Price"
            value={
              priceUsd !== null
                ? `$${formatSpotNumber(priceUsd)}`
                : `${formatSpotNumber(liveMarket.priceQuote)} ${liveMarket.quoteSymbol}`
            }
            sub={
              priceUsd !== null
                ? `${formatSpotNumber(liveMarket.priceQuote)} ${liveMarket.quoteSymbol}`
                : undefined
            }
          />
          <KpiCell
            label="Volume"
            value={
              formatUsdCompact(volumeUsd) ??
              `${formatCompactNumber(volumeQuoteNum, 2)} ${market.quoteSymbol}`
            }
            sub={
              volumeUsd !== null
                ? `${formatCompactNumber(volumeQuoteNum, 2)} ${market.quoteSymbol}`
                : undefined
            }
          />
          <KpiCell
            label="Burned to 0xdead"
            value={`${formatCompactNumber(burnedTokensNum, 2)} · ${burnedPctSupply.toFixed(2)}%`}
            sub={`of 1B $${market.symbol}`}
            accent="warn"
          />
          <KpiCell
            label="Dividends Streamed"
            value={`${formatUnitsCompact(market.totalDividends, rewardDecimals, 3)} ${market.rewardSymbol}`}
            sub={
              formatUsdCompact(dividendsUsd) ??
              (market.holderBps > 0 ? `${market.holderBps / 100}% stream` : "No dividend stream")
            }
            accent="volt"
          />
          <KpiCell
            label="Swap Tax"
            value={`${vaultTaxPct}%`}
            sub={`+${protocolFeePct}% proto`}
          />
        </div>
      </header>

      {/* 2. On-Chain Security Proof Strip */}
      <div
        className="glass-card"
        style={{
          padding: "10px 16px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px",
          borderRadius: "12px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <span className="pill-up mono" style={{ fontSize: "10.5px" }}>
            ✓ LP Locked Permanently
          </span>
          <span className="pill mono" style={{ fontSize: "10.5px", color: "var(--text-secondary)" }}>
            ✓ ZERO TRANSFER TAX
          </span>
          <span
            className={market.feeLocked ? "pill-up mono" : "pill-volt mono"}
            style={{ fontSize: "10.5px" }}
          >
            TAX: {market.feeLocked ? "LOCKED FOREVER" : "LOWER-ONLY"}
          </span>
        </div>

        {antiSniperActive && (
          <div
            className="mono"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "4px 10px",
              borderRadius: "999px",
              border: "1px solid rgba(251, 191, 36, 0.45)",
              background: "var(--warn-dim)",
              color: "var(--warn)",
              fontSize: "11px",
              fontWeight: 700,
            }}
          >
            <span className="live-dot" style={{ background: "var(--warn)", boxShadow: "0 0 8px var(--warn)" }} />
            ANTI-SNIPER ACTIVE · +{currentSniperPct.toFixed(1)}% · {formatCountdown(antiSniperRemaining)}
          </div>
        )}
      </div>

      {/* 3. Graduation Progress Bar */}
      <div
        className="glass-card"
        style={{
          padding: "12px 18px",
          borderRadius: "12px",
          display: "grid",
          gap: "8px",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "8px",
            fontSize: "12px",
          }}
        >
          <span style={{ fontWeight: 700, color: liveMarket.graduated ? "var(--up)" : "var(--text)" }}>
            {liveMarket.graduated ? "Graduation Milestone Reached · V4 Pool Active" : "Graduation Milestone"}
          </span>
          <div className="mono num" style={{ display: "flex", alignItems: "center", gap: "12px", fontSize: "11.5px" }}>
            <span style={{ color: "var(--text-dim)" }}>
              Price Level {liveMarket.currentTick.toLocaleString("en-US")} → Target{" "}
              {liveMarket.graduationTick.toLocaleString("en-US")}
            </span>
            <strong style={{ color: liveMarket.graduated ? "var(--up)" : "var(--volt)" }}>
              {progressPct.toFixed(2)}%
            </strong>
          </div>
        </div>
        <div className="progress-track">
          <div
            className={liveMarket.graduated ? "progress-fill-up" : "progress-fill"}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Mobile-only Sticky Pane Switcher (< 980px): immediate 1-tap Trade / Chart / Activity */}
      <div className="terminal-mobile-tabs" role="tablist" aria-label="Terminal view">
        {(
          [
            { id: "trade", label: "Trade & Vault" },
            { id: "chart", label: "Chart" },
            { id: "activity", label: "Activity" },
          ] as const
        ).map((tab) => {
          const active = mobilePane === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setMobilePane(tab.id)}
              className={active ? "terminal-mobile-tab-active mono" : "terminal-mobile-tab mono"}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 4. Main .grid-terminal Split Layout */}
      <div className="grid-terminal" data-mobile-pane={mobilePane}>
        {/* LEFT COLUMN: Interactive Chart + Institutional 3-Tab Ledger */}
        <div className="terminal-col-left" style={{ display: "grid", gap: "18px", minWidth: 0 }}>
          {/* Interactive Candlestick Chart Card */}
          <section className="glass-card terminal-pane-chart" style={{ padding: "18px", display: "grid", gap: "12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <span className="eyebrow">
                  {market.symbol} / {market.quoteSymbol} · UNISWAP V4 CANDLES
                </span>
                <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                  {chartCandles.length} bars
                </span>
              </div>
              <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                <strong style={{ color: "var(--text-secondary)" }}>V4 Pool</strong>
              </span>
            </div>

            {chartCandles.length === 0 && !chartLoading ? (
              <div style={{ display: "grid", gap: "12px" }}>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }} role="group" aria-label="Timeframe">
                  {TIMEFRAMES.map((tf) => {
                    const active = tf.seconds === intervalSeconds;
                    return (
                      <button
                        key={tf.seconds}
                        type="button"
                        onClick={() => handleIntervalChange(tf.seconds)}
                        className={active ? "pill-volt mono" : "btn-subtle mono"}
                        style={{ padding: "4px 10px", fontSize: "11px" }}
                      >
                        {tf.label}
                      </button>
                    );
                  })}
                </div>
                <div
                  style={{
                    minHeight: "320px",
                    borderRadius: "12px",
                    border: "1px dashed var(--border-strong)",
                    background:
                      "radial-gradient(60% 60% at 50% 50%, rgba(198, 246, 0, 0.05) 0%, rgba(5, 6, 7, 0.72) 100%)",
                    display: "grid",
                    placeItems: "center",
                    padding: "28px",
                    textAlign: "center",
                  }}
                >
                  <div style={{ display: "grid", gap: "8px", maxWidth: "460px" }}>
                    <span className="eyebrow">UNISWAP V4 ORDERFLOW READY</span>
                    <p style={{ fontSize: "14px", color: "var(--text-secondary)", lineHeight: 1.55 }}>
                      Awaiting first V4 swaps on Elysium — execute a trade on the right to print live candles
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <Chart
                candles={chartCandles}
                quoteDecimals={market.quoteDecimals}
                quoteSymbol={market.quoteSymbol}
                quoteUsd={quoteUsd}
                intervalSeconds={intervalSeconds}
                onIntervalChange={handleIntervalChange}
                venue={market.graduated ? "Pool" : "Curve"}
                loading={chartLoading}
                {...(graduatedAtBucket !== undefined ? { graduatedAtBucket } : {})}
              />
            )}
          </section>

          {/* 3 Sleek Institutional Tabs Below Chart */}
          <section className="glass-card terminal-pane-activity" style={{ overflow: "hidden" }}>
            <div
              style={{
                padding: "12px 18px",
                borderBottom: "1px solid var(--border)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                flexWrap: "wrap",
                background: "rgba(255, 255, 255, 0.015)",
              }}
            >
              <div
                role="tablist"
                aria-label="Market ledger tabs"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  flexWrap: "wrap",
                }}
              >
                <TabButton
                  active={activeTab === "trades"}
                  onClick={() => setActiveTab("trades")}
                  dot="up"
                >
                  Trades ({swaps.length})
                </TabButton>
                <TabButton
                  active={activeTab === "vault"}
                  onClick={() => setActiveTab("vault")}
                >
                  Vault &amp; Burn Ledger ({vaultEvents.length})
                </TabButton>
                <TabButton
                  active={activeTab === "supply"}
                  onClick={() => setActiveTab("supply")}
                >
                  Supply &amp; Distribution
                </TabButton>
              </div>

              <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                {activeTab === "trades"
                  ? `Elysium ${config.chainId} · Verified On-Chain Swaps`
                  : activeTab === "vault"
                    ? vaultRefreshing
                      ? "Syncing vault ledger…"
                      : "On-Chain Burns & Dividend Payouts"
                    : "Live On-Chain Balances · 1B Fixed Supply"}
              </span>
            </div>

            {/* TAB 1: Trades */}
            {activeTab === "trades" && (
              <div style={{ overflowX: "auto" }}>
                <table className="table-luxury table-luxury-compact">
                  <thead>
                    <tr>
                      <th>SIDE</th>
                      <th>USD</th>
                      <th>{market.quoteSymbol}</th>
                      <th>{market.symbol}</th>
                      <th>FEE</th>
                      <th title="Swap executor or router address">TRADER</th>
                      <th>TIME</th>
                      <th style={{ textAlign: "right" }}>TX</th>
                    </tr>
                  </thead>
                  <tbody>
                    {swaps.length === 0 ? (
                      <tr>
                        <td
                          colSpan={8}
                          style={{ padding: "36px 16px", textAlign: "center", color: "var(--text-dim)", fontSize: "13px" }}
                        >
                          No V4 swaps recorded yet for ${market.symbol}. Execute the first trade on the right.
                        </td>
                      </tr>
                    ) : (
                      swaps.map((s) => {
                        const isBuyRow = s.side === "BUY";
                        const totalFeeWei = safeBigInt(s.vaultFee) + safeBigInt(s.protocolFee);
                        const quoteNum = Number(formatUnits(safeBigInt(s.quoteAmount), market.quoteDecimals));
                        const tradeUsd = quoteUsd !== null ? quoteNum * quoteUsd : null;
                        const tradeUsdLabel = formatUsdCompact(tradeUsd) ?? "—";
                        const quoteFormatted =
                          quoteNum >= 1000
                            ? formatCompactNumber(quoteNum, 2)
                            : quoteNum > 0 && quoteNum < 0.0001
                              ? "<0.0001"
                              : quoteNum > 0 && quoteNum < 0.01
                                ? quoteNum.toFixed(4)
                                : quoteNum.toLocaleString("en-US", {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 3,
                                  });
                        const tokenNum = Number(formatUnits(safeBigInt(s.tokenAmount), 18));
                        const tokenFormatted = formatCompactNumber(tokenNum, 2);
                        const feeNum = Number(formatUnits(totalFeeWei, market.quoteDecimals));
                        const feeFormatted =
                          totalFeeWei === 0n
                            ? "0"
                            : feeNum > 0 && feeNum < 0.0001
                              ? "<0.0001"
                              : feeNum.toLocaleString("en-US", {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 4,
                                });
                        const timeLabel =
                          nowSec !== null ? formatRelativeTime(s.timestamp, nowSec) : formatUtcShort(s.timestamp);

                        return (
                          <tr key={`${s.txHash}-${s.blockNumber}-${s.logIndex}`}>
                            <td>
                              <span
                                className="mono"
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  padding: "2px 8px",
                                  borderRadius: "999px",
                                  fontSize: "10.5px",
                                  fontWeight: 700,
                                  background: isBuyRow ? "var(--up-dim)" : "var(--down-dim)",
                                  color: isBuyRow ? "var(--up)" : "var(--down)",
                                  border: isBuyRow
                                    ? "1px solid rgba(52, 211, 153, 0.35)"
                                    : "1px solid rgba(251, 113, 133, 0.35)",
                                }}
                              >
                                {s.side}
                              </span>
                            </td>
                            <td
                              className="mono num"
                              style={{
                                fontWeight: 700,
                                color: isBuyRow ? "var(--up)" : "var(--down)",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {tradeUsdLabel}
                            </td>
                            <td className="mono num" style={{ fontWeight: 600, color: "var(--text)", whiteSpace: "nowrap" }}>
                              {quoteFormatted}
                            </td>
                            <td className="mono num" style={{ color: "var(--text-secondary)", whiteSpace: "nowrap" }}>
                              {tokenFormatted}
                            </td>
                            <td className="mono num" style={{ color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                              {feeFormatted}
                            </td>
                            <td className="mono" style={{ color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                              <a
                                href={`${EXPLORER_ADDRESS_BASE}/${s.sender}`}
                                target="_blank"
                                rel="noreferrer"
                                style={{ color: "var(--text-secondary)" }}
                              >
                                {truncateAddress(s.sender)}
                              </a>
                            </td>
                            <td
                              className="mono"
                              title={formatUtcShort(s.timestamp)}
                              style={{ color: "var(--text-dim)", fontSize: "11px", whiteSpace: "nowrap" }}
                            >
                              {timeLabel}
                            </td>
                            <td className="mono" style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                              <a
                                href={`${EXPLORER_TX_BASE}/${s.txHash}`}
                                target="_blank"
                                rel="noreferrer"
                                title={s.txHash}
                                style={{
                                  color: "var(--volt)",
                                  fontSize: "11.5px",
                                  fontWeight: 600,
                                }}
                              >
                                {truncateAddress(s.txHash)} ↗
                              </a>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* TAB 2: Vault & Burn Ledger */}
            {activeTab === "vault" && (
              <div style={{ overflowX: "auto" }}>
                {vaultEvents.length === 0 ? (
                  <div
                    style={{
                      padding: "44px 24px",
                      textAlign: "center",
                      display: "grid",
                      gap: "8px",
                      justifyItems: "center",
                    }}
                  >
                    <span className="eyebrow">VAULT LEDGER ARMED</span>
                    <p style={{ fontSize: "13.5px", color: "var(--text-secondary)", maxWidth: "460px", lineHeight: 1.55 }}>
                      No vault flushes, buyback burns, or dividend payouts have executed yet for ${market.symbol}.
                      Once trading fees accrue and the vault flushes, every verified event appears here automatically.
                    </p>
                  </div>
                ) : (
                  <table className="table-luxury">
                    <thead>
                      <tr>
                        <th>EVENT</th>
                        <th>AMOUNT</th>
                        <th>ACTOR</th>
                        <th>TIME</th>
                        <th style={{ textAlign: "right" }}>TX</th>
                      </tr>
                    </thead>
                    <tbody>
                      {vaultEvents.map((ev) => {
                        const style = vaultEventStyle(ev.kind);
                        const summary = formatVaultEventAmounts(ev, market, rewardDecimals, quoteUsd, rewardUsd);
                        const timeLabel =
                          nowSec !== null ? formatRelativeTime(ev.timestamp, nowSec) : formatUtcShort(ev.timestamp);

                        return (
                          <tr key={`${ev.txHash}-${ev.blockNumber}-${ev.logIndex}`}>
                            <td>
                              <span
                                className="mono"
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  padding: "3px 9px",
                                  borderRadius: "999px",
                                  fontSize: "10.5px",
                                  fontWeight: 700,
                                  letterSpacing: "0.04em",
                                  background: style.bg,
                                  color: style.color,
                                  border: `1px solid ${style.border}`,
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {style.label}
                              </span>
                            </td>
                            <td>
                              <div style={{ display: "grid", gap: "2px" }}>
                                <span className="mono num" style={{ fontWeight: 700, color: "var(--text)" }}>
                                  {summary.primary}
                                </span>
                                {summary.secondary && (
                                  <span className="mono num" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                                    {summary.secondary}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="mono" style={{ color: "var(--text-dim)" }}>
                              {ev.actor ? (
                                <a
                                  href={`${EXPLORER_ADDRESS_BASE}/${ev.actor}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  style={{ color: "var(--text-secondary)" }}
                                >
                                  {truncateAddress(ev.actor)}
                                </a>
                              ) : (
                                <span>Vault Auto</span>
                              )}
                            </td>
                            <td
                              className="mono"
                              title={formatUtcShort(ev.timestamp)}
                              style={{ color: "var(--text-dim)", fontSize: "11.5px", whiteSpace: "nowrap" }}
                            >
                              {timeLabel}
                            </td>
                            <td className="mono" style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                              <a
                                href={`${EXPLORER_TX_BASE}/${ev.txHash}`}
                                target="_blank"
                                rel="noreferrer"
                                style={{ color: "var(--volt)", fontSize: "12px", fontWeight: 600 }}
                              >
                                {truncateHash(ev.txHash)} ↗
                              </a>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {/* TAB 3: Supply & Distribution */}
            {activeTab === "supply" && (
              <div style={{ padding: "22px 20px" }}>
                {supplyLoading && !supply ? (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "minmax(180px, 210px) 1fr",
                      gap: "24px",
                      alignItems: "center",
                    }}
                  >
                    <div
                      className="skeleton"
                      style={{ width: "176px", height: "176px", borderRadius: "999px", marginInline: "auto" }}
                    />
                    <div style={{ display: "grid", gap: "12px" }}>
                      <div className="skeleton" style={{ height: "42px" }} />
                      <div className="skeleton" style={{ height: "42px" }} />
                      <div className="skeleton" style={{ height: "42px" }} />
                      <div className="skeleton" style={{ height: "42px" }} />
                    </div>
                  </div>
                ) : supplyError && !supply ? (
                  <div
                    style={{
                      padding: "32px 16px",
                      textAlign: "center",
                      display: "grid",
                      gap: "10px",
                      justifyItems: "center",
                    }}
                  >
                    <span style={{ color: "var(--warn)", fontSize: "13px" }}>
                      Unable to fetch live on-chain token distribution from Elysium RPC.
                    </span>
                    <button
                      type="button"
                      onClick={() => setSupplyReloadTick((n) => n + 1)}
                      className="btn-subtle mono"
                    >
                      Retry RPC Read
                    </button>
                  </div>
                ) : supply ? (
                  <SupplyDistributionPanel
                    symbol={market.symbol}
                    tokenAddress={market.token}
                    poolManagerAddress={poolManagerAddress}
                    creatorAddress={market.creator}
                    supply={supply}
                    refreshing={supplyLoading}
                    onRefresh={() => setSupplyReloadTick((n) => n + 1)}
                  />
                ) : null}
              </div>
            )}
          </section>
        </div>

        {/* RIGHT COLUMN (Sticky): Swap Panel + Dividend Vault Card */}
        <aside className="terminal-pane-trade" style={{ position: "sticky", top: "88px", display: "grid", gap: "16px" }}>
          <SwapPanelV4 market={liveMarket} config={config} prices={prices} />
          <DividendClaimCard market={liveMarket} config={config} />
        </aside>
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  dot,
  children,
}: {
  readonly active: boolean;
  readonly onClick: () => void;
  readonly dot?: "up" | undefined;
  readonly children: React.ReactNode;
}): JSX.Element {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className="mono"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "7px",
        padding: "7px 12px",
        borderRadius: "8px",
        fontSize: "12px",
        fontWeight: 700,
        border: active ? "1px solid var(--volt-border)" : "1px solid transparent",
        background: active ? "var(--volt-dim)" : "transparent",
        color: active ? "var(--volt)" : "var(--text-dim)",
        transition: "all var(--dur-fast) var(--ease-out)",
      }}
    >
      {dot === "up" && <span className="live-dot-up" />}
      {children}
    </button>
  );
}

function vaultEventStyle(kind: VaultEventView["kind"]): {
  label: string;
  color: string;
  bg: string;
  border: string;
} {
  switch (kind) {
    case "BUYBACK_BURN":
      return {
        label: "BUYBACK & BURN",
        color: "var(--warn)",
        bg: "var(--warn-dim)",
        border: "rgba(251, 191, 36, 0.38)",
      };
    case "DIVIDENDS_STREAMED":
      return {
        label: "DIVIDENDS STREAMED",
        color: "var(--volt)",
        bg: "var(--volt-dim)",
        border: "var(--volt-border)",
      };
    case "DIVIDENDS_CLAIMED":
      return {
        label: "DIVIDENDS CLAIMED",
        color: "var(--up)",
        bg: "var(--up-dim)",
        border: "rgba(52, 211, 153, 0.35)",
      };
    case "CREATOR_CLAIMED":
      return {
        label: "CREATOR CLAIMED",
        color: "var(--info)",
        bg: "var(--info-dim)",
        border: "rgba(96, 165, 250, 0.35)",
      };
    case "FLUSH":
      return {
        label: "VAULT FLUSH",
        color: "var(--text-secondary)",
        bg: "rgba(255, 255, 255, 0.06)",
        border: "var(--border-strong)",
      };
  }
}

function formatVaultEventAmounts(
  ev: VaultEventView,
  market: MarketView,
  rewardDecimals: number,
  quoteUsd: number | null,
  rewardUsd: number | null,
): { primary: string; secondary?: string | undefined } {
  if (ev.kind === "BUYBACK_BURN") {
    const tokensBurned = formatUnitsCompact(ev.amountB, 18, 2);
    const quoteSpentNum = Number(formatUnits(safeBigInt(ev.amountA), market.quoteDecimals));
    const quoteSpentLabel = `${formatCompactNumber(quoteSpentNum, 4)} ${market.quoteSymbol}`;
    const usdStr = quoteUsd !== null ? formatUsdCompact(quoteSpentNum * quoteUsd) : null;
    return {
      primary: `${tokensBurned} $${market.symbol} burned`,
      secondary: usdStr ? `Spent ${quoteSpentLabel} (${usdStr})` : `Spent ${quoteSpentLabel}`,
    };
  }

  if (ev.kind === "DIVIDENDS_STREAMED" || ev.kind === "DIVIDENDS_CLAIMED") {
    const dec = ev.asset ? ev.assetDecimals : rewardDecimals;
    const sym = ev.assetSymbol ?? market.rewardSymbol;
    const amtNum = Number(formatUnits(safeBigInt(ev.amountA), dec));
    const usdStr = rewardUsd !== null ? formatUsdCompact(amtNum * rewardUsd) : null;
    const note = ev.kind === "DIVIDENDS_STREAMED" ? "1h linear stream" : "Holder payout";
    return {
      primary: `${formatCompactNumber(amtNum, 4)} ${sym}`,
      secondary: usdStr ? `${usdStr} · ${note}` : note,
    };
  }

  if (ev.kind === "CREATOR_CLAIMED") {
    const amtNum = Number(formatUnits(safeBigInt(ev.amountA), market.quoteDecimals));
    const usdStr = quoteUsd !== null ? formatUsdCompact(amtNum * quoteUsd) : null;
    return {
      primary: `${formatCompactNumber(amtNum, 4)} ${market.quoteSymbol}`,
      secondary: usdStr ? `${usdStr} · Creator payout` : "Creator payout",
    };
  }

  const dec = ev.asset ? ev.assetDecimals : market.quoteDecimals;
  const sym = ev.assetSymbol ?? market.quoteSymbol;
  const amtNum = Number(formatUnits(safeBigInt(ev.amountA), dec));
  return {
    primary: `${formatCompactNumber(amtNum, 4)} ${sym}`,
    secondary: "Fee routing flush",
  };
}

function SupplyDistributionPanel({
  symbol,
  tokenAddress,
  poolManagerAddress,
  creatorAddress,
  supply,
  refreshing,
  onRefresh,
}: {
  readonly symbol: string;
  readonly tokenAddress: `0x${string}`;
  readonly poolManagerAddress: `0x${string}`;
  readonly creatorAddress: `0x${string}`;
  readonly supply: SupplySnapshot;
  readonly refreshing: boolean;
  readonly onRefresh: () => void;
}): JSX.Element {
  const poolPct = pctOfSupply(supply.poolLocked, supply.totalSupply);
  const burnedPct = pctOfSupply(supply.burned, supply.totalSupply);
  const creatorPct = pctOfSupply(supply.creatorHolding, supply.totalSupply);
  const circulatingPct = pctOfSupply(supply.circulating, supply.totalSupply);
  const creatorConcentrated = creatorPct > 10;

  const rows = [
    {
      key: "pool",
      label: "Locked in V4 Pool",
      badge: "Permanently Locked",
      badgeStyle: {
        color: "var(--volt)",
        bg: "var(--volt-dim)",
        border: "var(--volt-border)",
      },
      color: "#c6f600",
      amount: supply.poolLocked,
      pct: poolPct,
      addressLabel: truncateAddress(poolManagerAddress),
      href: `${EXPLORER_ADDRESS_BASE}/${poolManagerAddress}`,
    },
    {
      key: "burned",
      label: "Burned Forever",
      badge: "0xdead",
      badgeStyle: {
        color: "var(--warn)",
        bg: "var(--warn-dim)",
        border: "rgba(251, 191, 36, 0.35)",
      },
      color: "#fbbf24",
      amount: supply.burned,
      pct: burnedPct,
      addressLabel: truncateAddress(DEAD_ADDRESS),
      href: `${EXPLORER_ADDRESS_BASE}/${DEAD_ADDRESS}`,
    },
    {
      key: "creator",
      label: "Creator Holding",
      badge: creatorConcentrated ? ">10% Creator Share" : "Creator Wallet",
      badgeStyle: creatorConcentrated
        ? {
            color: "var(--warn)",
            bg: "var(--warn-dim)",
            border: "rgba(251, 191, 36, 0.45)",
          }
        : {
            color: "var(--info)",
            bg: "var(--info-dim)",
            border: "rgba(96, 165, 250, 0.35)",
          },
      color: creatorConcentrated ? "#fb7185" : "#60a5fa",
      amount: supply.creatorHolding,
      pct: creatorPct,
      addressLabel: truncateAddress(creatorAddress),
      href: `${EXPLORER_ADDRESS_BASE}/${creatorAddress}`,
    },
    {
      key: "circulating",
      label: "Circulating Holders",
      badge: "Open Float",
      badgeStyle: {
        color: "var(--up)",
        bg: "var(--up-dim)",
        border: "rgba(52, 211, 153, 0.35)",
      },
      color: "#34d399",
      amount: supply.circulating,
      pct: circulatingPct,
      addressLabel: "All Holders",
      href: `${EXPLORER_TOKEN_BASE}/${tokenAddress}`,
    },
  ] as const;

  const radius = 66;
  const circumference = 2 * Math.PI * radius;
  const nonZeroCount = rows.filter((r) => r.pct > 0).length;
  let offsetAcc = 0;

  return (
    <div style={{ display: "grid", gap: "18px" }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "24px",
          alignItems: "center",
        }}
      >
        {/* SVG Supply Distribution Donut */}
        <div style={{ flex: "0 0 196px", marginInline: "auto", display: "grid", justifyItems: "center", gap: "10px" }}>
          <div style={{ position: "relative", width: "176px", height: "176px" }}>
            <svg viewBox="0 0 176 176" width={176} height={176} aria-label={`${symbol} supply distribution chart`}>
              <circle
                cx={88}
                cy={88}
                r={radius}
                fill="none"
                stroke="rgba(255, 255, 255, 0.06)"
                strokeWidth={18}
              />
              <g transform="rotate(-90 88 88)">
                {rows.map((seg) => {
                  if (seg.pct <= 0) return null;
                  const rawLen = (seg.pct / 100) * circumference;
                  const gap = nonZeroCount > 1 ? 2.5 : 0;
                  const visibleLen = Math.max(2, rawLen - gap);
                  const dashOffset = -offsetAcc;
                  offsetAcc += rawLen;
                  return (
                    <circle
                      key={seg.key}
                      cx={88}
                      cy={88}
                      r={radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth={18}
                      strokeDasharray={`${visibleLen} ${circumference - visibleLen}`}
                      strokeDashoffset={dashOffset}
                      strokeLinecap="butt"
                    />
                  );
                })}
              </g>
            </svg>
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "grid",
                placeContent: "center",
                textAlign: "center",
                gap: "2px",
                pointerEvents: "none",
              }}
            >
              <span className="mono" style={{ fontSize: "10px", color: "var(--text-dim)", letterSpacing: "0.08em" }}>
                FIXED SUPPLY
              </span>
              <span className="kpi-value" style={{ fontSize: "20px", color: "var(--text)" }}>
                1.00B
              </span>
              <span className="mono" style={{ fontSize: "9.5px", color: "var(--volt)", fontWeight: 700, letterSpacing: "0.02em" }}>
                {(poolPct + burnedPct).toFixed(1)}% LOCKED
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="btn-subtle mono"
            style={{ padding: "4px 10px", fontSize: "10.5px" }}
          >
            {refreshing ? "Refreshing…" : "Refresh On-Chain"}
          </button>
        </div>

        {/* 4-Row Breakdown Table */}
        <div style={{ flex: "1 1 380px", overflowX: "auto", minWidth: 0 }}>
          <table className="table-luxury">
            <thead>
              <tr>
                <th>BUCKET</th>
                <th style={{ textAlign: "right" }}>TOKENS ({symbol})</th>
                <th style={{ textAlign: "right" }}>% OF 1B</th>
                <th style={{ textAlign: "right" }}>EXPLORER</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                      <span
                        style={{
                          width: "9px",
                          height: "9px",
                          borderRadius: "999px",
                          background: r.color,
                          boxShadow: `0 0 8px ${r.color}`,
                          flexShrink: 0,
                        }}
                      />
                      <span style={{ fontWeight: 600, color: "var(--text)", whiteSpace: "nowrap" }}>
                        {r.label}
                      </span>
                      <span
                        className="mono"
                        style={{
                          padding: "2px 7px",
                          borderRadius: "999px",
                          fontSize: "10px",
                          fontWeight: 700,
                          color: r.badgeStyle.color,
                          background: r.badgeStyle.bg,
                          border: `1px solid ${r.badgeStyle.border}`,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {r.badge}
                      </span>
                    </div>
                  </td>
                  <td
                    className="mono num"
                    title={`${formatWholeTokens(r.amount)} ${symbol}`}
                    style={{ textAlign: "right", fontWeight: 600, color: "var(--text)", whiteSpace: "nowrap" }}
                  >
                    {formatWholeTokens(r.amount)}
                  </td>
                  <td
                    className="mono num"
                    style={{
                      textAlign: "right",
                      fontWeight: 700,
                      color: r.key === "creator" && creatorConcentrated ? "var(--warn)" : "var(--text-secondary)",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {r.pct.toFixed(2)}%
                  </td>
                  <td className="mono" style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    <a
                      href={r.href}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: "var(--volt)", fontSize: "11.5px", fontWeight: 600 }}
                    >
                      {r.addressLabel} ↗
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function FreshnessPill({
  state,
  lagBlocks,
}: {
  readonly state: FreshnessState;
  readonly lagBlocks?: number | undefined;
}): JSX.Element {
  if (state === "LIVE") {
    return (
      <span className="pill-up mono" style={{ fontSize: "10.5px" }}>
        <span className="live-dot-up" />
        LIVE
      </span>
    );
  }
  const color = state === "SYNCING" ? "var(--volt)" : "var(--warn)";
  const bg = state === "SYNCING" ? "var(--volt-dim)" : "var(--warn-dim)";
  const border = state === "SYNCING" ? "var(--volt-border)" : "rgba(251, 191, 36, 0.38)";
  return (
    <span
      className="pill mono"
      style={{
        fontSize: "10.5px",
        color,
        background: bg,
        borderColor: border,
      }}
    >
      <span
        className="live-dot"
        style={{ background: color, boxShadow: `0 0 8px ${color}` }}
      />
      {state}
      {lagBlocks !== undefined && lagBlocks > 0 ? ` (-${lagBlocks}b)` : ""}
    </span>
  );
}

function CopyAddressChip({
  label,
  address,
  copied,
  onCopy,
}: {
  readonly label: string;
  readonly address: string;
  readonly copied: boolean;
  readonly onCopy: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onCopy}
      className="btn-subtle mono"
      title={`Copy ${label} address: ${address}`}
      style={{
        padding: "4px 9px",
        fontSize: "11px",
        borderColor: copied ? "var(--volt-border)" : undefined,
        color: copied ? "var(--volt)" : "var(--text-secondary)",
      }}
    >
      <span style={{ color: "var(--text-dim)" }}>{label}:</span>
      <span>{copied ? "Copied ✓" : truncateAddress(address)}</span>
    </button>
  );
}

function KpiCell({
  label,
  value,
  sub,
  accent,
}: {
  readonly label: string;
  readonly value: string;
  readonly sub?: string | undefined;
  readonly accent?: "volt" | "warn" | undefined;
}): JSX.Element {
  const color =
    accent === "volt" ? "var(--volt)" : accent === "warn" ? "var(--warn)" : "var(--text)";
  return (
    <div
      style={{
        display: "grid",
        gap: "3px",
        padding: "10px 12px",
        borderRadius: "10px",
        background: "rgba(255, 255, 255, 0.024)",
        border: "1px solid rgba(255, 255, 255, 0.06)",
        minWidth: 0,
      }}
    >
      <span style={{ fontSize: "10.5px", color: "var(--text-dim)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
        {label}
      </span>
      <span
        className="kpi-value"
        style={{
          fontSize: "15.5px",
          color,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {value}
      </span>
      {sub && (
        <span
          className="mono num"
          style={{
            fontSize: "10.5px",
            color: "var(--text-dim)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {sub}
        </span>
      )}
    </div>
  );
}
