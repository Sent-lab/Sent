import Link from "next/link";
import type { MarketView } from "../lib/api.ts";
import type { JSX } from "react";

export interface MarketCardProps {
  readonly market: MarketView;
}

function formatMarketCap(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  if (value >= 10) return value.toFixed(1);
  return value.toFixed(2);
}

function tickerInitials(symbol: string): string {
  const clean = symbol.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (clean.length >= 2) return clean.slice(0, 2);
  return (clean || "SN").padEnd(2, "X");
}

export function MarketCard({ market }: MarketCardProps): JSX.Element {
  const progressPct = Math.min(100, Math.max(0, market.graduationProgressBps / 100));
  const taxPct = market.creatorFeePips / 10_000;

  const creatorPct = Math.max(0, Math.round(market.creatorBps / 100));
  const burnPct = Math.max(0, Math.round(market.buybackBurnBps / 100));
  const holderPct = Math.max(0, Math.round(market.holderBps / 100));
  const totalVaultBps = market.creatorBps + market.buybackBurnBps + market.holderBps;

  const initials = tickerInitials(market.symbol);

  return (
    <Link
      href={`/t/${market.token}`}
      className="glass-card-interactive"
      style={{
        display: "grid",
        gap: "14px",
        padding: "18px",
        color: "var(--text)",
        textDecoration: "none",
      }}
    >
      {/* Top Row: Monogram + Identity + Status Pill */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
          <div
            aria-hidden="true"
            style={{
              width: "42px",
              height: "42px",
              borderRadius: "999px",
              padding: "1.5px",
              background: market.holderBps > 0
                ? "linear-gradient(135deg, rgba(198, 246, 0, 0.9) 0%, rgba(52, 211, 153, 0.5) 55%, rgba(255, 255, 255, 0.14) 100%)"
                : "linear-gradient(135deg, rgba(198, 246, 0, 0.55) 0%, rgba(255, 255, 255, 0.12) 100%)",
              flexShrink: 0,
              boxShadow: market.holderBps > 0 ? "0 0 18px rgba(198, 246, 0, 0.16)" : "none",
            }}
          >
            <div
              className="mono"
              style={{
                width: "100%",
                height: "100%",
                borderRadius: "999px",
                background: "radial-gradient(circle at 30% 25%, #192128 0%, #07090b 100%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 800,
                fontSize: "13px",
                letterSpacing: "0.04em",
                color: "var(--volt-glow)",
              }}
            >
              {initials}
            </div>
          </div>

          <div style={{ minWidth: 0, display: "grid", gap: "2px" }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: "6px" }}>
              <span
                style={{
                  fontWeight: 800,
                  fontSize: "16px",
                  letterSpacing: "-0.02em",
                  color: "var(--text)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                ${market.symbol}
              </span>
              <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                /{market.quoteSymbol}
              </span>
            </div>
            <div
              style={{
                fontSize: "12px",
                color: "var(--text-dim)",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {market.name}
            </div>
          </div>
        </div>

        <span className={market.graduated ? "pill-up" : "pill-volt"} style={{ flexShrink: 0 }}>
          {market.graduated ? (
            <>
              <span className="live-dot-up" style={{ width: "6px", height: "6px" }} />
              GRADUATED
            </>
          ) : (
            <span className="mono">{progressPct.toFixed(1)}%</span>
          )}
        </span>
      </div>

      {/* Middle Metrics Grid (3 Columns) */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
          gap: "8px",
          background: "rgba(5, 6, 7, 0.54)",
          border: "1px solid rgba(255, 255, 255, 0.06)",
          borderRadius: "12px",
          padding: "10px 12px",
        }}
      >
        <div style={{ display: "grid", gap: "3px" }}>
          <span className="mono" style={{ fontSize: "10px", color: "var(--text-dim)", letterSpacing: "0.06em" }}>
            MCAP
          </span>
          <span className="mono num" style={{ fontSize: "13px", fontWeight: 700, color: "var(--text)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {formatMarketCap(market.marketCapQuote)}{" "}
            <span style={{ fontSize: "11px", color: "var(--text-dim)", fontWeight: 500 }}>{market.quoteSymbol}</span>
          </span>
        </div>

        <div style={{ display: "grid", gap: "3px", borderLeft: "1px solid rgba(255, 255, 255, 0.06)", paddingLeft: "10px" }}>
          <span className="mono" style={{ fontSize: "10px", color: "var(--text-dim)", letterSpacing: "0.06em" }}>
            TAX
          </span>
          <span
            className="mono num"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              fontSize: "13px",
              fontWeight: 700,
              color: "var(--text)",
            }}
          >
            {taxPct.toFixed(1)}%
            {market.feeLocked && (
              <svg
                width="11"
                height="11"
                viewBox="0 0 16 16"
                fill="none"
                aria-label="Fee permanently locked"
                style={{ color: "var(--up)", flexShrink: 0 }}
              >
                <title>Fee permanently locked</title>
                <rect x="3" y="7" width="10" height="7" rx="2" stroke="currentColor" strokeWidth="1.5" />
                <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            )}
          </span>
        </div>

        <div style={{ display: "grid", gap: "3px", borderLeft: "1px solid rgba(255, 255, 255, 0.06)", paddingLeft: "10px" }}>
          <span className="mono" style={{ fontSize: "10px", color: "var(--text-dim)", letterSpacing: "0.06em" }}>
            SWAPS
          </span>
          <span className="mono num" style={{ fontSize: "13px", fontWeight: 700, color: "var(--text)" }}>
            {market.swapCount.toLocaleString("en-US")}
          </span>
        </div>
      </div>

      {/* Graduation Meter */}
      <div style={{ display: "grid", gap: "6px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "11px" }}>
          <span style={{ color: "var(--text-dim)", fontWeight: 500 }}>Permanent V4 LP · Milestone Progress</span>
          <span className="mono" style={{ color: market.graduated ? "var(--up)" : "var(--text-secondary)", fontWeight: 600 }}>
            {market.graduated ? "100%" : `${progressPct.toFixed(0)}%`}
          </span>
        </div>
        <div className="progress-track">
          <div
            className={market.graduated ? "progress-fill-up" : "progress-fill"}
            style={{ width: `${market.graduated ? 100 : Math.max(2, progressPct)}%` }}
          />
        </div>
      </div>

      {/* Bottom Vault Allocation Strip */}
      <div
        style={{
          display: "grid",
          gap: "8px",
          paddingTop: "10px",
          borderTop: "1px solid rgba(255, 255, 255, 0.06)",
        }}
      >
        {/* 3-segment proportional micro bar */}
        <div
          style={{
            display: "flex",
            height: "5px",
            borderRadius: "999px",
            overflow: "hidden",
            background: "rgba(255, 255, 255, 0.07)",
            gap: totalVaultBps > 0 ? "2px" : "0px",
          }}
        >
          {creatorPct > 0 && (
            <div style={{ width: `${creatorPct}%`, background: "#64748b" }} title={`Creator ${creatorPct}%`} />
          )}
          {burnPct > 0 && (
            <div style={{ width: `${burnPct}%`, background: "#f59e0b" }} title={`Buyback & Burn ${burnPct}%`} />
          )}
          {holderPct > 0 && (
            <div style={{ width: `${holderPct}%`, background: "var(--volt)" }} title={`Stock Dividends ${holderPct}%`} />
          )}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
            {totalVaultBps > 0 ? (
              <>
                C {creatorPct}% · B {burnPct}% · H {holderPct}%
              </>
            ) : (
              "0% Vault Tax · Pure V4 Pool"
            )}
          </span>

          {market.holderBps > 0 ? (
            <span className="pill-stock" style={{ padding: "3px 9px", fontSize: "10px" }}>
              PAYS {market.rewardSymbol}
            </span>
          ) : market.buybackBurnBps > 0 ? (
            <span className="pill" style={{ padding: "3px 9px", fontSize: "10px", color: "var(--warn)", borderColor: "rgba(251, 191, 36, 0.28)", background: "rgba(251, 191, 36, 0.08)" }}>
              BURN {burnPct}%
            </span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}
