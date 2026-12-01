"use client";

import Link from "next/link";
import { ELYSIUM_MAINNET_CHAIN_ID, SENT_DEPLOYMENTS } from "@sent/config";
import {
  formatUsdCompact,
  resolveUsdPrice,
  type MarketView,
  type PriceSnapshot,
} from "../lib/api.ts";
import { parseTokenMetadata } from "../lib/metadata.ts";
import { useWatchlist } from "../lib/watchlist.ts";
import type { JSX } from "react";

export interface MarketCardProps {
  readonly market: MarketView;
  readonly prices?: PriceSnapshot | undefined;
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

export function MarketCard({ market, prices }: MarketCardProps): JSX.Element {
  const watchlist = useWatchlist();
  const isFavorite = watchlist.has(market.token);
  const progressPct = Math.min(100, Math.max(0, market.graduationProgressBps / 100));
  const taxLabel = formatTaxPct(market.creatorFeePips);
  const meta = parseTokenMetadata(market.metadataUri);
  const initials = tickerInitials(market.symbol);
  const hasStockRewards = market.holderBps > 0;
  const officialSent = SENT_DEPLOYMENTS[ELYSIUM_MAINNET_CHAIN_ID]?.sentToken?.toLowerCase();
  const isOfficialSent = Boolean(officialSent && market.token.toLowerCase() === officialSent);

  const quoteUsd = resolveUsdPrice(prices, market.quote, market.quoteSymbol);
  const mcapUsd =
    quoteUsd !== null && Number.isFinite(market.marketCapQuote) && market.marketCapQuote > 0
      ? formatUsdCompact(market.marketCapQuote * quoteUsd)
      : null;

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
        ...(isOfficialSent
          ? {
              borderColor: "var(--volt-border)",
              boxShadow: "0 0 26px rgba(198, 246, 0, 0.09)",
            }
          : {}),
      }}
    >
      {/* Top: Token Photo or Monogram + Symbol / Name + Status Pill & Star */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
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
                display: "flex",
                alignItems: "center",
                gap: "6px",
                minWidth: 0,
              }}
            >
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
              {isOfficialSent && (
                <span
                  className="pill-volt mono"
                  style={{
                    padding: "2px 7px",
                    fontSize: "9.5px",
                    fontWeight: 800,
                    letterSpacing: "0.06em",
                    flexShrink: 0,
                  }}
                >
                  ✓ OFFICIAL
                </span>
              )}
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

        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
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

          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              watchlist.toggle(market.token);
            }}
            aria-label={isFavorite ? `Remove ${market.symbol} from watchlist` : `Add ${market.symbol} to watchlist`}
            aria-pressed={isFavorite}
            title={isFavorite ? "Remove from Favorites" : "Save to Favorites"}
            style={{
              width: "28px",
              height: "28px",
              borderRadius: "8px",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "14px",
              lineHeight: 1,
              background: isFavorite ? "rgba(198, 246, 0, 0.14)" : "rgba(255, 255, 255, 0.04)",
              border: isFavorite ? "1px solid rgba(198, 246, 0, 0.45)" : "1px solid var(--border)",
              color: isFavorite ? "var(--volt)" : "var(--text-dim)",
              transition: "all 150ms var(--ease-out)",
              flexShrink: 0,
            }}
          >
            {isFavorite ? "★" : "☆"}
          </button>
        </div>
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
        <div style={{ display: "grid", gap: "2px", minWidth: 0 }}>
          <span className="mono" style={{ fontSize: "10px", color: "var(--text-dim)", letterSpacing: "0.06em" }}>
            MCAP
          </span>
          {mcapUsd ? (
            <>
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
                {mcapUsd}
              </span>
              <span
                className="mono num"
                style={{
                  fontSize: "10.5px",
                  fontWeight: 500,
                  color: "var(--text-dim)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {formatMarketCap(market.marketCapQuote)} {market.quoteSymbol}
              </span>
            </>
          ) : (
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
          )}
        </div>

        <div style={{ display: "grid", gap: "3px", alignContent: "start", borderLeft: "1px solid rgba(255, 255, 255, 0.06)", paddingLeft: "10px" }}>
          <span className="mono" style={{ fontSize: "10px", color: "var(--text-dim)", letterSpacing: "0.06em" }}>
            TAX
          </span>
          <span className="mono num" style={{ fontSize: "13px", fontWeight: 700, color: "var(--text)" }}>
            {taxLabel}
          </span>
        </div>

        <div style={{ display: "grid", gap: "3px", alignContent: "start", borderLeft: "1px solid rgba(255, 255, 255, 0.06)", paddingLeft: "10px" }}>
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
