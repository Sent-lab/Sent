"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { formatUnits } from "viem";
import { findCuratedAsset } from "@sent/config";
import {
  formatUsdCompact,
  getMarkets,
  getPrices,
  resolveUsdPrice,
  type MarketView,
  type PriceSnapshot,
} from "../lib/api.ts";
import { parseTokenMetadata } from "../lib/metadata.ts";
import { useWatchlist } from "../lib/watchlist.ts";
import { MarketCard } from "./MarketCard.tsx";
import type { JSX } from "react";

export interface ExploreBoardProps {
  readonly initialMarkets: readonly MarketView[];
  readonly initialFilter?: string;
  readonly initialSort?: string;
  readonly compact?: boolean;
  readonly prices?: PriceSnapshot | undefined;
}

type FilterKey = "all" | "about_to_graduate" | "stocks_dividend" | "graduated" | "new" | "favorites";
type PairFilterKey = "all" | "HYPE" | "USDC" | "KNTQ" | "stocks";
type SortKey = "trending" | "new" | "progress";
type ViewMode = "grid" | "list";

function parseFilter(value: string | undefined): FilterKey {
  if (
    value === "about_to_graduate" ||
    value === "stocks_dividend" ||
    value === "graduated" ||
    value === "new" ||
    value === "favorites"
  ) {
    return value;
  }
  return "all";
}

function parseSort(value: string | undefined): SortKey {
  if (value === "new") return "new";
  if (value === "graduation" || value === "progress") return "progress";
  return "trending";
}

function safeBigInt(raw: string): bigint {
  try {
    return BigInt(raw || "0");
  } catch {
    return 0n;
  }
}

function normalizedVolumeUsd(market: MarketView, prices?: PriceSnapshot): number {
  const decimals =
    Number.isInteger(market.quoteDecimals) && market.quoteDecimals >= 0
      ? market.quoteDecimals
      : 18;
  const val = Number(formatUnits(safeBigInt(market.volumeQuote), decimals));
  if (!Number.isFinite(val)) return 0;
  const px = resolveUsdPrice(prices, market.quote, market.quoteSymbol) ?? 1;
  return val * px;
}

function formatTaxPct(pips: number): string {
  return `${Number((pips / 10_000).toFixed(2))}%`;
}

function formatMcapCompact(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  if (value >= 10) return value.toFixed(1);
  return value.toFixed(2);
}

function matchesPairFilter(market: MarketView, pairFilter: PairFilterKey): boolean {
  if (pairFilter === "all") return true;
  if (pairFilter === "stocks") {
    const asset = findCuratedAsset(market.quote);
    return asset ? asset.kind === "stock" : /^(w.+x|EQ.+)$/i.test(market.quoteSymbol);
  }
  return market.quoteSymbol.toUpperCase() === pairFilter;
}

interface StarterTemplate {
  readonly id: string;
  readonly title: string;
  readonly href: string;
  readonly pill: string;
  readonly pillVariant: "stock" | "volt" | "neutral";
  readonly subtitle: string;
  readonly specs: string;
}

const STARTER_TEMPLATES: readonly StarterTemplate[] = [
  {
    id: "stock_dividend",
    title: "Stock Dividend Token",
    href: "/create?preset=stock_dividend",
    pill: "Pays wNVDAx",
    pillVariant: "stock",
    subtitle: "Streams real tokenized NVIDIA equity directly to holders every hour on-chain.",
    specs: "5% Tax · 50% wNVDAx · 30% Burn · 20% Creator",
  },
  {
    id: "deflationary",
    title: "Buyback & Burn Meme",
    href: "/create?preset=deflationary",
    pill: "70% Burn",
    pillVariant: "volt",
    subtitle: "Nonstop supply contraction with 70% permanent buyback-and-burn and unlocked creator fees.",
    specs: "3% Tax · 70% Burn · 30% Creator",
  },
  {
    id: "fair_launch",
    title: "Zero-Tax Fair Launch",
    href: "/create?preset=fair_launch",
    pill: "0% Tax",
    pillVariant: "neutral",
    subtitle: "Pure frictionless Uniswap V4 pool with permanently locked liquidity from block 1.",
    specs: "0% Tax · Permanent V4 LP · 0 HYPE Fee",
  },
] as const;

const FILTER_OPTIONS: readonly { readonly key: FilterKey; readonly label: string }[] = [
  { key: "all", label: "All" },
  { key: "about_to_graduate", label: "About to Graduate" },
  { key: "stocks_dividend", label: "Dividend Payers" },
  { key: "graduated", label: "Graduated" },
  { key: "new", label: "New" },
  { key: "favorites", label: "Favorites ★" },
] as const;

const PAIR_OPTIONS: readonly { readonly key: PairFilterKey; readonly label: string }[] = [
  { key: "all", label: "All Pairs" },
  { key: "HYPE", label: "HYPE" },
  { key: "USDC", label: "USDC" },
  { key: "KNTQ", label: "KNTQ" },
  { key: "stocks", label: "Stocks" },
] as const;

const SORT_OPTIONS: readonly { readonly key: SortKey; readonly label: string }[] = [
  { key: "trending", label: "Trending" },
  { key: "new", label: "Newest" },
  { key: "progress", label: "Progress" },
] as const;

export function ExploreBoard({
  initialMarkets,
  initialFilter,
  initialSort,
  compact = false,
  prices,
}: ExploreBoardProps): JSX.Element {
  const watchlist = useWatchlist();
  const [markets, setMarkets] = useState<readonly MarketView[]>(initialMarkets);
  const [livePrices, setLivePrices] = useState<PriceSnapshot | undefined>(prices);
  const [query, setQuery] = useState<string>("");
  const [filter, setFilter] = useState<FilterKey>(() => parseFilter(initialFilter));
  const [pairFilter, setPairFilter] = useState<PairFilterKey>("all");
  const [sort, setSort] = useState<SortKey>(() => parseSort(initialSort));
  const [view, setView] = useState<ViewMode>("grid");

  useEffect(() => {
    setMarkets(initialMarkets);
  }, [initialMarkets]);

  useEffect(() => {
    setLivePrices(prices);
  }, [prices]);

  // Keep Home Discover & Explore Markets synced live every 15s (zero stale SSR cache drift)
  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void Promise.all([getMarkets({ sort: "volume", limit: 100 }), getPrices()])
        .then(([nextMarkets, nextPrices]) => {
          if (!alive) return;
          if (nextMarkets.length > 0) setMarkets(nextMarkets);
          setLivePrices(nextPrices);
        })
        .catch(() => undefined);
    };
    const timer = setInterval(refresh, 15_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const handleSelectFilter = (next: FilterKey) => {
    setFilter(next);
    if (next === "about_to_graduate") setSort("progress");
    else if (next === "new") setSort("new");
    else if (next === "all") setSort("trending");
  };

  const filteredMarkets = useMemo(() => {
    const q = query.trim().toLowerCase();

    const matched = markets.filter((m) => {
      if (filter === "about_to_graduate" && (m.graduated || m.graduationProgressBps <= 0)) return false;
      if (filter === "stocks_dividend" && m.holderBps <= 0) return false;
      if (filter === "graduated" && !m.graduated) return false;
      if (filter === "new" && m.graduated) return false;
      if (filter === "favorites" && !watchlist.has(m.token)) return false;
      if (!matchesPairFilter(m, pairFilter)) return false;
      if (q.length > 0) {
        const hay = `${m.symbol} ${m.name} ${m.token} ${m.quoteSymbol} ${m.rewardSymbol}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...matched].sort((a, b) => {
      if (sort === "new") {
        if (b.launchedAt !== a.launchedAt) return b.launchedAt - a.launchedAt;
      }
      if (sort === "progress") {
        if (b.graduationProgressBps !== a.graduationProgressBps) {
          return b.graduationProgressBps - a.graduationProgressBps;
        }
      }
      if (sort === "trending") {
        const volA = normalizedVolumeUsd(a, livePrices);
        const volB = normalizedVolumeUsd(b, livePrices);
        if (volB !== volA) return volB - volA;
        if (b.swapCount !== a.swapCount) return b.swapCount - a.swapCount;
      }
      return b.launchedAt - a.launchedAt;
    });

    return compact ? sorted.slice(0, 8) : sorted;
  }, [markets, livePrices, query, filter, pairFilter, sort, compact, watchlist]);

  return (
    <div style={{ display: "grid", gap: "22px" }}>
      {/* Clean Breathable Control Bar */}
      <div className="glass-card" style={{ padding: "12px 14px", display: "grid", gap: "10px" }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          {/* Search */}
          <div style={{ position: "relative", flex: "1 1 220px", maxWidth: "340px", minWidth: "190px" }}>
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
              placeholder="Search tokens, wNVDAx, address…"
              className="input-luxury"
              style={{ padding: "9px 12px 9px 36px", fontSize: "13px" }}
              aria-label="Search markets"
            />
          </div>

          {/* Filter Pills */}
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px" }}>
            {FILTER_OPTIONS.map((opt) => {
              const active = filter === opt.key;
              const showBadge = opt.key === "favorites" && watchlist.count > 0;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleSelectFilter(opt.key)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "7px 13px",
                    borderRadius: "999px",
                    fontSize: "12px",
                    fontWeight: 700,
                    background: active ? "var(--volt)" : "rgba(255, 255, 255, 0.04)",
                    color: active ? "#050607" : "var(--text-secondary)",
                    border: active ? "1px solid rgba(232, 255, 120, 0.75)" : "1px solid var(--border)",
                    transition: "all 160ms var(--ease-out)",
                  }}
                >
                  <span>{opt.label}</span>
                  {showBadge && (
                    <span
                      className="mono"
                      style={{
                        fontSize: "10px",
                        fontWeight: 800,
                        padding: "1px 6px",
                        borderRadius: "999px",
                        background: active ? "rgba(5, 6, 7, 0.18)" : "rgba(198, 246, 0, 0.16)",
                        color: active ? "#050607" : "var(--volt)",
                        lineHeight: 1.35,
                      }}
                    >
                      {watchlist.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Sort + Grid/List Toggle */}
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
                      transition: "all 150ms var(--ease-out)",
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
                onClick={() => setView("list")}
                aria-pressed={view === "list"}
                title="List view"
                style={{
                  padding: "6px 9px",
                  borderRadius: "7px",
                  background: view === "list" ? "rgba(255, 255, 255, 0.1)" : "transparent",
                  color: view === "list" ? "var(--volt)" : "var(--text-dim)",
                }}
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M2.5 4H13.5M2.5 8H13.5M2.5 12H13.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          </div>
        </div>

        {/* Quote Pair Filter Strip — consistent across Home Discover & Markets */}
        <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              flexWrap: "wrap",
              paddingTop: "10px",
              borderTop: "1px solid rgba(255, 255, 255, 0.06)",
            }}
            role="group"
            aria-label="Filter by quote pair"
          >
            <span
              className="mono"
              style={{
                fontSize: "10.5px",
                fontWeight: 700,
                letterSpacing: "0.08em",
                color: "var(--text-dim)",
                marginRight: "2px",
              }}
            >
              QUOTE PAIR
            </span>
            {PAIR_OPTIONS.map((opt) => {
              const active = pairFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setPairFilter(opt.key)}
                  className="mono"
                  style={{
                    padding: "4px 11px",
                    borderRadius: "999px",
                    fontSize: "11px",
                    fontWeight: active ? 700 : 500,
                    background: active ? "rgba(198, 246, 0, 0.14)" : "rgba(255, 255, 255, 0.03)",
                    color: active ? "var(--volt)" : "var(--text-dim)",
                    border: active ? "1px solid rgba(198, 246, 0, 0.4)" : "1px solid var(--border)",
                    transition: "all 150ms var(--ease-out)",
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
      </div>

      {/* Content */}
      {markets.length === 0 ? (
        <GenesisEmptyState />
      ) : filteredMarkets.length === 0 ? (
        <div
          className="glass-card anim-up"
          style={{
            padding: "48px 24px",
            textAlign: "center",
            display: "grid",
            justifyItems: "center",
            gap: "12px",
          }}
        >
          <div style={{ fontSize: "17px", fontWeight: 700, color: "var(--text)" }}>
            {filter === "favorites" && watchlist.count === 0
              ? "Your watchlist is empty"
              : "No markets match your filter"}
          </div>
          <div style={{ fontSize: "13px", color: "var(--text-dim)" }}>
            {filter === "favorites" && watchlist.count === 0
              ? "Click the ★ star on any Elysium market to pin it to your Favorites and Portfolio."
              : "Try another search term, quote pair, or switch back to all live Elysium pools."}
          </div>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setFilter("all");
              setPairFilter("all");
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
            gap: "18px",
          }}
        >
          {filteredMarkets.map((market) => (
            <MarketCard key={market.poolId} market={market} prices={livePrices} />
          ))}
        </div>
      ) : (
        <div className="glass-card" style={{ overflowX: "auto" }}>
          <table className="table-luxury">
            <thead>
              <tr>
                <th>Token</th>
                <th>MCap</th>
                <th>Tax</th>
                <th>Rewards</th>
                <th>Progress</th>
                <th style={{ textAlign: "right" }}>Swaps</th>
                <th style={{ textAlign: "right" }}>Trade</th>
              </tr>
            </thead>
            <tbody>
              {filteredMarkets.map((m) => {
                const progressPct = Math.min(100, Math.max(0, m.graduationProgressBps / 100));
                const meta = parseTokenMetadata(m.metadataUri);
                const isFavorite = watchlist.has(m.token);
                const quoteUsd = resolveUsdPrice(livePrices, m.quote, m.quoteSymbol);
                const mcapUsd =
                  quoteUsd !== null && Number.isFinite(m.marketCapQuote) && m.marketCapQuote > 0
                    ? formatUsdCompact(m.marketCapQuote * quoteUsd)
                    : null;

                return (
                  <tr key={m.poolId}>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <button
                          type="button"
                          onClick={() => watchlist.toggle(m.token)}
                          aria-label={isFavorite ? `Remove ${m.symbol} from watchlist` : `Add ${m.symbol} to watchlist`}
                          aria-pressed={isFavorite}
                          title={isFavorite ? "Remove from Favorites" : "Save to Favorites"}
                          style={{
                            width: "26px",
                            height: "26px",
                            borderRadius: "7px",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "13px",
                            lineHeight: 1,
                            background: isFavorite ? "rgba(198, 246, 0, 0.14)" : "rgba(255, 255, 255, 0.03)",
                            border: isFavorite ? "1px solid rgba(198, 246, 0, 0.45)" : "1px solid var(--border)",
                            color: isFavorite ? "var(--volt)" : "var(--text-dim)",
                            flexShrink: 0,
                          }}
                        >
                          {isFavorite ? "★" : "☆"}
                        </button>

                        <Link
                          href={`/t/${m.token}`}
                          style={{ display: "flex", alignItems: "center", gap: "11px", textDecoration: "none" }}
                        >
                          {meta.image ? (
                            <img
                              src={meta.image}
                              alt={`${m.symbol} token`}
                              width={34}
                              height={34}
                              style={{
                                width: "34px",
                                height: "34px",
                                borderRadius: "10px",
                                objectFit: "cover",
                                border: "1px solid rgba(255, 255, 255, 0.14)",
                                flexShrink: 0,
                              }}
                            />
                          ) : (
                            <span
                              className="mono"
                              style={{
                                width: "34px",
                                height: "34px",
                                borderRadius: "10px",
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
                          )}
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
                      </div>
                    </td>
                    <td className="mono num">
                      {mcapUsd ? (
                        <div style={{ display: "grid", gap: "1px" }}>
                          <span style={{ fontWeight: 700, color: "var(--text)" }}>{mcapUsd}</span>
                          <span style={{ fontSize: "11px", color: "var(--text-dim)", fontWeight: 400 }}>
                            {formatMcapCompact(m.marketCapQuote)} {m.quoteSymbol}
                          </span>
                        </div>
                      ) : (
                        <span style={{ fontWeight: 600 }}>
                          {formatMcapCompact(m.marketCapQuote)}{" "}
                          <span style={{ color: "var(--text-dim)", fontWeight: 400 }}>{m.quoteSymbol}</span>
                        </span>
                      )}
                    </td>
                    <td className="mono num">{formatTaxPct(m.creatorFeePips)}</td>
                    <td>
                      {m.holderBps > 0 ? (
                        <span className="pill-stock" style={{ padding: "3px 9px", fontSize: "10px" }}>
                          Pays {m.rewardSymbol}
                        </span>
                      ) : m.buybackBurnBps > 0 ? (
                        <span className="pill-volt mono" style={{ padding: "3px 9px", fontSize: "10px" }}>
                          Buyback &amp; Burn
                        </span>
                      ) : (
                        <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                          0% Tax
                        </span>
                      )}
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

function GenesisEmptyState(): JSX.Element {
  return (
    <div style={{ display: "grid", gap: "22px" }}>
      {/* Featured Official $SENT Genesis Card */}
      <div
        className="glass-card-volt card-beam anim-up"
        style={{
          padding: "28px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "24px",
        }}
      >
        <div style={{ display: "grid", gap: "10px", maxWidth: "620px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span className="pill-volt mono">
              <span className="live-dot" />
              OFFICIAL $SENT GENESIS
            </span>
            <span className="pill mono" style={{ fontSize: "10px" }}>
              50 / 30 / 20 FLYWHEEL
            </span>
          </div>

          <h3
            style={{
              fontSize: "clamp(1.35rem, 2.4vw, 1.85rem)",
              fontWeight: 800,
              letterSpacing: "-0.025em",
              lineHeight: 1.15,
              color: "var(--text)",
            }}
          >
            Be First to Launch on <span className="text-shimmer">Elysium</span>.
          </h3>

          <p style={{ fontSize: "14px", color: "var(--text-secondary)", lineHeight: 1.6 }}>
            Every launch on SENT seeds permanent Uniswap V4 liquidity from block 1 and feeds the 50/30/20{" "}
            <strong style={{ color: "var(--volt)" }}>$SENT</strong> burn flywheel automatically.
          </p>
        </div>

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          <Link href="/flywheel" className="btn-ghost" style={{ padding: "11px 18px", fontSize: "13px" }}>
            View $SENT Flywheel
          </Link>
          <Link href="/create" className="btn-volt" style={{ padding: "11px 22px", fontSize: "13px" }}>
            Launch Token — Free →
          </Link>
        </div>
      </div>

      {/* 3 Clean Clickable Starter Templates */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
          gap: "18px",
        }}
      >
        {STARTER_TEMPLATES.map((tpl, idx) => {
          const delayClass =
            idx === 0 ? "anim-delay-1" : idx === 1 ? "anim-delay-2" : "anim-delay-3";
          const pillClass =
            tpl.pillVariant === "stock"
              ? "pill-stock"
              : tpl.pillVariant === "volt"
                ? "pill-volt"
                : "pill";

          return (
            <Link
              key={tpl.id}
              href={tpl.href}
              className={`glass-card-interactive anim-up ${delayClass}`}
              style={{
                padding: "24px",
                display: "grid",
                gap: "16px",
                alignContent: "space-between",
                color: "var(--text)",
                textDecoration: "none",
              }}
            >
              <div style={{ display: "grid", gap: "12px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                  <span className="mono" style={{ fontSize: "10px", fontWeight: 700, letterSpacing: "0.08em", color: "var(--text-dim)" }}>
                    STARTER TEMPLATE
                  </span>
                  <span className={pillClass} style={{ fontSize: "10px", padding: "3px 9px" }}>
                    {tpl.pill}
                  </span>
                </div>

                <div style={{ fontSize: "18px", fontWeight: 800, letterSpacing: "-0.02em", color: "var(--text)" }}>
                  {tpl.title}
                </div>

                <p style={{ fontSize: "13px", color: "var(--text-secondary)", lineHeight: 1.6 }}>
                  {tpl.subtitle}
                </p>
              </div>

              <div
                style={{
                  display: "grid",
                  gap: "10px",
                  paddingTop: "14px",
                  borderTop: "1px solid rgba(255, 255, 255, 0.06)",
                }}
              >
                <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                  {tpl.specs}
                </span>
                <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--volt)" }}>
                  Use Template →
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
