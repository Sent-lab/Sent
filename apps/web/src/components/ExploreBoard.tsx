"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { MarketView } from "../lib/api.ts";
import { MarketCard } from "./MarketCard.tsx";
import type { JSX } from "react";

export interface ExploreBoardProps {
  readonly initialMarkets: readonly MarketView[];
  readonly initialFilter?: string;
  readonly initialSort?: string;
  readonly compact?: boolean;
}

type FilterKey = "all" | "stocks_dividend" | "graduated" | "new";
type SortKey = "volume" | "new" | "graduation";
type ViewMode = "grid" | "table";

function parseFilter(value: string | undefined): FilterKey {
  if (value === "stocks_dividend" || value === "graduated" || value === "new") return value;
  return "all";
}

function parseSort(value: string | undefined): SortKey {
  if (value === "new" || value === "graduation" || value === "volume") return value;
  return "volume";
}

function safeBigInt(raw: string): bigint {
  try {
    return BigInt(raw || "0");
  } catch {
    return 0n;
  }
}

function formatMcapCompact(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  if (value >= 10) return value.toFixed(1);
  return value.toFixed(2);
}

interface BlueprintSpec {
  readonly id: string;
  readonly title: string;
  readonly href: string;
  readonly pair: string;
  readonly taxLabel: string;
  readonly badge: string;
  readonly badgeStyle: "stock" | "volt";
  readonly description: string;
  readonly creatorPct: number;
  readonly burnPct: number;
  readonly holderPct: number;
  readonly rewardLabel: string | null;
  readonly extraTag?: string;
}

const BLUEPRINTS: readonly BlueprintSpec[] = [
  {
    id: "nvda",
    title: "NVIDIA Dividend Engine",
    href: "/create?preset=stock_dividend",
    pair: "HYPE Pair",
    taxLabel: "5% Tax",
    badge: "PAYS wNVDAx",
    badgeStyle: "stock",
    description:
      "Auto-swaps 50% of vault tax via live 1-hop Elysium V4 pools into tokenized NVIDIA equity streamed hourly to holders.",
    creatorPct: 20,
    burnPct: 30,
    holderPct: 50,
    rewardLabel: "50% wNVDAx",
  },
  {
    id: "deflationary",
    title: "Hyper-Deflationary Meme",
    href: "/create?preset=deflationary",
    pair: "HYPE Pair",
    taxLabel: "3% Tax",
    badge: "70% BUYBACK & BURN",
    badgeStyle: "volt",
    description:
      "Aggressive on-chain supply contraction with 70% permanent buyback-and-burn and 30% unlocked block-1 creator revenue.",
    creatorPct: 30,
    burnPct: 70,
    holderPct: 0,
    rewardLabel: null,
  },
  {
    id: "antisniper",
    title: "Anti-Sniper Fortress",
    href: "/create?preset=antisniper",
    pair: "HYPE Pair",
    taxLabel: "5% Tax · 15m 50%→0%",
    badge: "PAYS wSPYx",
    badgeStyle: "stock",
    description:
      "Linear 15-minute anti-sniper decay curve (50% → 0%) with dev-buy exemption and 50% S&P 500 xStock dividend streaming.",
    creatorPct: 20,
    burnPct: 30,
    holderPct: 50,
    rewardLabel: "50% wSPYx",
    extraTag: "15M LINEAR DECAY",
  },
] as const;

const FILTER_OPTIONS: readonly { readonly key: FilterKey; readonly label: string }[] = [
  { key: "all", label: "All" },
  { key: "stocks_dividend", label: "Stock Dividends ★" },
  { key: "graduated", label: "Graduated" },
  { key: "new", label: "New" },
] as const;

const SORT_OPTIONS: readonly { readonly key: SortKey; readonly label: string }[] = [
  { key: "volume", label: "Volume" },
  { key: "new", label: "Newest" },
  { key: "graduation", label: "Graduation %" },
] as const;

export function ExploreBoard({
  initialMarkets,
  initialFilter,
  initialSort,
  compact = false,
}: ExploreBoardProps): JSX.Element {
  const [query, setQuery] = useState<string>("");
  const [filter, setFilter] = useState<FilterKey>(() => parseFilter(initialFilter));
  const [sort, setSort] = useState<SortKey>(() => parseSort(initialSort));
  const [view, setView] = useState<ViewMode>(compact ? "grid" : "table");

  const filteredMarkets = useMemo(() => {
    const q = query.trim().toLowerCase();

    const matched = initialMarkets.filter((m) => {
      if (filter === "stocks_dividend" && m.holderBps <= 0) return false;
      if (filter === "graduated" && !m.graduated) return false;
      if (q.length > 0) {
        const hay = `${m.symbol} ${m.name} ${m.token} ${m.quoteSymbol} ${m.rewardSymbol}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...matched].sort((a, b) => {
      if (sort === "new" || filter === "new") {
        if (b.launchedAt !== a.launchedAt) return b.launchedAt - a.launchedAt;
      }
      if (sort === "graduation") {
        if (b.graduationProgressBps !== a.graduationProgressBps) {
          return b.graduationProgressBps - a.graduationProgressBps;
        }
      }
      if (sort === "volume") {
        const volA = safeBigInt(a.volumeQuote);
        const volB = safeBigInt(b.volumeQuote);
        if (volB !== volA) return volB > volA ? 1 : -1;
        if (b.swapCount !== a.swapCount) return b.swapCount - a.swapCount;
      }
      return b.launchedAt - a.launchedAt;
    });

    return compact ? sorted.slice(0, 6) : sorted;
  }, [initialMarkets, query, filter, sort, compact]);

  return (
    <div style={{ display: "grid", gap: "18px" }}>
      {/* Institutional Control Bar */}
      <div
        className="glass-card"
        style={{
          padding: "12px 14px",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
        }}
      >
        {/* Search Input */}
        <div style={{ position: "relative", flex: "1 1 240px", maxWidth: "360px", minWidth: "200px" }}>
          <svg
            width="15"
            height="15"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
            style={{
              position: "absolute",
              left: "12px",
              top: "50%",
              transform: "translateY(-50%)",
              color: "var(--text-dim)",
              pointerEvents: "none",
            }}
          >
            <circle cx="9" cy="9" r="6" stroke="currentColor" strokeWidth="1.6" />
            <path d="M13.5 13.5L17.5 17.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search symbol, name, token, wNVDAx…"
            className="input-luxury"
            style={{ padding: "9px 12px 9px 36px", fontSize: "13px" }}
            aria-label="Filter markets"
          />
        </div>

        {/* Category Filter Pills */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px" }}>
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setFilter(opt.key)}
                style={{
                  padding: "7px 12px",
                  borderRadius: "999px",
                  fontSize: "12px",
                  fontWeight: 700,
                  background: active ? "var(--volt)" : "rgba(255, 255, 255, 0.04)",
                  color: active ? "#050607" : "var(--text-secondary)",
                  border: active ? "1px solid rgba(232, 255, 120, 0.7)" : "1px solid var(--border)",
                  transition: "all 140ms var(--ease-out)",
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Sort + View Switcher */}
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              padding: "3px",
              borderRadius: "10px",
              background: "rgba(5, 6, 7, 0.65)",
              border: "1px solid var(--border)",
              gap: "2px",
            }}
          >
            {SORT_OPTIONS.map((opt) => {
              const active = sort === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setSort(opt.key)}
                  className="mono"
                  style={{
                    padding: "5px 10px",
                    borderRadius: "7px",
                    fontSize: "11px",
                    fontWeight: active ? 700 : 500,
                    background: active ? "rgba(198, 246, 0, 0.14)" : "transparent",
                    color: active ? "var(--volt)" : "var(--text-dim)",
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              padding: "3px",
              borderRadius: "10px",
              background: "rgba(5, 6, 7, 0.65)",
              border: "1px solid var(--border)",
              gap: "2px",
            }}
            role="group"
            aria-label="View layout"
          >
            <button
              type="button"
              onClick={() => setView("grid")}
              aria-pressed={view === "grid"}
              title="Grid view"
              style={{
                padding: "6px 9px",
                borderRadius: "7px",
                background: view === "grid" ? "rgba(255, 255, 255, 0.1)" : "transparent",
                color: view === "grid" ? "var(--volt)" : "var(--text-dim)",
              }}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <rect x="2" y="2" width="5" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
                <rect x="9" y="2" width="5" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
                <rect x="2" y="9" width="5" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
                <rect x="9" y="9" width="5" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => setView("table")}
              aria-pressed={view === "table"}
              title="Table view"
              style={{
                padding: "6px 9px",
                borderRadius: "7px",
                background: view === "table" ? "rgba(255, 255, 255, 0.1)" : "transparent",
                color: view === "table" ? "var(--volt)" : "var(--text-dim)",
              }}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M2.5 4H13.5M2.5 8H13.5M2.5 12H13.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      {initialMarkets.length === 0 ? (
        <PreGenesisBlueprintShowcase />
      ) : filteredMarkets.length === 0 ? (
        <div
          className="glass-card"
          style={{
            padding: "40px 24px",
            textAlign: "center",
            display: "grid",
            justifyItems: "center",
            gap: "12px",
          }}
        >
          <div style={{ fontSize: "16px", fontWeight: 700, color: "var(--text)" }}>
            No live markets match your current filter
          </div>
          <div style={{ fontSize: "13px", color: "var(--text-dim)" }}>
            Adjust your search query or category filter to view indexed Elysium V4 pools.
          </div>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setFilter("all");
            }}
            className="btn-subtle"
          >
            Reset Filters
          </button>
        </div>
      ) : view === "grid" ? (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(310px, 1fr))",
            gap: "16px",
          }}
        >
          {filteredMarkets.map((market) => (
            <MarketCard key={market.poolId} market={market} />
          ))}
        </div>
      ) : (
        <div className="glass-card" style={{ overflowX: "auto" }}>
          <table className="table-luxury">
            <thead>
              <tr>
                <th>Token</th>
                <th>Market Cap</th>
                <th>Tax</th>
                <th>Vault Allocation</th>
                <th>Graduation</th>
                <th style={{ textAlign: "right" }}>Swaps</th>
                <th style={{ textAlign: "right" }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredMarkets.map((m) => {
                const progressPct = Math.min(100, Math.max(0, m.graduationProgressBps / 100));
                const creatorPct = Math.round(m.creatorBps / 100);
                const burnPct = Math.round(m.buybackBurnBps / 100);
                const holderPct = Math.round(m.holderBps / 100);
                return (
                  <tr key={m.poolId}>
                    <td>
                      <Link
                        href={`/t/${m.token}`}
                        style={{ display: "flex", alignItems: "center", gap: "10px", textDecoration: "none" }}
                      >
                        <span
                          className="mono"
                          style={{
                            width: "30px",
                            height: "30px",
                            borderRadius: "999px",
                            border: "1px solid rgba(198, 246, 0, 0.35)",
                            background: "rgba(198, 246, 0, 0.08)",
                            color: "var(--volt-glow)",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "11px",
                            fontWeight: 700,
                            flexShrink: 0,
                          }}
                        >
                          {m.symbol.slice(0, 2).toUpperCase()}
                        </span>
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
                    <td className="mono num" style={{ fontWeight: 600 }}>
                      {formatMcapCompact(m.marketCapQuote)}{" "}
                      <span style={{ color: "var(--text-dim)", fontWeight: 400 }}>{m.quoteSymbol}</span>
                    </td>
                    <td className="mono num">
                      {(m.creatorFeePips / 10_000).toFixed(1)}%
                      {m.feeLocked && (
                        <span style={{ marginLeft: "6px", color: "var(--up)", fontSize: "11px" }} title="Fee permanently locked">
                          LOCKED
                        </span>
                      )}
                    </td>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <span className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                          C {creatorPct}% · B {burnPct}% · H {holderPct}%
                        </span>
                        {m.holderBps > 0 && (
                          <span className="pill-stock" style={{ padding: "2px 8px", fontSize: "10px" }}>
                            PAYS {m.rewardSymbol}
                          </span>
                        )}
                      </div>
                    </td>
                    <td style={{ minWidth: "150px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <div className="progress-track" style={{ width: "86px" }}>
                          <div
                            className={m.graduated ? "progress-fill-up" : "progress-fill"}
                            style={{ width: `${m.graduated ? 100 : Math.max(3, progressPct)}%` }}
                          />
                        </div>
                        <span
                          className="mono"
                          style={{ fontSize: "11px", fontWeight: 600, color: m.graduated ? "var(--up)" : "var(--text-secondary)" }}
                        >
                          {m.graduated ? "Graduated" : `${progressPct.toFixed(0)}%`}
                        </span>
                      </div>
                    </td>
                    <td className="mono num" style={{ textAlign: "right", fontWeight: 600 }}>
                      {m.swapCount.toLocaleString("en-US")}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <Link href={`/t/${m.token}`} className="btn-subtle" style={{ padding: "6px 12px" }}>
                        Trade →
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
  );
}

function PreGenesisBlueprintShowcase(): JSX.Element {
  return (
    <div style={{ display: "grid", gap: "18px" }}>
      {/* Genesis Ready Banner Header */}
      <div
        className="glass-card"
        style={{
          padding: "16px 20px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
          borderColor: "rgba(198, 246, 0, 0.22)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <span className="live-dot" />
          <span className="eyebrow" style={{ fontSize: "11px" }}>
            GENESIS READY · DEPLOY FIRST ELYSIUM V4 POOLS
          </span>
          <span className="pill mono" style={{ fontSize: "10px" }}>
            0 LIVE POOLS INDEXED YET
          </span>
        </div>
        <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
          Verified blueprint templates below — zero simulated volume, 100% on-chain deploy ready
        </span>
      </div>

      {/* Featured Official $SENT Genesis Blueprint */}
      <div
        className="glass-card-volt"
        style={{
          padding: "24px",
          display: "grid",
          gap: "18px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "16px", flexWrap: "wrap" }}>
          <div style={{ display: "grid", gap: "8px", maxWidth: "680px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <span className="pill-volt mono">BLUEPRINT TEMPLATE</span>
              <span className="pill-up mono">PROTOCOL FLYWHEEL ANCHOR</span>
            </div>
            <h3 style={{ fontSize: "clamp(1.25rem, 2.2vw, 1.65rem)", fontWeight: 800, letterSpacing: "-0.025em", color: "var(--text)" }}>
              Official <span style={{ color: "var(--volt)" }}>$SENT</span> Genesis Blueprint
            </h3>
            <p style={{ fontSize: "14px", color: "var(--text-secondary)", lineHeight: 1.6 }}>
              The protocol&apos;s deflationary anchor pool on Kinetiq Elysium (99901). Pairs permanently locked Uniswap V4
              single-sided liquidity with a 100% Buyback &amp; Burn vault — amplified by 50% of the 0.40% protocol hook
              fee from every SENT pool on-chain.
            </p>
          </div>

          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
            <Link href="/flywheel" className="btn-ghost" style={{ padding: "10px 16px", fontSize: "13px" }}>
              Inspect Flywheel
            </Link>
            <Link href="/create" className="btn-volt" style={{ padding: "10px 18px", fontSize: "13px" }}>
              Launch Studio →
            </Link>
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: "10px",
          }}
        >
          <BlueprintStat label="VAULT ALLOCATION" value="100% Buyback & Burn" accent />
          <BlueprintStat label="GLOBAL FLYWHEEL FEED" value="0.40% Hook → 50% Burn" />
          <BlueprintStat label="LIQUIDITY STRUCTURE" value="Permanent V4 LP Lock" />
          <BlueprintStat label="BURN DESTINATION" value="0x000…dEaD (Immutable)" />
        </div>
      </div>

      {/* 3 Clickable Stock-Vault Blueprint Cards */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))",
          gap: "16px",
        }}
      >
        {BLUEPRINTS.map((bp) => (
          <Link
            key={bp.id}
            href={bp.href}
            className="glass-card-interactive"
            style={{
              padding: "20px",
              display: "grid",
              gap: "14px",
              alignContent: "space-between",
              textDecoration: "none",
              color: "var(--text)",
            }}
          >
            <div style={{ display: "grid", gap: "12px" }}>
              {/* Template label + reward badge */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <span className="pill mono" style={{ fontSize: "10px", letterSpacing: "0.06em" }}>
                  BLUEPRINT TEMPLATE
                </span>
                <span className={bp.badgeStyle === "stock" ? "pill-stock" : "pill-volt"} style={{ fontSize: "10px" }}>
                  {bp.badge}
                </span>
              </div>

              {/* Title + Pair / Tax specs */}
              <div style={{ display: "grid", gap: "4px" }}>
                <div style={{ fontSize: "17px", fontWeight: 800, letterSpacing: "-0.02em", color: "var(--text)" }}>
                  {bp.title}
                </div>
                <div className="mono" style={{ fontSize: "12px", color: "var(--volt-glow)" }}>
                  {bp.pair} · {bp.taxLabel}
                </div>
              </div>

              <p style={{ fontSize: "13px", color: "var(--text-dim)", lineHeight: 1.55 }}>
                {bp.description}
              </p>
            </div>

            <div style={{ display: "grid", gap: "10px", paddingTop: "10px", borderTop: "1px solid rgba(255, 255, 255, 0.06)" }}>
              {/* 3-segment Vault Allocation Bar */}
              <div style={{ display: "flex", height: "5px", borderRadius: "999px", overflow: "hidden", gap: "2px" }}>
                {bp.creatorPct > 0 && <div style={{ width: `${bp.creatorPct}%`, background: "#64748b" }} />}
                {bp.burnPct > 0 && <div style={{ width: `${bp.burnPct}%`, background: "#f59e0b" }} />}
                {bp.holderPct > 0 && <div style={{ width: `${bp.holderPct}%`, background: "var(--volt)" }} />}
              </div>

              <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)", display: "flex", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                <span>
                  {bp.rewardLabel ? `${bp.rewardLabel} / ` : ""}
                  {bp.burnPct}% Burn / {bp.creatorPct}% Creator
                </span>
                {bp.extraTag && <span style={{ color: "var(--up)" }}>{bp.extraTag}</span>}
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12px", fontWeight: 700, color: "var(--volt)" }}>
                <span>0 HYPE Launch Fee</span>
                <span>Use Blueprint →</span>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

function BlueprintStat({
  label,
  value,
  accent = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly accent?: boolean;
}): JSX.Element {
  return (
    <div
      style={{
        background: "rgba(5, 6, 7, 0.56)",
        border: "1px solid rgba(255, 255, 255, 0.07)",
        borderRadius: "11px",
        padding: "11px 13px",
        display: "grid",
        gap: "3px",
      }}
    >
      <span className="mono" style={{ fontSize: "10px", color: "var(--text-dim)", letterSpacing: "0.06em" }}>
        {label}
      </span>
      <span className="mono" style={{ fontSize: "13px", fontWeight: 700, color: accent ? "var(--volt)" : "var(--text)" }}>
        {value}
      </span>
    </div>
  );
}
