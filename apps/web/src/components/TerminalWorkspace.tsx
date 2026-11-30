"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { JSX } from "react";
import { formatUnits } from "viem";
import { findCuratedAsset } from "@sent/config";
import type { Channel, FreshnessState } from "@sent/realtime";
import {
  getCandles,
  type AppConfig,
  type CandleView,
  type MarketView,
  type SwapView,
} from "../lib/api.ts";
import { truncateAddress, truncateHash } from "../lib/format.ts";
import { useLive } from "../lib/live.ts";
import { parseTokenMetadata } from "../lib/metadata.ts";
import { Chart, TIMEFRAMES, type Candle } from "./Chart.tsx";
import { DividendClaimCard } from "./DividendClaimCard.tsx";
import { SwapPanelV4 } from "./SwapPanelV4.tsx";

interface Props {
  readonly config: AppConfig;
  readonly market: MarketView;
  readonly initialSwaps: readonly SwapView[];
  readonly initialCandles: readonly CandleView[];
}

const EXPLORER_TX_BASE = "https://elysium.kinetiq.xyz/explorer/tx";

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
  const num = Number(formatUnits(bi, decimals));
  return formatCompactNumber(num, maxFrac);
}

function formatCountdown(remainingSec: number): string {
  const clamped = Math.max(0, Math.floor(remainingSec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function TerminalWorkspace({
  config,
  market,
  initialSwaps,
  initialCandles,
}: Props): JSX.Element {
  const channels = useMemo<readonly Channel[]>(
    () => [{ kind: "market", market: market.poolId }],
    [market.poolId],
  );
  const live = useLive(channels);

  const [intervalSeconds, setIntervalSeconds] = useState<number>(300);
  const [candles, setCandles] = useState<readonly CandleView[]>(initialCandles);
  const [chartLoading, setChartLoading] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState<number | null>(null);
  const [avatarFailed, setAvatarFailed] = useState<boolean>(false);
  const reqIdRef = useRef(0);

  const tokenMeta = useMemo(() => parseTokenMetadata(market.metadataUri), [market.metadataUri]);
  const showAvatarImg = Boolean(tokenMeta.image) && !avatarFailed;

  // Tick 1s clock client-side for live anti-sniper countdown without SSR hydration mismatch
  useEffect(() => {
    const updateNow = () => setNowSec(Math.floor(Date.now() / 1000));
    updateNow();
    const timer = setInterval(updateNow, 1_000);
    return () => clearInterval(timer);
  }, []);

  const handleIntervalChange = useCallback(
    (nextSeconds: number) => {
      const reqId = ++reqIdRef.current;
      setIntervalSeconds(nextSeconds);
      setChartLoading(true);
      void getCandles(market.poolId, nextSeconds, 200)
        .then((next) => {
          if (reqId === reqIdRef.current) setCandles(next);
        })
        .finally(() => {
          if (reqId === reqIdRef.current) setChartLoading(false);
        });
    },
    [market.poolId],
  );

  // Merge live WebSocket TradeMessages on top of initialSwaps cleanly
  const swaps = useMemo<readonly SwapView[]>(() => {
    const liveTrades: SwapView[] = [];
    const seenHashes = new Set<string>();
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
      if (seenHashes.has(hashLower)) continue;
      seenHashes.add(hashLower);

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
        logIndex: liveTrades.length,
        txHash,
        poolId: market.poolId,
        sender,
        side,
        quoteAmount,
        tokenAmount,
        protocolFee,
        vaultFee,
        tickAfter: market.currentTick,
        priceWad,
        timestamp,
      });
    }

    const merged: SwapView[] = [...liveTrades];
    for (const s of initialSwaps) {
      if (seenHashes.has(s.txHash.toLowerCase())) continue;
      seenHashes.add(s.txHash.toLowerCase());
      merged.push(s);
    }
    return merged.slice(0, 60);
  }, [live.messages, initialSwaps, market.poolId, market.token, market.currentTick]);

  const chartCandles = useMemo(() => toChartCandles(candles), [candles]);

  const rewardMeta = useMemo(() => findCuratedAsset(market.rewardToken), [market.rewardToken]);
  const rewardDecimals = rewardMeta?.decimals ?? market.quoteDecimals;

  const graduatedAtBucket = useMemo(() => {
    if (market.graduatedAt === null) return undefined;
    return Math.floor(market.graduatedAt / intervalSeconds) * intervalSeconds;
  }, [market.graduatedAt, intervalSeconds]);

  // Derive WebSocket Freshness Pill state
  const freshnessState: FreshnessState = useMemo(() => {
    if (live.freshness) return live.freshness.state;
    if (live.connection === "open") return "LIVE";
    if (live.connection === "connecting") return "SYNCING";
    if (live.connection === "degraded") return "DELAYED";
    return "RECONNECTING";
  }, [live.freshness, live.connection]);

  // Anti-sniper live countdown state (extra fee above base protocol + creator fee)
  const antiSniperEndSec = market.launchedAt + market.earlyBuyFeeWindow;
  const antiSniperRemaining =
    market.earlyBuyFeeWindow > 0 && nowSec !== null ? Math.max(0, antiSniperEndSec - nowSec) : 0;
  const antiSniperActive = antiSniperRemaining > 0;
  const extraSniperPips = Math.max(0, market.earlyBuyFeeStartPips - market.protocolFeePips - market.creatorFeePips);
  const currentSniperPct =
    antiSniperActive && market.earlyBuyFeeWindow > 0
      ? ((extraSniperPips / 10_000) * antiSniperRemaining) / market.earlyBuyFeeWindow
      : 0;

  const progressPct = Math.max(0, Math.min(100, market.graduationProgressBps / 100));
  const vaultTaxPct = (market.creatorFeePips / 10_000).toFixed(2);
  const protocolFeePct = (market.protocolFeePips / 10_000).toFixed(2);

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
        className="glass-card"
        style={{
          padding: "20px 22px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "20px",
        }}
      >
        {/* Left Identity Cluster */}
        <div style={{ display: "grid", gap: "10px", minWidth: "260px", maxWidth: "660px" }}>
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

            <div style={{ display: "grid", gap: "4px" }}>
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
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                <span className="pill mono">{market.quoteSymbol} PAIR</span>
                <span className={market.graduated ? "pill-up mono" : "pill-volt mono"}>
                  {market.graduated ? "GRADUATED V4" : `${progressPct.toFixed(1)}% CURVE`}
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

        {/* Right KPI Strip */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(112px, auto))",
            gap: "12px 20px",
            alignItems: "center",
          }}
        >
          <KpiCell
            label={`Market Cap (${market.quoteSymbol})`}
            value={`${formatCompactNumber(market.marketCapQuote)} ${market.quoteSymbol}`}
          />
          <KpiCell
            label="Volume"
            value={`${formatUnitsCompact(market.volumeQuote, market.quoteDecimals, 2)} ${market.quoteSymbol}`}
          />
          <KpiCell
            label="Burned to 0xdead"
            value={formatUnitsCompact(market.totalBurned, 18, 1)}
            accent="warn"
          />
          <KpiCell
            label="Dividends Streamed"
            value={`${formatUnitsCompact(market.totalDividends, rewardDecimals, 3)} ${market.rewardSymbol}`}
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
          <span style={{ fontWeight: 700, color: market.graduated ? "var(--up)" : "var(--text)" }}>
            {market.graduated ? "Graduation Milestone Reached · V4 Pool Active" : "Graduation Milestone"}
          </span>
          <div className="mono num" style={{ display: "flex", alignItems: "center", gap: "12px", fontSize: "11.5px" }}>
            <span style={{ color: "var(--text-dim)" }}>
              Tick {market.currentTick.toLocaleString("en-US")} → Graduation Tick{" "}
              {market.graduationTick.toLocaleString("en-US")}
            </span>
            <strong style={{ color: market.graduated ? "var(--up)" : "var(--volt)" }}>
              {progressPct.toFixed(2)}%
            </strong>
          </div>
        </div>
        <div className="progress-track">
          <div
            className={market.graduated ? "progress-fill-up" : "progress-fill"}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* 4. Main .grid-terminal Split Layout */}
      <div className="grid-terminal">
        {/* LEFT COLUMN: Interactive Chart + Live Trade Tape */}
        <div style={{ display: "grid", gap: "18px", minWidth: 0 }}>
          {/* Interactive Candlestick Chart Card */}
          <section className="glass-card" style={{ padding: "18px", display: "grid", gap: "12px" }}>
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
                intervalSeconds={intervalSeconds}
                onIntervalChange={handleIntervalChange}
                venue={market.graduated ? "Pool" : "Curve"}
                loading={chartLoading}
                {...(graduatedAtBucket !== undefined ? { graduatedAtBucket } : {})}
              />
            )}
          </section>

          {/* Live V4 Trade Tape Card */}
          <section className="glass-card" style={{ overflow: "hidden" }}>
            <div
              style={{
                padding: "16px 18px",
                borderBottom: "1px solid var(--border)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "10px",
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span className="live-dot-up" />
                <span className="eyebrow">LIVE V4 TRADE TAPE</span>
                <span className="pill mono" style={{ padding: "2px 8px", fontSize: "10.5px" }}>
                  {swaps.length} SWAPS
                </span>
              </div>
              <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                Elysium {config.chainId} · Verified On-Chain Events
              </span>
            </div>

            <div style={{ overflowX: "auto" }}>
              <table className="table-luxury">
                <thead>
                  <tr>
                    <th>SIDE</th>
                    <th>QUOTE AMOUNT ({market.quoteSymbol})</th>
                    <th>TOKEN AMOUNT ({market.symbol})</th>
                    <th>FEE ({market.quoteSymbol})</th>
                    <th title="Swap executor or router contract emitted by V4 PoolManager">EXECUTOR</th>
                    <th style={{ textAlign: "right" }}>TX</th>
                  </tr>
                </thead>
                <tbody>
                  {swaps.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        style={{ padding: "36px 16px", textAlign: "center", color: "var(--text-dim)", fontSize: "13px" }}
                      >
                        No V4 swaps recorded yet for ${market.symbol}. Execute the first trade on the right.
                      </td>
                    </tr>
                  ) : (
                    swaps.map((s) => {
                      const isBuyRow = s.side === "BUY";
                      const totalFeeWei = safeBigInt(s.vaultFee) + safeBigInt(s.protocolFee);
                      const quoteFormatted = Number(
                        formatUnits(safeBigInt(s.quoteAmount), market.quoteDecimals),
                      ).toLocaleString("en-US", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 4,
                      });
                      const tokenFormatted = Number(
                        formatUnits(safeBigInt(s.tokenAmount), 18),
                      ).toLocaleString("en-US", { maximumFractionDigits: 0 });
                      const feeNum = Number(formatUnits(totalFeeWei, market.quoteDecimals));
                      const feeFormatted =
                        totalFeeWei === 0n
                          ? "0"
                          : feeNum > 0 && feeNum < 0.0001
                            ? "<0.0001"
                            : feeNum.toLocaleString("en-US", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 5,
                              });

                      return (
                        <tr key={`${s.txHash}-${s.blockNumber}-${s.logIndex}`}>
                          <td>
                            <span
                              className="mono"
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                padding: "3px 9px",
                                borderRadius: "999px",
                                fontSize: "11px",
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
                          <td className="mono num" style={{ fontWeight: 600, color: "var(--text)" }}>
                            {quoteFormatted}
                          </td>
                          <td className="mono num" style={{ color: "var(--text-secondary)" }}>
                            {tokenFormatted}
                          </td>
                          <td className="mono num" style={{ color: "var(--text-dim)" }}>
                            {feeFormatted}
                          </td>
                          <td className="mono" style={{ color: "var(--text-dim)" }}>
                            {truncateAddress(s.sender)}
                          </td>
                          <td className="mono" style={{ textAlign: "right" }}>
                            <a
                              href={`${EXPLORER_TX_BASE}/${s.txHash}`}
                              target="_blank"
                              rel="noreferrer"
                              style={{
                                color: "var(--volt)",
                                fontSize: "12px",
                                fontWeight: 600,
                              }}
                            >
                              {truncateHash(s.txHash)} ↗
                            </a>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN (Sticky): Swap Panel + Dividend Vault Card */}
        <aside style={{ position: "sticky", top: "88px", display: "grid", gap: "16px" }}>
          <SwapPanelV4 market={market} config={config} />
          <DividendClaimCard market={market} config={config} />
        </aside>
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
  readonly sub?: string;
  readonly accent?: "volt" | "warn";
}): JSX.Element {
  const color =
    accent === "volt" ? "var(--volt)" : accent === "warn" ? "var(--warn)" : "var(--text)";
  return (
    <div style={{ display: "grid", gap: "2px" }}>
      <span style={{ fontSize: "11px", color: "var(--text-dim)", whiteSpace: "nowrap" }}>
        {label}
      </span>
      <span className="kpi-value" style={{ fontSize: "17px", color, whiteSpace: "nowrap" }}>
        {value}
      </span>
      {sub && (
        <span className="mono" style={{ fontSize: "10.5px", color: "var(--text-dim)" }}>
          {sub}
        </span>
      )}
    </div>
  );
}
