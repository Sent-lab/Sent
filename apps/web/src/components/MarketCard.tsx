import Link from "next/link";
import type { MarketView } from "../lib/api.ts";
import { parseTokenMetadata } from "../lib/metadata.ts";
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

function formatTaxPct(pips: number): string {
  return `${Number((pips / 10_000).toFixed(2))}%`;
}

export function MarketCard({ market }: MarketCardProps): JSX.Element {
  const progressPct = Math.min(100, Math.max(0, market.graduationProgressBps / 100));
  const taxLabel = formatTaxPct(market.creatorFeePips);
  const meta = parseTokenMetadata(market.metadataUri);
  const initials = tickerInitials(market.symbol);
  const hasStockRewards = market.holderBps > 0;

  return (
    <Link
      href={`/t/${market.token}`}
      className="glass-card-interactive"
      style={{
        display: "grid",
        gap: "16px",
        padding: "20px",
        color: "var(--text)",
        textDecoration: "none",
      }}
    >
      {/* Top: Token Photo or Monogram + Symbol / Name + Status Pill */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
          {meta.image ? (
            <img
              src={meta.image}
              alt={`${market.symbol} token`}
              width={44}
              height={44}
              style={{
                width: "44px",
                height: "44px",
                borderRadius: "12px",
                objectFit: "cover",
                border: hasStockRewards
                  ? "1px solid rgba(198, 246, 0, 0.42)"
                  : "1px solid rgba(255, 255, 255, 0.14)",
                background: "var(--bg-raised)",
                flexShrink: 0,
              }}
            />
          ) : (
            <div
              aria-hidden="true"
              className="mono"
              style={{
                width: "44px",
                height: "44px",
                borderRadius: "12px",
                background: hasStockRewards
                  ? "linear-gradient(135deg, rgba(198, 246, 0, 0.2) 0%, rgba(16, 20, 24, 0.95) 100%)"
                  : "radial-gradient(circle at 30% 25%, #1a222a 0%, #090c0f 100%)",
                border: hasStockRewards
                  ? "1px solid rgba(198, 246, 0, 0.42)"
                  : "1px solid rgba(255, 255, 255, 0.12)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 800,
                fontSize: "14px",
                letterSpacing: "0.04em",
                color: "var(--volt-glow)",
                flexShrink: 0,
              }}
            >
              {initials}
            </div>
          )}

          <div style={{ minWidth: 0, display: "grid", gap: "2px" }}>
            <div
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
            <span className="mono">{progressPct.toFixed(0)}%</span>
          )}
        </span>
      </div>

      {/* Middle: Clean 3-Stat Row */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
          gap: "10px",
          background: "rgba(5, 6, 7, 0.52)",
          border: "1px solid rgba(255, 255, 255, 0.06)",
          borderRadius: "12px",
          padding: "11px 13px",
        }}
      >
        <div style={{ display: "grid", gap: "3px", minWidth: 0 }}>
          <span className="mono" style={{ fontSize: "10px", color: "var(--text-dim)", letterSpacing: "0.06em" }}>
            MCAP
          </span>
          <span
            className="mono num"
            style={{
              fontSize: "13px",
              fontWeight: 700,
              color: "var(--text)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {formatMarketCap(market.marketCapQuote)}{" "}
            <span style={{ fontSize: "11px", fontWeight: 500, color: "var(--text-dim)" }}>
              {market.quoteSymbol}
            </span>
          </span>
        </div>

        <div style={{ display: "grid", gap: "3px", borderLeft: "1px solid rgba(255, 255, 255, 0.06)", paddingLeft: "10px" }}>
          <span className="mono" style={{ fontSize: "10px", color: "var(--text-dim)", letterSpacing: "0.06em" }}>
            TAX
          </span>
          <span className="mono num" style={{ fontSize: "13px", fontWeight: 700, color: "var(--text)" }}>
            {taxLabel}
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

      {/* Graduation Progress Bar */}
      <div className="progress-track">
        <div
          className={market.graduated ? "progress-fill-up" : "progress-fill"}
          style={{ width: `${market.graduated ? 100 : Math.max(3, progressPct)}%` }}
        />
      </div>

      {/* Bottom: Quote Pill + Stock Dividend Pill */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
        <span className="pill mono" style={{ fontSize: "10px", padding: "3px 9px" }}>
          {market.quoteSymbol}
        </span>

        {hasStockRewards ? (
          <span className="pill-stock" style={{ padding: "3px 10px", fontSize: "10px" }}>
            Pays {market.rewardSymbol}
          </span>
        ) : market.buybackBurnBps > 0 ? (
          <span className="pill-volt mono" style={{ padding: "3px 9px", fontSize: "10px" }}>
            Buyback &amp; Burn
          </span>
        ) : (
          <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
            Permanent V4 LP
          </span>
        )}
      </div>
    </Link>
  );
}
