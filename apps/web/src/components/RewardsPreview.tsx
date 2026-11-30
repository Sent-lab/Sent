"use client";

import { useState } from "react";
import Link from "next/link";
import type { JSX } from "react";

export interface RewardsPreviewProps {
  readonly mode?: "hero" | "flywheel";
}

interface VolumeStop {
  readonly value: number;
  readonly label: string;
}

const HERO_VOLUME_STOPS: readonly VolumeStop[] = [
  { value: 100_000, label: "$100K" },
  { value: 500_000, label: "$500K" },
  { value: 2_500_000, label: "$2.5M" },
  { value: 10_000_000, label: "$10M" },
  { value: 25_000_000, label: "$25M" },
] as const;

const FLYWHEEL_VOLUME_STOPS: readonly VolumeStop[] = [
  { value: 100_000, label: "$100K" },
  { value: 1_000_000, label: "$1M" },
  { value: 5_000_000, label: "$5M" },
  { value: 10_000_000, label: "$10M" },
  { value: 25_000_000, label: "$25M" },
] as const;

const STOCK_CHOICES = ["wNVDAx", "wSPYx", "EQTSLA", "HYPE"] as const;
type StockChoice = (typeof STOCK_CHOICES)[number];

const SAMPLE_TAX_RATE = 0.05; // 5% pool vault tax
const HOLDER_SPLIT = 0.5; // 50% of vault tax -> holders in selected stock
const CREATOR_SPLIT = 0.2; // 20% of vault tax -> creator unlocked from block 1
const PROTOCOL_FEE_RATE = 0.004; // 0.40% flat V4 hook fee

function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return "$0";
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(2)}M`;
  if (amount >= 10_000) return `$${(amount / 1_000).toFixed(1)}K`;
  return `$${Math.round(amount).toLocaleString("en-US")}`;
}

export function RewardsPreview({ mode = "hero" }: RewardsPreviewProps): JSX.Element {
  const isFlywheel = mode === "flywheel";
  const stops = isFlywheel ? FLYWHEEL_VOLUME_STOPS : HERO_VOLUME_STOPS;

  const [volIndex, setVolIndex] = useState<number>(2);
  const [stock, setStock] = useState<StockChoice>("wNVDAx");

  const activeStop = stops[volIndex] ?? stops[2] ?? { value: 2_500_000, label: "$2.5M" };
  const dailyVolume = activeStop.value;

  const dailyProtocolFee = dailyVolume * PROTOCOL_FEE_RATE;
  const dailySentBurn = dailyProtocolFee * 0.5; // 0.20% of volume -> 0xdead
  const dailyMarketing = dailyProtocolFee * 0.3; // 0.12% of volume
  const dailyTreasury = dailyProtocolFee * 0.2; // 0.08% of volume
  const annualSentBurn = dailySentBurn * 365;

  const dailyVaultFees = dailyVolume * SAMPLE_TAX_RATE;
  const dailyHolderStream = dailyVaultFees * HOLDER_SPLIT;
  const dailyCreatorFees = dailyVaultFees * CREATOR_SPLIT;

  if (isFlywheel) {
    return (
      <div
        className="glass-card-volt card-beam"
        style={{
          padding: "28px",
          display: "grid",
          gap: "24px",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "inline-flex", alignItems: "center", gap: "9px" }}>
            <span className="live-dot" />
            <span className="eyebrow">LIVE $SENT BURN PREVIEW</span>
          </div>
          <span className="pill-volt mono">0.40% FLAT HOOK FEE</span>
        </div>

        {/* Protocol-wide Volume Slider */}
        <div
          style={{
            background: "rgba(5, 6, 7, 0.56)",
            border: "1px solid var(--border)",
            borderRadius: "16px",
            padding: "18px 20px",
            display: "grid",
            gap: "14px",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              gap: "12px",
              flexWrap: "wrap",
            }}
          >
            <label
              htmlFor="flywheel-volume-slider"
              style={{ fontSize: "13px", fontWeight: 600, color: "var(--text-secondary)" }}
            >
              Daily Protocol Volume
            </label>
            <div style={{ display: "inline-flex", alignItems: "baseline", gap: "6px" }}>
              <span className="kpi-value" style={{ fontSize: "28px", color: "var(--volt)", lineHeight: 1 }}>
                {activeStop.label}
              </span>
              <span className="mono" style={{ fontSize: "12px", color: "var(--text-dim)" }}>
                / day
              </span>
            </div>
          </div>

          <input
            id="flywheel-volume-slider"
            type="range"
            min={0}
            max={stops.length - 1}
            step={1}
            value={volIndex}
            onChange={(e) => setVolIndex(Number(e.target.value))}
            className="slider-volt"
            aria-label="Daily protocol trading volume"
          />

          <div
            className="mono"
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "11px",
              color: "var(--text-dim)",
            }}
          >
            {stops.map((s, idx) => (
              <button
                key={s.label}
                type="button"
                onClick={() => setVolIndex(idx)}
                style={{
                  color: idx === volIndex ? "var(--volt)" : "var(--text-dim)",
                  fontWeight: idx === volIndex ? 700 : 500,
                  padding: "2px 4px",
                  transition: "color 150ms var(--ease-out)",
                }}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* 4 Clean Flywheel Metrics */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(195px, 1fr))",
            gap: "14px",
          }}
        >
          <MetricTile
            label="Daily $SENT Burn (50%)"
            value={formatUsd(dailySentBurn)}
            sub="0.20% of volume → 0xdead"
            tone="volt"
          />
          <MetricTile
            label="Marketing Growth (30%)"
            value={formatUsd(dailyMarketing)}
            sub="0.12% ecosystem & listings"
            tone="up"
          />
          <MetricTile
            label="Treasury (20%)"
            value={formatUsd(dailyTreasury)}
            sub="0.08% protocol reserves"
          />
          <MetricTile
            label="Annualized Buyback Pressure"
            value={formatUsd(annualSentBurn)}
            sub="Auto-routed to 0xdead / yr"
            tone="volt"
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className="glass-card-volt card-beam float-slow"
      style={{
        padding: "24px",
        display: "grid",
        gap: "20px",
      }}
    >
      {/* Card Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "10px",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
          <span className="live-dot" />
          <span className="eyebrow">LIVE REWARDS PREVIEW</span>
        </div>
        <span className="pill-stock mono">wNVDAx / wSPYx / EQTSLA</span>
      </div>

      {/* Reward Stock Switcher */}
      <div style={{ display: "grid", gap: "9px" }}>
        <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)", letterSpacing: "0.06em" }}>
          HOLDER REWARD ASSET
        </span>
        <div
          role="group"
          aria-label="Select holder reward asset"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
            gap: "8px",
          }}
        >
          {STOCK_CHOICES.map((choice) => {
            const active = stock === choice;
            return (
              <button
                key={choice}
                type="button"
                onClick={() => setStock(choice)}
                className="mono"
                aria-pressed={active}
                style={{
                  padding: "9px 8px",
                  borderRadius: "10px",
                  fontSize: "12px",
                  fontWeight: 700,
                  background: active ? "var(--volt)" : "rgba(5, 6, 7, 0.56)",
                  color: active ? "#050607" : "var(--text-secondary)",
                  border: active ? "1px solid rgba(232, 255, 120, 0.85)" : "1px solid var(--border)",
                  boxShadow: active ? "0 0 18px rgba(198, 246, 0, 0.28)" : "none",
                  transition: "all 180ms var(--ease-out)",
                }}
              >
                {choice}
              </button>
            );
          })}
        </div>
      </div>

      {/* Daily Volume Slider */}
      <div
        style={{
          background: "rgba(5, 6, 7, 0.54)",
          border: "1px solid var(--border)",
          borderRadius: "14px",
          padding: "16px 18px",
          display: "grid",
          gap: "12px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "10px" }}>
          <label
            htmlFor="hero-volume-slider"
            style={{ fontSize: "12px", fontWeight: 600, color: "var(--text-secondary)" }}
          >
            Daily Pool Volume
          </label>
          <div style={{ display: "inline-flex", alignItems: "baseline", gap: "5px" }}>
            <span className="kpi-value" style={{ fontSize: "26px", color: "var(--volt)", lineHeight: 1 }}>
              {activeStop.label}
            </span>
            <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
              / day
            </span>
          </div>
        </div>

        <input
          id="hero-volume-slider"
          type="range"
          min={0}
          max={stops.length - 1}
          step={1}
          value={volIndex}
          onChange={(e) => setVolIndex(Number(e.target.value))}
          className="slider-volt"
          aria-label="Daily pool trading volume"
        />

        <div
          className="mono"
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: "11px",
            color: "var(--text-dim)",
          }}
        >
          {stops.map((s, idx) => (
            <button
              key={s.label}
              type="button"
              onClick={() => setVolIndex(idx)}
              style={{
                color: idx === volIndex ? "var(--volt)" : "var(--text-dim)",
                fontWeight: idx === volIndex ? 700 : 500,
                padding: "2px 3px",
                transition: "color 150ms var(--ease-out)",
              }}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3 Clean Metric Tiles */}
      <div style={{ display: "grid", gap: "10px" }}>
        <MetricTile
          label={`Streamed to Holders / Day (${stock})`}
          value={formatUsd(dailyHolderStream)}
          sub={`1h on-chain ${stock} stream · 50% of 5% vault`}
          tone="volt"
        />
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: "10px",
          }}
        >
          <MetricTile
            label="$SENT Burned / Day"
            value={formatUsd(dailySentBurn)}
            sub="0.20% vol → 0xdead"
            tone="up"
          />
          <MetricTile
            label="Creator Fees / Day"
            value={formatUsd(dailyCreatorFees)}
            sub="Unlocked from block 1"
          />
        </div>
      </div>

      {/* Primary CTA */}
      <Link
        href="/create?preset=stock_dividend"
        className="btn-volt"
        style={{ width: "100%", padding: "13px 20px", fontSize: "14px" }}
      >
        Launch with {stock} Rewards →
      </Link>
    </div>
  );
}

function MetricTile({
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
  const valueColor =
    tone === "volt" ? "var(--volt)" : tone === "up" ? "var(--up)" : "var(--text)";

  return (
    <div
      style={{
        background:
          tone === "volt"
            ? "linear-gradient(135deg, rgba(198, 246, 0, 0.09) 0%, rgba(5, 6, 7, 0.62) 100%)"
            : "rgba(5, 6, 7, 0.56)",
        border:
          tone === "volt"
            ? "1px solid rgba(198, 246, 0, 0.28)"
            : "1px solid rgba(255, 255, 255, 0.07)",
        borderRadius: "13px",
        padding: "14px 16px",
        display: "grid",
        gap: "4px",
      }}
    >
      <span style={{ fontSize: "11px", fontWeight: 600, color: "var(--text-dim)" }}>
        {label}
      </span>
      <span className="kpi-value" style={{ fontSize: "22px", color: valueColor, lineHeight: 1.15 }}>
        {value}
      </span>
      <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
        {sub}
      </span>
    </div>
  );
}
