"use client";

import { useEffect, useMemo, useState } from "react";
import type { JSX } from "react";
import Link from "next/link";
import { erc20Abi, formatUnits } from "viem";
import {
  UNISWAP_V4_99901,
  findCuratedAsset,
} from "@sent/config";
import { sentVaultAbi } from "@sent/contracts";
import {
  buildClaimCreatorFeesIntent,
  buildClaimDividendsIntent,
  type TransactionIntent,
} from "@sent/sdk";
import {
  formatUsdCompact,
  resolveUsdPrice,
  type AppConfig,
  type MarketView,
  type PriceSnapshot,
} from "../lib/api.ts";
import { truncateAddress } from "../lib/format.ts";
import { parseTokenMetadata } from "../lib/metadata.ts";
import { getElysiumPublicClient } from "../lib/rpc.ts";
import { useWallet } from "../lib/wallet.ts";
import { useWatchlist } from "../lib/watchlist.ts";
import { MarketCard } from "./MarketCard.tsx";
import { ReviewCalldataModal } from "./ReviewCalldataModal.tsx";

export interface PortfolioDashboardProps {
  readonly config: AppConfig;
  readonly markets: readonly MarketView[];
  readonly prices: PriceSnapshot;
}

type TabKey = "rewards" | "holdings" | "launched" | "watchlist";

interface PositionState {
  readonly balance: bigint;
  readonly pendingDividends: bigint;
  readonly claimableCreator: bigint;
}

interface HoldingRow {
  readonly market: MarketView;
  readonly balance: bigint;
  readonly usdValue: number | null;
}

interface DividendRow {
  readonly market: MarketView & { readonly vault: `0x${string}` };
  readonly amount: bigint;
  readonly decimals: number;
  readonly formatted: string;
  readonly usdValue: number | null;
}

interface CreatorFeeRow {
  readonly market: MarketView & { readonly vault: `0x${string}` };
  readonly amount: bigint;
  readonly formatted: string;
  readonly usdValue: number | null;
}

const TOKEN_DECIMALS = 18;

function safeBigInt(raw: string): bigint {
  try {
    return BigInt(raw || "0");
  } catch {
    return 0n;
  }
}

function tickerInitials(symbol: string): string {
  const clean = symbol.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (clean.length >= 2) return clean.slice(0, 2);
  return (clean || "SN").padEnd(2, "X");
}

/** Pure BigInt string-slicing formatter: preserves precision and never hides non-zero dust as 0.000000. */
function formatPreciseBalance(amount: bigint, decimals: number, symbol: string): string {
  if (amount === 0n) return `0.000000 ${symbol}`;
  const raw = formatUnits(amount, decimals);
  const [whole = "0", frac = ""] = raw.split(".");
  const sixFrac = frac.padEnd(6, "0").slice(0, 6);
  if (whole === "0" && sixFrac === "000000") {
    return `< 0.000001 ${symbol}`;
  }
  const groupedWhole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${groupedWhole}.${sixFrac} ${symbol}`;
}

function formatCompactUnits(amount: bigint, decimals: number): string {
  if (amount === 0n) return "0";
  const val = Number(formatUnits(amount, decimals));
  if (!Number.isFinite(val) || val <= 0) return "0";
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(2)}K`;
  if (val >= 1) return val.toLocaleString("en-US", { maximumFractionDigits: 4 });
  if (val >= 0.0001) return val.toFixed(4);
  return "< 0.0001";
}

function TokenAvatar({
  symbol,
  metadataUri,
  highlight = false,
  size = 40,
}: {
  readonly symbol: string;
  readonly metadataUri: string;
  readonly highlight?: boolean;
  readonly size?: number;
}): JSX.Element {
  const meta = parseTokenMetadata(metadataUri);
  const initials = tickerInitials(symbol);
  if (meta.image) {
    return (
      <img
        src={meta.image}
        alt={`${symbol} token`}
        width={size}
        height={size}
        style={{
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: "11px",
          objectFit: "cover",
          border: highlight ? "1px solid rgba(198, 246, 0, 0.42)" : "1px solid rgba(255, 255, 255, 0.14)",
          background: "var(--bg-raised)",
          flexShrink: 0,
        }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="mono"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: "11px",
        background: highlight
          ? "linear-gradient(135deg, rgba(198, 246, 0, 0.2) 0%, rgba(16, 20, 24, 0.95) 100%)"
          : "radial-gradient(circle at 30% 25%, #1a222a 0%, #090c0f 100%)",
        border: highlight ? "1px solid rgba(198, 246, 0, 0.42)" : "1px solid rgba(255, 255, 255, 0.12)",
        color: "var(--volt-glow)",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: "12px",
        fontWeight: 800,
        letterSpacing: "0.04em",
        flexShrink: 0,
      }}
    >
      {initials}
    </span>
  );
}

export function PortfolioDashboard({ config, markets, prices }: PortfolioDashboardProps): JSX.Element {
  const wallet = useWallet();
  const watchlist = useWatchlist();
  const [tab, setTab] = useState<TabKey>("rewards");
  const [positions, setPositions] = useState<ReadonlyMap<string, PositionState>>(() => new Map());
  const [loading, setLoading] = useState<boolean>(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState<number>(0);
  const [intent, setIntent] = useState<TransactionIntent | null>(null);

  useEffect(() => {
    if (!wallet.address || markets.length === 0) {
      setPositions(new Map());
      setLoading(false);
      setScanError(null);
      return;
    }

    const account = wallet.address;
    const client = getElysiumPublicClient(config.chainId);
    let alive = true;

    const runMulticall = async () => {
      setLoading(true);
      setScanError(null);
      try {
        const vaultMarkets = markets.filter(
          (m): m is MarketView & { readonly vault: `0x${string}` } => m.vault !== null,
        );

        const balanceCalls = markets.map((m) => ({
          address: m.token,
          abi: erc20Abi,
          functionName: "balanceOf" as const,
          args: [account] as const,
        }));

        const dividendCalls = vaultMarkets.map((m) => ({
          address: m.vault,
          abi: sentVaultAbi,
          functionName: "pendingDividends" as const,
          args: [account] as const,
        }));

        const creatorCalls = vaultMarkets.map((m) => ({
          address: m.vault,
          abi: sentVaultAbi,
          functionName: "claimableCreator" as const,
          args: [account] as const,
        }));

        const results = await client.multicall({
          multicallAddress: UNISWAP_V4_99901.multicall3,
          batchSize: 8192,
          allowFailure: true,
          contracts: [...balanceCalls, ...dividendCalls, ...creatorCalls],
        });

        if (!alive) return;

        const next = new Map<string, PositionState>();
        const readBigInt = (idx: number): bigint => {
          const item = results[idx];
          return item && item.status === "success" && typeof item.result === "bigint" ? item.result : 0n;
        };

        for (let i = 0; i < markets.length; i++) {
          const m = markets[i];
          if (!m) continue;
          next.set(m.token.toLowerCase(), {
            balance: readBigInt(i),
            pendingDividends: 0n,
            claimableCreator: 0n,
          });
        }

        const divOffset = markets.length;
        const creatorOffset = markets.length + vaultMarkets.length;

        for (let i = 0; i < vaultMarkets.length; i++) {
          const m = vaultMarkets[i];
          if (!m) continue;
          const key = m.token.toLowerCase();
          const prev = next.get(key) ?? { balance: 0n, pendingDividends: 0n, claimableCreator: 0n };
          next.set(key, {
            balance: prev.balance,
            pendingDividends: readBigInt(divOffset + i),
            claimableCreator: readBigInt(creatorOffset + i),
          });
        }

        setPositions(next);
      } catch {
        if (alive) {
          setScanError("Unable to reach Elysium RPC for live balances. Tap Refresh to retry.");
        }
      } finally {
        if (alive) setLoading(false);
      }
    };

    void runMulticall();
    return () => {
      alive = false;
    };
  }, [wallet.address, markets, config.chainId, refreshNonce]);

  const {
    holdingRows,
    dividendRows,
    creatorFeeRows,
    launchedMarkets,
    watchlistedMarkets,
    totalHoldingsUsd,
    totalDividendsUsd,
    totalCreatorUsd,
  } = useMemo(() => {
    const holdings: HoldingRow[] = [];
    const dividends: DividendRow[] = [];
    const creatorFees: CreatorFeeRow[] = [];
    const launched: MarketView[] = [];
    const watched: MarketView[] = [];

    const connectedLower = wallet.address?.toLowerCase() ?? null;
    let holdUsdSum = 0;
    let divUsdSum = 0;
    let creatorUsdSum = 0;

    for (const m of markets) {
      if (watchlist.has(m.token)) watched.push(m);
      if (connectedLower && m.creator.toLowerCase() === connectedLower) launched.push(m);

      const pos = positions.get(m.token.toLowerCase());
      if (!pos) continue;

      const quoteUsd = resolveUsdPrice(prices, m.quote, m.quoteSymbol);

      if (pos.balance > 0n) {
        const tokenUnits = Number(formatUnits(pos.balance, TOKEN_DECIMALS));
        const usd =
          quoteUsd !== null && Number.isFinite(m.priceQuote) && m.priceQuote > 0 && Number.isFinite(tokenUnits)
            ? tokenUnits * m.priceQuote * quoteUsd
            : null;
        if (usd !== null) holdUsdSum += usd;
        holdings.push({ market: m, balance: pos.balance, usdValue: usd });
      }

      if (m.vault && pos.pendingDividends > 0n) {
        const rewardMeta = findCuratedAsset(m.rewardToken);
        const rewardDec = rewardMeta?.decimals ?? m.quoteDecimals;
        const rewardUsdPrice = resolveUsdPrice(prices, m.rewardToken, m.rewardSymbol);
        const rewardUnits = Number(formatUnits(pos.pendingDividends, rewardDec));
        const usd = rewardUsdPrice !== null && Number.isFinite(rewardUnits) ? rewardUnits * rewardUsdPrice : null;
        if (usd !== null) divUsdSum += usd;
        dividends.push({
          market: { ...m, vault: m.vault },
          amount: pos.pendingDividends,
          decimals: rewardDec,
          formatted: formatPreciseBalance(pos.pendingDividends, rewardDec, m.rewardSymbol),
          usdValue: usd,
        });
      }

      if (m.vault && pos.claimableCreator > 0n) {
        const creatorUnits = Number(formatUnits(pos.claimableCreator, m.quoteDecimals));
        const usd = quoteUsd !== null && Number.isFinite(creatorUnits) ? creatorUnits * quoteUsd : null;
        if (usd !== null) creatorUsdSum += usd;
        creatorFees.push({
          market: { ...m, vault: m.vault },
          amount: pos.claimableCreator,
          formatted: formatPreciseBalance(pos.claimableCreator, m.quoteDecimals, m.quoteSymbol),
          usdValue: usd,
        });
      }
    }

    holdings.sort((a, b) => {
      if ((b.usdValue ?? -1) !== (a.usdValue ?? -1)) return (b.usdValue ?? -1) - (a.usdValue ?? -1);
      return b.balance > a.balance ? 1 : b.balance < a.balance ? -1 : 0;
    });
    dividends.sort((a, b) => (b.usdValue ?? -1) - (a.usdValue ?? -1));
    creatorFees.sort((a, b) => (b.usdValue ?? -1) - (a.usdValue ?? -1));
    launched.sort((a, b) => b.launchedAt - a.launchedAt);

    return {
      holdingRows: holdings,
      dividendRows: dividends,
      creatorFeeRows: creatorFees,
      launchedMarkets: launched,
      watchlistedMarkets: watched,
      totalHoldingsUsd: holdUsdSum,
      totalDividendsUsd: divUsdSum,
      totalCreatorUsd: creatorUsdSum,
    };
  }, [markets, positions, prices, wallet.address, watchlist]);

  const totalClaimableCount = dividendRows.length + creatorFeeRows.length;
  const graduatedLaunchedCount = launchedMarkets.filter((m) => m.graduated).length;

  const tabs: readonly { readonly key: TabKey; readonly label: string; readonly count: number }[] = [
    { key: "rewards", label: "Claimable Rewards", count: totalClaimableCount },
    { key: "holdings", label: "Holdings", count: holdingRows.length },
    { key: "launched", label: "Launched by You", count: launchedMarkets.length },
    { key: "watchlist", label: "Watchlist ★", count: watchlistedMarkets.length },
  ];

  return (
    <div style={{ display: "grid", gap: "32px", paddingTop: "40px", paddingBottom: "40px" }}>
      {/* Hero Header */}
      <section className="hero-aura">
        <div className="container-wide" style={{ display: "grid", gap: "26px" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-end",
              flexWrap: "wrap",
              gap: "20px",
            }}
          >
            <div style={{ display: "grid", gap: "12px", maxWidth: "660px" }}>
              <div>
                <span className="pill-volt" style={{ padding: "6px 13px", fontSize: "11px", letterSpacing: "0.08em" }}>
                  <span className="live-dot" />
                  KINETIQ ELYSIUM · ONE-STOP PORTFOLIO
                </span>
              </div>

              <h1
                style={{
                  fontSize: "clamp(2.1rem, 4vw, 3.1rem)",
                  fontWeight: 800,
                  letterSpacing: "-0.035em",
                  lineHeight: 1.06,
                  color: "var(--text)",
                }}
              >
                Your <span className="text-shimmer">Portfolio</span>
              </h1>

              <p style={{ fontSize: "15px", color: "var(--text-secondary)", lineHeight: 1.6 }}>
                Track SENT token positions, claim streamed stock dividends and unlocked creator fees in one click, and
                manage your Elysium launches.
              </p>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              {wallet.address ? (
                <>
                  <span className="pill-volt mono" style={{ padding: "8px 13px", fontSize: "12px" }}>
                    <span className="live-dot-up" />
                    {truncateAddress(wallet.address)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRefreshNonce((n) => n + 1)}
                    disabled={loading}
                    className="btn-ghost"
                    style={{ padding: "9px 14px", fontSize: "12.5px" }}
                  >
                    {loading ? "Syncing…" : "Refresh"}
                  </button>
                </>
              ) : null}
              <Link href="/create" className="btn-ghost" style={{ padding: "10px 16px", fontSize: "13px" }}>
                + Launch Token
              </Link>
            </div>
          </div>

          {/* Disconnected Connect Prompt */}
          {!wallet.address && (
            <div
              className="glass-card-volt anim-up"
              style={{
                padding: "24px 26px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "18px",
              }}
            >
              <div style={{ display: "grid", gap: "6px", maxWidth: "640px" }}>
                <span className="eyebrow">WALLET SCAN READY</span>
                <div style={{ fontSize: "18px", fontWeight: 800, letterSpacing: "-0.02em", color: "var(--text)" }}>
                  Connect your wallet to scan live Elysium balances &amp; claimable stock dividends.
                </div>
                <p style={{ fontSize: "13.5px", color: "var(--text-secondary)", lineHeight: 1.55 }}>
                  One batched Multicall3 read across all {markets.length} indexed markets reveals your holdings,
                  pending stock dividends, unlocked creator fees, and deployed launches. Your{" "}
                  <strong style={{ color: "var(--volt)" }}>Watchlist ★</strong> works even while disconnected.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void wallet.connect()}
                disabled={wallet.connecting}
                className="btn-volt"
                style={{ padding: "13px 24px", fontSize: "14px" }}
              >
                {wallet.connecting ? "Connecting…" : "Connect Wallet →"}
              </button>
            </div>
          )}

          {scanError && (
            <div
              role="alert"
              style={{
                padding: "12px 16px",
                borderRadius: "12px",
                background: "var(--down-dim)",
                border: "1px solid rgba(251, 113, 133, 0.35)",
                color: "var(--down)",
                fontSize: "13px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                flexWrap: "wrap",
              }}
            >
              <span>{scanError}</span>
              <button
                type="button"
                onClick={() => setRefreshNonce((n) => n + 1)}
                className="btn-subtle"
                style={{ borderColor: "rgba(251, 113, 133, 0.45)", color: "var(--down)" }}
              >
                Retry Scan
              </button>
            </div>
          )}

          {/* Top 4 Summary KPI Cards */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "16px",
            }}
          >
            <KpiCard
              label="EST. HOLDINGS VALUE"
              value={
                wallet.address
                  ? holdingRows.length > 0 && holdingRows.every((r) => r.usdValue === null)
                    ? "—"
                    : formatUsdCompact(totalHoldingsUsd) ?? "$0"
                  : "—"
              }
              sub={
                wallet.address
                  ? loading
                    ? "Scanning Elysium balances…"
                    : `${holdingRows.length} active position${holdingRows.length === 1 ? "" : "s"}`
                  : "Connect wallet to scan"
              }
            />
            <KpiCard
              label="CLAIMABLE STOCK DIVIDENDS"
              value={
                wallet.address
                  ? dividendRows.length > 0 && dividendRows.every((r) => r.usdValue === null)
                    ? "—"
                    : formatUsdCompact(totalDividendsUsd) ?? "$0"
                  : "—"
              }
              sub={
                wallet.address
                  ? `${dividendRows.length} vault${dividendRows.length === 1 ? "" : "s"} ready to claim`
                  : "Hourly on-chain stock streams"
              }
              tone={dividendRows.length > 0 ? "volt" : "default"}
            />
            <KpiCard
              label="UNLOCKED CREATOR FEES"
              value={
                wallet.address
                  ? creatorFeeRows.length > 0 && creatorFeeRows.every((r) => r.usdValue === null)
                    ? "—"
                    : formatUsdCompact(totalCreatorUsd) ?? "$0"
                  : "—"
              }
              sub={
                wallet.address
                  ? `${creatorFeeRows.length} vault${creatorFeeRows.length === 1 ? "" : "s"} unlocked`
                  : "Available from block 1"
              }
              tone={creatorFeeRows.length > 0 ? "up" : "default"}
            />
            <KpiCard
              label="TOKENS LAUNCHED"
              value={wallet.address ? launchedMarkets.length.toLocaleString("en-US") : "—"}
              sub={
                wallet.address
                  ? `${graduatedLaunchedCount} graduated · Elysium ${config.chainId}`
                  : "Deploy for 0 HYPE fee"
              }
            />
          </div>
        </div>
      </section>

      {/* Tabs + Panel Content */}
      <section className="container-wide" style={{ display: "grid", gap: "20px" }}>
        <div
          className="glass-card"
          style={{
            padding: "8px",
            display: "flex",
            flexWrap: "wrap",
            gap: "6px",
            alignItems: "center",
          }}
          role="tablist"
          aria-label="Portfolio sections"
        >
          {tabs.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.key)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "9px 15px",
                  borderRadius: "10px",
                  fontSize: "13px",
                  fontWeight: 700,
                  background: active ? "var(--volt)" : "transparent",
                  color: active ? "#050607" : "var(--text-secondary)",
                  border: active ? "1px solid rgba(232, 255, 120, 0.75)" : "1px solid transparent",
                  transition: "all 150ms var(--ease-out)",
                }}
              >
                <span>{t.label}</span>
                <span
                  className="mono"
                  style={{
                    fontSize: "11px",
                    fontWeight: 800,
                    padding: "1px 7px",
                    borderRadius: "999px",
                    background: active ? "rgba(5, 6, 7, 0.16)" : "rgba(255, 255, 255, 0.06)",
                    color: active ? "#050607" : t.count > 0 ? "var(--volt)" : "var(--text-dim)",
                  }}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: CLAIMABLE REWARDS */}
        {tab === "rewards" && (
          <div style={{ display: "grid", gap: "22px" }}>
            {!wallet.address ? (
              <EmptyState
                title="Connect your wallet to claim rewards"
                body="Sign in with your Elysium wallet to check claimable wNVDAx, wSPYx, EQTSLA, and HYPE dividends across every vault."
                primaryLabel={wallet.connecting ? "Connecting…" : "Connect Wallet"}
                onPrimaryClick={() => void wallet.connect()}
                secondaryHref="/explore?filter=stocks_dividend"
                secondaryLabel="Browse Dividend Payers →"
              />
            ) : loading && totalClaimableCount === 0 ? (
              <div className="glass-card" style={{ padding: "36px 24px", textAlign: "center", color: "var(--text-dim)", fontSize: "13.5px" }}>
                Scanning {markets.length} Elysium vaults via Multicall3…
              </div>
            ) : totalClaimableCount === 0 ? (
              <EmptyState
                title="No claimable rewards right now"
                body="Hold any dividend-paying SENT token to stream real stocks every hour, or launch your own token to earn unlocked creator fees from block 1."
                primaryHref="/explore?filter=stocks_dividend"
                primaryLabel="Explore Dividend Payers"
                secondaryHref="/create"
                secondaryLabel="Launch Token — Free →"
              />
            ) : (
              <>
                {dividendRows.length > 0 && (
                  <div style={{ display: "grid", gap: "12px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
                      <span className="eyebrow">STOCK &amp; HOLDER DIVIDENDS ({dividendRows.length})</span>
                      <span className="mono" style={{ fontSize: "12px", color: "var(--volt)" }}>
                        {formatUsdCompact(totalDividendsUsd) ?? "$0"} total
                      </span>
                    </div>

                    <div style={{ display: "grid", gap: "12px" }}>
                      {dividendRows.map((row) => (
                        <div
                          key={`div-${row.market.poolId}`}
                          className="glass-card-volt"
                          style={{
                            padding: "18px 20px",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: "16px",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: "13px", minWidth: 0 }}>
                            <TokenAvatar symbol={row.market.symbol} metadataUri={row.market.metadataUri} highlight />
                            <div style={{ display: "grid", gap: "4px", minWidth: 0 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                                <Link
                                  href={`/t/${row.market.token}`}
                                  style={{ fontWeight: 800, fontSize: "15.5px", color: "var(--text)" }}
                                >
                                  ${row.market.symbol}
                                </Link>
                                <span className="pill-stock" style={{ padding: "2px 9px", fontSize: "10.5px" }}>
                                  {row.market.rewardSymbol}
                                </span>
                              </div>
                              <div style={{ display: "flex", alignItems: "baseline", gap: "10px", flexWrap: "wrap" }}>
                                <span className="kpi-value" style={{ fontSize: "17px", color: "var(--volt)" }}>
                                  {row.formatted}
                                </span>
                                {row.usdValue !== null && (
                                  <span className="mono num" style={{ fontSize: "12px", color: "var(--text-dim)" }}>
                                    ≈ {formatUsdCompact(row.usdValue)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                            <Link href={`/t/${row.market.token}`} className="btn-subtle" style={{ padding: "9px 12px" }}>
                              Terminal
                            </Link>
                            <button
                              type="button"
                              onClick={() =>
                                setIntent(
                                  buildClaimDividendsIntent({
                                    chainId: config.chainId,
                                    vault: row.market.vault,
                                    rewardSymbol: row.market.rewardSymbol,
                                    pendingAmountDisplay: row.formatted,
                                  }),
                                )
                              }
                              className="btn-volt"
                              style={{ padding: "10px 18px", fontSize: "13px" }}
                            >
                              Claim {row.market.rewardSymbol}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {creatorFeeRows.length > 0 && (
                  <div style={{ display: "grid", gap: "12px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
                      <span className="eyebrow" style={{ color: "var(--up)" }}>
                        UNLOCKED CREATOR FEES ({creatorFeeRows.length})
                      </span>
                      <span className="mono" style={{ fontSize: "12px", color: "var(--up)" }}>
                        {formatUsdCompact(totalCreatorUsd) ?? "$0"} total
                      </span>
                    </div>

                    <div style={{ display: "grid", gap: "12px" }}>
                      {creatorFeeRows.map((row) => (
                        <div
                          key={`creator-${row.market.poolId}`}
                          className="glass-card"
                          style={{
                            padding: "18px 20px",
                            borderColor: "rgba(52, 211, 153, 0.28)",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: "16px",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: "13px", minWidth: 0 }}>
                            <TokenAvatar symbol={row.market.symbol} metadataUri={row.market.metadataUri} />
                            <div style={{ display: "grid", gap: "4px", minWidth: 0 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                                <Link
                                  href={`/t/${row.market.token}`}
                                  style={{ fontWeight: 800, fontSize: "15.5px", color: "var(--text)" }}
                                >
                                  ${row.market.symbol}
                                </Link>
                                <span className="pill-up" style={{ padding: "2px 9px", fontSize: "10px" }}>
                                  CREATOR FEE · {row.market.quoteSymbol}
                                </span>
                              </div>
                              <div style={{ display: "flex", alignItems: "baseline", gap: "10px", flexWrap: "wrap" }}>
                                <span className="kpi-value" style={{ fontSize: "17px", color: "var(--up)" }}>
                                  {row.formatted}
                                </span>
                                {row.usdValue !== null && (
                                  <span className="mono num" style={{ fontSize: "12px", color: "var(--text-dim)" }}>
                                    ≈ {formatUsdCompact(row.usdValue)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                            <Link href={`/t/${row.market.token}`} className="btn-subtle" style={{ padding: "9px 12px" }}>
                              Manage
                            </Link>
                            <button
                              type="button"
                              onClick={() =>
                                setIntent(
                                  buildClaimCreatorFeesIntent({
                                    chainId: config.chainId,
                                    vault: row.market.vault,
                                    quoteSymbol: row.market.quoteSymbol,
                                    claimableDisplay: row.formatted,
                                  }),
                                )
                              }
                              className="btn-ghost"
                              style={{
                                padding: "10px 16px",
                                fontSize: "13px",
                                borderColor: "rgba(52, 211, 153, 0.45)",
                                color: "var(--up)",
                              }}
                            >
                              Claim Creator Fees
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* TAB 2: HOLDINGS */}
        {tab === "holdings" && (
          <div>
            {!wallet.address ? (
              <EmptyState
                title="Connect your wallet to view holdings"
                body="See every SENT token held by your wallet along with live USD valuation and direct V4 trade links."
                primaryLabel={wallet.connecting ? "Connecting…" : "Connect Wallet"}
                onPrimaryClick={() => void wallet.connect()}
                secondaryHref="/explore"
                secondaryLabel="Explore Markets →"
              />
            ) : loading && holdingRows.length === 0 ? (
              <div className="glass-card" style={{ padding: "36px 24px", textAlign: "center", color: "var(--text-dim)", fontSize: "13.5px" }}>
                Scanning token balances…
              </div>
            ) : holdingRows.length === 0 ? (
              <EmptyState
                title="No SENT token holdings found"
                body="Explore live Elysium Uniswap V4 pools to acquire dividend-paying or deflationary tokens."
                primaryHref="/explore"
                primaryLabel="Explore Markets"
                secondaryHref="/create"
                secondaryLabel="Launch Token — Free →"
              />
            ) : (
              <div className="glass-card" style={{ overflowX: "auto" }}>
                <table className="table-luxury">
                  <thead>
                    <tr>
                      <th>Token</th>
                      <th>Balance</th>
                      <th>Est. Value</th>
                      <th>Rewards</th>
                      <th style={{ textAlign: "right" }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {holdingRows.map((row) => (
                      <tr key={row.market.poolId}>
                        <td>
                          <Link
                            href={`/t/${row.market.token}`}
                            style={{ display: "flex", alignItems: "center", gap: "11px", textDecoration: "none" }}
                          >
                            <TokenAvatar
                              symbol={row.market.symbol}
                              metadataUri={row.market.metadataUri}
                              highlight={row.market.holderBps > 0}
                              size={36}
                            />
                            <span style={{ display: "grid", gap: "1px" }}>
                              <span style={{ fontWeight: 700, color: "var(--text)" }}>
                                ${row.market.symbol}{" "}
                                <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)", fontWeight: 500 }}>
                                  /{row.market.quoteSymbol}
                                </span>
                              </span>
                              <span style={{ fontSize: "11px", color: "var(--text-dim)" }}>{row.market.name}</span>
                            </span>
                          </Link>
                        </td>
                        <td className="mono num" style={{ fontWeight: 600 }}>
                          {formatCompactUnits(row.balance, TOKEN_DECIMALS)}{" "}
                          <span style={{ color: "var(--text-dim)", fontWeight: 400 }}>${row.market.symbol}</span>
                        </td>
                        <td className="mono num" style={{ fontWeight: 700, color: "var(--text)" }}>
                          {row.usdValue !== null ? (formatUsdCompact(row.usdValue) ?? "—") : "—"}
                        </td>
                        <td>
                          {row.market.holderBps > 0 ? (
                            <span className="pill-stock" style={{ padding: "3px 9px", fontSize: "10px" }}>
                              Pays {row.market.rewardSymbol}
                            </span>
                          ) : row.market.buybackBurnBps > 0 ? (
                            <span className="pill-volt mono" style={{ padding: "3px 9px", fontSize: "10px" }}>
                              Buyback &amp; Burn
                            </span>
                          ) : (
                            <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                              0% Tax
                            </span>
                          )}
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <Link href={`/t/${row.market.token}`} className="btn-subtle" style={{ padding: "6px 12px" }}>
                            Trade →
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: LAUNCHED BY YOU */}
        {tab === "launched" && (
          <div>
            {!wallet.address ? (
              <EmptyState
                title="Connect your wallet to manage launches"
                body="Track graduation progress, swap activity, supply burned, and streamed stock dividends for every token you deployed."
                primaryLabel={wallet.connecting ? "Connecting…" : "Connect Wallet"}
                onPrimaryClick={() => void wallet.connect()}
                secondaryHref="/create"
                secondaryLabel="Launch Token — Free →"
              />
            ) : launchedMarkets.length === 0 ? (
              <EmptyState
                title="You have not launched a token yet"
                body="Deploy a permanent Uniswap V4 pool with 0 HYPE launch fee, unlocked creator fees, and 100% on-chain Stock Dividends."
                primaryHref="/create"
                primaryLabel="Launch Token — Free"
                secondaryHref="/explore"
                secondaryLabel="Explore Markets →"
              />
            ) : (
              <div className="glass-card" style={{ overflowX: "auto" }}>
                <table className="table-luxury">
                  <thead>
                    <tr>
                      <th>Token</th>
                      <th>Graduation</th>
                      <th style={{ textAlign: "right" }}>Swaps</th>
                      <th style={{ textAlign: "right" }}>Burned</th>
                      <th style={{ textAlign: "right" }}>Dividends Streamed</th>
                      <th style={{ textAlign: "right" }}>Manage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {launchedMarkets.map((m) => {
                      const progressPct = Math.min(100, Math.max(0, m.graduationProgressBps / 100));
                      const rewardMeta = findCuratedAsset(m.rewardToken);
                      const rewardDec = rewardMeta?.decimals ?? m.quoteDecimals;
                      return (
                        <tr key={m.poolId}>
                          <td>
                            <Link
                              href={`/t/${m.token}`}
                              style={{ display: "flex", alignItems: "center", gap: "11px", textDecoration: "none" }}
                            >
                              <TokenAvatar
                                symbol={m.symbol}
                                metadataUri={m.metadataUri}
                                highlight={m.holderBps > 0}
                                size={36}
                              />
                              <span style={{ display: "grid", gap: "1px" }}>
                                <span style={{ fontWeight: 700, color: "var(--text)" }}>
                                  ${m.symbol}{" "}
                                  <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)", fontWeight: 500 }}>
                                    /{m.quoteSymbol}
                                  </span>
                                </span>
                                <span style={{ fontSize: "11px", color: "var(--text-dim)" }}>{m.name}</span>
                              </span>
                            </Link>
                          </td>
                          <td style={{ minWidth: "155px" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                              <div className="progress-track" style={{ width: "86px" }}>
                                <div
                                  className={m.graduated ? "progress-fill-up" : "progress-fill"}
                                  style={{ width: `${m.graduated ? 100 : Math.max(3, progressPct)}%` }}
                                />
                              </div>
                              <span
                                className="mono"
                                style={{
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  color: m.graduated ? "var(--up)" : "var(--text-secondary)",
                                }}
                              >
                                {m.graduated ? "Graduated" : `${progressPct.toFixed(0)}%`}
                              </span>
                            </div>
                          </td>
                          <td className="mono num" style={{ textAlign: "right", fontWeight: 600 }}>
                            {m.swapCount.toLocaleString("en-US")}
                          </td>
                          <td className="mono num" style={{ textAlign: "right" }}>
                            {formatCompactUnits(safeBigInt(m.totalBurned), TOKEN_DECIMALS)}{" "}
                            <span style={{ color: "var(--text-dim)" }}>${m.symbol}</span>
                          </td>
                          <td className="mono num" style={{ textAlign: "right" }}>
                            {m.holderBps > 0 ? (
                              <>
                                {formatCompactUnits(safeBigInt(m.totalDividends), rewardDec)}{" "}
                                <span style={{ color: "var(--volt)" }}>{m.rewardSymbol}</span>
                              </>
                            ) : (
                              <span style={{ color: "var(--text-dim)" }}>—</span>
                            )}
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <Link href={`/t/${m.token}`} className="btn-subtle" style={{ padding: "6px 12px" }}>
                              Manage →
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: WATCHLIST ★ (works disconnected too!) */}
        {tab === "watchlist" && (
          <div>
            {watchlistedMarkets.length === 0 ? (
              <EmptyState
                title="Your watchlist is empty"
                body="Click the ★ star on any market card or list row to track its live USD market cap and graduation progress here."
                primaryHref="/explore"
                primaryLabel="Explore Markets"
                secondaryHref="/create"
                secondaryLabel="Launch Token — Free →"
              />
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(310px, 1fr))",
                  gap: "18px",
                }}
              >
                {watchlistedMarkets.map((market) => (
                  <MarketCard key={market.poolId} market={market} prices={prices} />
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      <ReviewCalldataModal
        intent={intent}
        onClose={() => setIntent(null)}
        onSuccess={() => setRefreshNonce((n) => n + 1)}
      />
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  tone = "default",
}: {
  readonly label: string;
  readonly value: string;
  readonly sub: string;
  readonly tone?: "default" | "volt" | "up";
}): JSX.Element {
  const color = tone === "volt" ? "var(--volt)" : tone === "up" ? "var(--up)" : "var(--text)";
  return (
    <div
      className={tone === "volt" ? "glass-card-volt" : "glass-card"}
      style={{
        padding: "20px 22px",
        display: "grid",
        gap: "5px",
      }}
    >
      <span
        className="mono"
        style={{ fontSize: "10px", fontWeight: 700, letterSpacing: "0.08em", color: "var(--text-dim)" }}
      >
        {label}
      </span>
      <span className="kpi-value" style={{ fontSize: "27px", color, lineHeight: 1.15 }}>
        {value}
      </span>
      <span style={{ fontSize: "12px", color: "var(--text-dim)" }}>{sub}</span>
    </div>
  );
}

function EmptyState({
  title,
  body,
  primaryHref,
  primaryLabel,
  onPrimaryClick,
  secondaryHref,
  secondaryLabel,
}: {
  readonly title: string;
  readonly body: string;
  readonly primaryHref?: string;
  readonly primaryLabel: string;
  readonly onPrimaryClick?: () => void;
  readonly secondaryHref?: string;
  readonly secondaryLabel?: string;
}): JSX.Element {
  return (
    <div
      className="glass-card anim-up"
      style={{
        padding: "48px 24px",
        textAlign: "center",
        display: "grid",
        justifyItems: "center",
        gap: "14px",
      }}
    >
      <div style={{ fontSize: "18px", fontWeight: 800, letterSpacing: "-0.02em", color: "var(--text)" }}>
        {title}
      </div>
      <p style={{ fontSize: "13.5px", color: "var(--text-secondary)", maxWidth: "480px", lineHeight: 1.6 }}>
        {body}
      </p>
      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", justifyContent: "center", paddingTop: "4px" }}>
        {primaryHref ? (
          <Link href={primaryHref} className="btn-volt" style={{ padding: "11px 20px", fontSize: "13px" }}>
            {primaryLabel}
          </Link>
        ) : (
          <button type="button" onClick={onPrimaryClick} className="btn-volt" style={{ padding: "11px 20px", fontSize: "13px" }}>
            {primaryLabel}
          </button>
        )}
        {secondaryHref && secondaryLabel && (
          <Link href={secondaryHref} className="btn-ghost" style={{ padding: "11px 18px", fontSize: "13px" }}>
            {secondaryLabel}
          </Link>
        )}
      </div>
    </div>
  );
}
