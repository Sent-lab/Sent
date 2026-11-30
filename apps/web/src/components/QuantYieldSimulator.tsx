"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { STOCK_REWARDS_99901 } from "@sent/config";
import type { JSX } from "react";

export interface QuantYieldSimulatorProps {
  readonly mode?: "hero" | "flywheel";
}

interface VolumeStep {
  readonly value: number;
  readonly label: string;
}

const VOLUME_STEPS: readonly VolumeStep[] = [
  { value: 100_000, label: "$100K" },
  { value: 500_000, label: "$500K" },
  { value: 1_000_000, label: "$1M" },
  { value: 5_000_000, label: "$5M" },
  { value: 10_000_000, label: "$10M" },
  { value: 25_000_000, label: "$25M" },
] as const;

const TAX_PRESETS = [1, 3, 5, 8] as const;

// Order tokenized equities first so flagship stock dividend rails are immediately visible.
const REWARD_OPTIONS = [...STOCK_REWARDS_99901].sort((a, b) => {
  const rank = (kind: string): number => (kind === "stock" ? 0 : kind === "hype" ? 1 : kind === "stable" ? 2 : 3);
  return rank(a.kind) - rank(b.kind);
});

const ASSUMED_MCAP_USD = 1_000_000;
const ASSUMED_HOLDER_POSITION_USD = 10_000; // 1.00% circulating share
const PROTOCOL_FEE_RATE = 0.004; // 0.40% flat V4 hook fee
const PROTOCOL_BURN_SHARE = 0.5; // 50% of 0.40% = 0.20% buys & burns $SENT
const PROTOCOL_MARKETING_SHARE = 0.3; // 30% of 0.40% = 0.12%
const PROTOCOL_TREASURY_SHARE = 0.2; // 20% of 0.40% = 0.08%

function formatUsdShort(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return "$0";
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(2)}M`;
  if (amount >= 10_000) return `$${(amount / 1_000).toFixed(1)}K`;
  return `$${Math.round(amount).toLocaleString("en-US")}`;
}

function formatApy(pct: number): string {
  if (!Number.isFinite(pct) || pct <= 0) return "0.0%";
  if (pct >= 1_000) return `${Math.round(pct).toLocaleString("en-US")}%`;
  return `${pct.toFixed(1)}%`;
}

export function QuantYieldSimulator({ mode = "hero" }: QuantYieldSimulatorProps): JSX.Element {
  const isFlywheel = mode === "flywheel";
  const [volIndex, setVolIndex] = useState<number>(isFlywheel ? 3 : 2);
  const [taxPct, setTaxPct] = useState<number>(5);
  const [holderSharePct, setHolderSharePct] = useState<number>(50);
  const [rewardSymbol, setRewardSymbol] = useState<string>("wNVDAx");

  const activeStep = VOLUME_STEPS[volIndex] ?? VOLUME_STEPS[2]!;
  const dailyVolume = activeStep.value;

  const selectedReward = useMemo(
    () => REWARD_OPTIONS.find((r) => r.symbol === rewardSymbol) ?? REWARD_OPTIONS[0],
    [rewardSymbol],
  );

  // Keep remainder transparently split 40% creator / 60% token buyback-burn (default 50% holder -> 30% burn / 20% creator).
  const remainingPct = Math.max(0, 100 - holderSharePct);
  const creatorSharePct = Math.round(remainingPct * 0.4);
  const tokenBurnSharePct = remainingPct - creatorSharePct;

  const dailyVaultFees = dailyVolume * (taxPct / 100);
  const dailyStockDividends = dailyVaultFees * (holderSharePct / 100);
  const dailyCreatorRevenue = dailyVaultFees * (creatorSharePct / 100);
  const annualCreatorRevenue = dailyCreatorRevenue * 365;

  // Honest APY at $1M circulating market cap for a $10,000 (1%) holder position.
  const holderShareFraction = ASSUMED_HOLDER_POSITION_USD / ASSUMED_MCAP_USD;
  const annualHolderDividendUsd = dailyStockDividends * 365 * holderShareFraction;
  const holderApyPct = (annualHolderDividendUsd / ASSUMED_HOLDER_POSITION_USD) * 100;

  // Protocol 0.40% V4 Hook Fee -> 50% Buyback & Burn $SENT (0.20% of volume).
  const dailyProtocolFee = dailyVolume * PROTOCOL_FEE_RATE;
  const dailySentBurnUsd = dailyProtocolFee * PROTOCOL_BURN_SHARE;
  const annualSentBurnUsd = dailySentBurnUsd * 365;
  const dailyMarketingUsd = dailyProtocolFee * PROTOCOL_MARKETING_SHARE;
  const dailyTreasuryUsd = dailyProtocolFee * PROTOCOL_TREASURY_SHARE;

  const activeRewardLabel = selectedReward?.symbol ?? "wNVDAx";

  return (
    <div style={{ display: "grid", gap: "18px" }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px", flexWrap: "wrap" }}>
        <div style={{ display: "grid", gap: "4px" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            <span className="live-dot" />
            <span className="eyebrow">
              {isFlywheel ? "QUANT BURN VELOCITY SIMULATOR" : "QUANT STOCK-YIELD SIMULATOR"}
            </span>
          </div>
          <div style={{ fontSize: "14px", color: "var(--text-secondary)", fontWeight: 500 }}>
            {isFlywheel
              ? "Model 50/30/20 protocol capture across Elysium V4 volume"
              : "Live on-chain dividend & burn model for your V4 vault"}
          </div>
        </div>
        <span className="pill-volt mono">{isFlywheel ? "0.40% HOOK FEE" : "1H STREAMING"}</span>
      </div>

      {/* Daily Trading Volume Slider */}
      <div
        style={{
          background: "rgba(5, 6, 7, 0.56)",
          border: "1px solid var(--border)",
          borderRadius: "14px",
          padding: "14px 16px",
          display: "grid",
          gap: "12px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "8px" }}>
          <label
            htmlFor={`quant-vol-${mode}`}
            style={{ fontSize: "12px", color: "var(--text-dim)", fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase" }}
          >
            {isFlywheel ? "Protocol Daily V4 Volume" : "Daily Trading Volume"}
          </label>
          <span className="kpi-value" style={{ fontSize: "20px", color: "var(--volt)" }}>
            {activeStep.label}
            <span style={{ fontSize: "12px", color: "var(--text-dim)", fontWeight: 500 }}> / day</span>
          </span>
        </div>

        <input
          id={`quant-vol-${mode}`}
          type="range"
          min={0}
          max={VOLUME_STEPS.length - 1}
          step={1}
          value={volIndex}
          onChange={(e) => setVolIndex(Number(e.target.value))}
          className="slider-volt"
          aria-label="Daily trading volume"
        />

        <div style={{ display: "grid", gridTemplateColumns: `repeat(${VOLUME_STEPS.length}, minmax(0, 1fr))`, gap: "4px" }}>
          {VOLUME_STEPS.map((step, idx) => {
            const active = idx === volIndex;
            return (
              <button
                key={step.label}
                type="button"
                onClick={() => setVolIndex(idx)}
                className="mono"
                style={{
                  padding: "5px 2px",
                  borderRadius: "7px",
                  fontSize: "11px",
                  fontWeight: active ? 700 : 500,
                  color: active ? "#050607" : "var(--text-dim)",
                  background: active ? "var(--volt)" : "rgba(255, 255, 255, 0.03)",
                  border: active ? "1px solid rgba(232, 255, 120, 0.7)" : "1px solid rgba(255, 255, 255, 0.05)",
                  transition: "all 140ms var(--ease-out)",
                }}
              >
                {step.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Hero-mode Controls: Reward Stock + Vault Tax + Holder Dividend Share */}
      {!isFlywheel ? (
        <div style={{ display: "grid", gap: "14px" }}>
          {/* Reward Stock Selector */}
          <div style={{ display: "grid", gap: "8px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "11px", color: "var(--text-dim)", fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                Dividend Reward Asset (Live 1-Hop V4)
              </span>
              <span className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                {selectedReward?.name ?? "NVIDIA xStock"}
              </span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              {REWARD_OPTIONS.map((asset) => {
                const active = asset.symbol === activeRewardLabel;
                const isStock = asset.kind === "stock";
                return (
                  <button
                    key={asset.symbol}
                    type="button"
                    onClick={() => setRewardSymbol(asset.symbol)}
                    className="mono"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "7px 11px",
                      borderRadius: "9px",
                      fontSize: "12px",
                      fontWeight: 700,
                      background: active
                        ? "rgba(198, 246, 0, 0.16)"
                        : "rgba(255, 255, 255, 0.03)",
                      border: active
                        ? "1px solid rgba(198, 246, 0, 0.55)"
                        : "1px solid var(--border)",
                      color: active ? "var(--volt-glow)" : "var(--text-secondary)",
                      boxShadow: active ? "0 0 16px rgba(198, 246, 0, 0.14)" : "none",
                      transition: "all 140ms var(--ease-out)",
                    }}
                  >
                    <span
                      style={{
                        width: "6px",
                        height: "6px",
                        borderRadius: "999px",
                        background: active ? "var(--volt)" : isStock ? "var(--up)" : "var(--text-dim)",
                      }}
                    />
                    {asset.symbol}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tax & Holder Share Row */}
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 0.9fr) minmax(0, 1.1fr)", gap: "12px" }}>
            <div
              style={{
                background: "rgba(5, 6, 7, 0.48)",
                border: "1px solid var(--border)",
                borderRadius: "12px",
                padding: "12px",
                display: "grid",
                gap: "8px",
              }}
            >
              <span style={{ fontSize: "11px", color: "var(--text-dim)", fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                Vault Tax
              </span>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "5px" }}>
                {TAX_PRESETS.map((pct) => {
                  const active = taxPct === pct;
                  return (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setTaxPct(pct)}
                      className="mono"
                      style={{
                        padding: "7px 0",
                        borderRadius: "8px",
                        fontSize: "12px",
                        fontWeight: 700,
                        background: active ? "var(--volt)" : "rgba(255, 255, 255, 0.04)",
                        color: active ? "#050607" : "var(--text-secondary)",
                        border: active ? "1px solid rgba(232, 255, 120, 0.7)" : "1px solid var(--border)",
                      }}
                    >
                      {pct}%
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                background: "rgba(5, 6, 7, 0.48)",
                border: "1px solid var(--border)",
                borderRadius: "12px",
                padding: "12px",
                display: "grid",
                gap: "8px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <label
                  htmlFor="quant-holder-share"
                  style={{ fontSize: "11px", color: "var(--text-dim)", fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}
                >
                  Holder Share
                </label>
                <span className="mono" style={{ fontSize: "12px", fontWeight: 700, color: "var(--volt)" }}>
                  {holderSharePct}%
                </span>
              </div>
              <input
                id="quant-holder-share"
                type="range"
                min={0}
                max={100}
                step={5}
                value={holderSharePct}
                onChange={(e) => setHolderSharePct(Number(e.target.value))}
                className="slider-volt"
                aria-label="Holder dividend share percentage"
              />
              <div className="mono" style={{ fontSize: "10px", color: "var(--text-dim)", display: "flex", justifyContent: "space-between" }}>
                <span>Burn {tokenBurnSharePct}%</span>
                <span>Creator {creatorSharePct}%</span>
              </div>
            </div>
          </div>

          {/* Live Readout Grid (Hero Mode) */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "10px" }}>
            <ReadoutTile
              label={`Est. Holder APY (${activeRewardLabel})`}
              value={formatApy(holderApyPct)}
              sub="Streamed every 1h on-chain"
              accent
            />
            <ReadoutTile
              label="Daily Stock Dividends"
              value={`${formatUsdShort(dailyStockDividends)}/d`}
              sub={`Auto-swapped to ${activeRewardLabel}`}
            />
            <ReadoutTile
              label="Daily $SENT Burn (0.20%)"
              value={`${formatUsdShort(dailySentBurnUsd)}/d`}
              sub="0.40% × 50% → 0xdead"
              tone="up"
            />
            <ReadoutTile
              label="Annualized Creator Rev"
              value={`${formatUsdShort(annualCreatorRevenue)}/yr`}
              sub="Unlocked from block 1"
            />
          </div>

          {/* Transparent Mathematical Basis */}
          <div
            className="mono"
            style={{
              fontSize: "11px",
              color: "var(--text-dim)",
              lineHeight: 1.5,
              padding: "10px 12px",
              borderRadius: "10px",
              background: "rgba(255, 255, 255, 0.025)",
              border: "1px solid rgba(255, 255, 255, 0.06)",
            }}
          >
            Model basis: $1,000,000 circulating mcap · $10,000 holder position (1.00% supply) · vault split{" "}
            {holderSharePct}% {activeRewardLabel} / {tokenBurnSharePct}% token burn / {creatorSharePct}% creator ·
            projected yield scales linearly with realized V4 volume.
          </div>
        </div>
      ) : (
        /* Flywheel Mode Readouts */
        <div style={{ display: "grid", gap: "14px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "10px" }}>
            <ReadoutTile
              label="Daily $SENT Buyback & Burn"
              value={`${formatUsdShort(dailySentBurnUsd)}/d`}
              sub="0.20% of volume → 0xdead"
              accent
            />
            <ReadoutTile
              label="Annualized $SENT Burn"
              value={`${formatUsdShort(annualSentBurnUsd)}/yr`}
              sub="Permanent supply contraction"
              tone="up"
            />
            <ReadoutTile
              label="Daily Marketing (30%)"
              value={`${formatUsdShort(dailyMarketingUsd)}/d`}
              sub="0.12% ecosystem growth"
            />
            <ReadoutTile
              label="Daily Treasury (20%)"
              value={`${formatUsdShort(dailyTreasuryUsd)}/d`}
              sub="0.08% protocol runway"
            />
          </div>

          {/* 50 / 30 / 20 Visual Split Bar */}
          <div
            style={{
              background: "rgba(5, 6, 7, 0.52)",
              border: "1px solid var(--border)",
              borderRadius: "12px",
              padding: "12px 14px",
              display: "grid",
              gap: "8px",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "11px" }}>
              <span className="mono" style={{ color: "var(--text-secondary)", fontWeight: 600 }}>
                TOTAL DAILY PROTOCOL CAPTURE (0.40%)
              </span>
              <span className="kpi-value" style={{ color: "var(--text)", fontSize: "13px" }}>
                {formatUsdShort(dailyProtocolFee)} / day
              </span>
            </div>
            <div style={{ display: "flex", height: "8px", borderRadius: "999px", overflow: "hidden", gap: "2px" }}>
              <div style={{ width: "50%", background: "var(--volt)", boxShadow: "0 0 12px rgba(198, 246, 0, 0.45)" }} />
              <div style={{ width: "30%", background: "var(--up)" }} />
              <div style={{ width: "20%", background: "#64748b" }} />
            </div>
            <div className="mono" style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", fontSize: "11px", color: "var(--text-dim)" }}>
              <span style={{ color: "var(--volt)" }}>● 50% Burn $SENT</span>
              <span style={{ color: "var(--up)" }}>● 30% Marketing</span>
              <span style={{ color: "var(--text-secondary)" }}>● 20% Treasury</span>
            </div>
          </div>
        </div>
      )}

      {/* Bottom CTA Bar */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          flexWrap: "wrap",
          paddingTop: "4px",
          borderTop: "1px solid rgba(255, 255, 255, 0.07)",
        }}
      >
        <div className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
          {isFlywheel
            ? "Every SENT pool contributes 0.40% automatically"
            : `0 HYPE deploy fee · Permanent V4 LP · ${activeRewardLabel}`}
        </div>
        <Link href="/create?preset=stock_dividend" className="btn-volt" style={{ padding: "10px 18px", fontSize: "13px" }}>
          {isFlywheel ? "Deploy a Pool That Burns $SENT →" : "Launch This Exact Vault →"}
        </Link>
      </div>
    </div>
  );
}

function ReadoutTile({
  label,
  value,
  sub,
  accent = false,
  tone = "default",
}: {
  readonly label: string;
  readonly value: string;
  readonly sub: string;
  readonly accent?: boolean;
  readonly tone?: "default" | "up";
}): JSX.Element {
  const valueColor = accent ? "var(--volt)" : tone === "up" ? "var(--up)" : "var(--text)";

  return (
    <div
      style={{
        background: accent
          ? "linear-gradient(180deg, rgba(198, 246, 0, 0.09) 0%, rgba(10, 13, 16, 0.72) 100%)"
          : "rgba(5, 6, 7, 0.56)",
        border: accent ? "1px solid rgba(198, 246, 0, 0.34)" : "1px solid var(--border)",
        borderRadius: "12px",
        padding: "12px 14px",
        display: "grid",
        gap: "3px",
      }}
    >
      <div style={{ fontSize: "11px", color: "var(--text-dim)", fontWeight: 600 }}>{label}</div>
      <div className="kpi-value" style={{ fontSize: "clamp(1.15rem, 1.8vw, 1.45rem)", color: valueColor, lineHeight: 1.15 }}>
        {value}
      </div>
      <div className="mono" style={{ fontSize: "10px", color: "var(--text-dim)" }}>
        {sub}
      </div>
    </div>
  );
}
