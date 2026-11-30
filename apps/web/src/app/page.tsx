import Link from "next/link";
import { formatUnits } from "viem";
import { RELAY_BRIDGE_URL, STOCK_REWARDS_99901 } from "@sent/config";
import { getFlywheel, getMarkets } from "../lib/api.ts";
import { truncateAddress } from "../lib/format.ts";
import { QuantYieldSimulator } from "../components/QuantYieldSimulator.tsx";
import { ExploreBoard } from "../components/ExploreBoard.tsx";
import type { JSX } from "react";

export const dynamic = "force-dynamic";

const COMPARISON_ROWS = [
  {
    dimension: "Liquidity Structure",
    sent: "Direct Uniswap V4 · Permanently Locked",
    legacy: "Fragile migration gap",
  },
  {
    dimension: "Holder Rewards",
    sent: "100% On-Chain 1h Streaming Stock Dividends",
    legacy: "None / Off-chain points",
  },
  {
    dimension: "Creator Fees",
    sent: "Unlocked from Block 1 · Up to 5 Split Wallets",
    legacy: "Locked until graduation",
  },
  {
    dimension: "Anti-Sniper",
    sent: "Configurable 5m/15m/30m Linear Decay + Dev Buy Exempt",
    legacy: "Static or bot-gamed",
  },
  {
    dimension: "Protocol Flywheel",
    sent: "50% Buyback & Burn $SENT · 30% Marketing · 20% Treasury",
    legacy: "100% team extraction",
  },
] as const;

const PILLARS = [
  {
    index: "01",
    eyebrow: "UNISWAP V4 DIRECT-TO-POOL",
    title: "Zero Migration Cliff. Permanent Liquidity.",
    body: "Tokens launch directly onto Uniswap V4 PoolManager as single-sided curves. No synthetic bonding contract, no migration halt, and zero LP-pull attack surface.",
  },
  {
    index: "02",
    eyebrow: "ON-CHAIN EQUITY DIVIDENDS",
    title: "Stream Real Tokenized Stocks Every Hour.",
    body: "Vault taxes auto-swap through live 1-hop Elysium V4 pools into wNVDAx, wSPYx, or EQTSLA and stream continuously to holders with zero custodian or off-chain claims.",
  },
  {
    index: "03",
    eyebrow: "DUAL-BURN $SENT ENGINE",
    title: "Every Swap Contracts Official $SENT Supply.",
    body: "Every trade across SENT collects a flat 0.40% hook fee routed 50% to MEV-safe $SENT Buyback & Burn to 0xdead, 30% to Marketing, and 20% to Treasury.",
  },
] as const;

// Order tokenized equities first for maximum institutional clarity.
const ORDERED_STOCK_RAILS = [...STOCK_REWARDS_99901].sort((a, b) => {
  const rank = (kind: string): number => (kind === "stock" ? 0 : kind === "hype" ? 1 : kind === "stable" ? 2 : 3);
  return rank(a.kind) - rank(b.kind);
});

function formatAssetKind(kind: string): string {
  if (kind === "stock") return "TOKENIZED STOCK";
  if (kind === "hype") return "NATIVE GAS";
  if (kind === "stable") return "STABLECOIN";
  return "ECOSYSTEM";
}

function safeBigInt(raw: string): bigint {
  try {
    return BigInt(raw || "0");
  } catch {
    return 0n;
  }
}

export default async function HomePage(): Promise<JSX.Element> {
  const [markets, flywheel] = await Promise.all([
    getMarkets({ sort: "volume", limit: 12 }),
    getFlywheel(),
  ]);

  const burnedSent = Number(formatUnits(safeBigInt(flywheel.totalSentBurned), 18)).toLocaleString("en-US", {
    maximumFractionDigits: 0,
  });

  const stockRailsSummary = ORDERED_STOCK_RAILS.map((a) => a.symbol).join(" · ");

  return (
    <div style={{ display: "grid", gap: "68px", paddingTop: "36px" }}>
      {/* SECTION 1 — SPLIT INSTITUTIONAL HERO */}
      <section className="hero-aura">
        <div className="container-wide">
          <div className="grid-hero">
            {/* Left Column: Narrative + CTAs + Trust Proofs */}
            <div style={{ display: "grid", gap: "22px", alignContent: "center" }}>
              <div>
                <span className="pill-volt" style={{ padding: "6px 13px", fontSize: "11px", letterSpacing: "0.08em" }}>
                  <span className="live-dot" />
                  KINETIQ ELYSIUM 99901 · UNISWAP V4 DIRECT-TO-POOL
                </span>
              </div>

              <h1
                style={{
                  fontSize: "var(--text-hero)",
                  fontWeight: 800,
                  lineHeight: 1.03,
                  letterSpacing: "-0.035em",
                  color: "var(--text)",
                }}
              >
                Launch memes in{" "}
                <span style={{ color: "var(--volt)", textShadow: "0 0 36px rgba(198, 246, 0, 0.24)" }}>HYPE</span>.
                <br />
                Pay holders real{" "}
                <span style={{ color: "var(--volt)", textShadow: "0 0 36px rgba(198, 246, 0, 0.24)" }}>Stocks</span>.
              </h1>

              <p
                style={{
                  color: "var(--text-secondary)",
                  fontSize: "16px",
                  lineHeight: 1.65,
                  maxWidth: "590px",
                }}
              >
                Permanent single-sided Uniswap V4 liquidity from block 1, 0 HYPE launch fee, unlocked creator fees with
                multi-wallet splits, configurable anti-sniper linear decay, and 100% on-chain 1-hour streaming stock
                dividends in{" "}
                <span className="mono" style={{ color: "var(--volt-glow)", fontSize: "14px" }}>
                  wNVDAx
                </span>
                ,{" "}
                <span className="mono" style={{ color: "var(--volt-glow)", fontSize: "14px" }}>
                  wSPYx
                </span>
                , and{" "}
                <span className="mono" style={{ color: "var(--volt-glow)", fontSize: "14px" }}>
                  EQTSLA
                </span>
                .
              </p>

              {/* Action Buttons */}
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "12px", paddingTop: "4px" }}>
                <Link href="/create" className="btn-volt" style={{ padding: "13px 24px", fontSize: "14px" }}>
                  Launch Token Free →
                </Link>
                <Link href="/explore" className="btn-ghost" style={{ padding: "13px 22px", fontSize: "14px" }}>
                  Explore Markets
                </Link>
                <a
                  href={RELAY_BRIDGE_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-subtle"
                  style={{ padding: "12px 16px", fontSize: "13px" }}
                >
                  Bridge HYPE ↗
                </a>
              </div>

              {/* 3 Institutional Trust Proofs */}
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: "18px",
                  paddingTop: "10px",
                  borderTop: "1px solid rgba(255, 255, 255, 0.08)",
                }}
              >
                <TrustProof label="0 HYPE Launch Fee" />
                <TrustProof label="Permanent LP Lock" />
                <TrustProof label="100% On-Chain Dividends" />
              </div>
            </div>

            {/* Right Column: Quant Yield Simulator in Volt Obsidian Glass */}
            <div className="glass-card-volt" style={{ padding: "22px" }}>
              <QuantYieldSimulator mode="hero" />
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2 — PROTOCOL TELEMETRY STRIP (4 KPI CARDS) */}
      <section className="container-wide">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: "14px",
          }}
        >
          <TelemetryCard
            label="PROTOCOL FEE"
            value="0.40%"
            sub="Flat V4 hook fee · zero hidden slippage"
          />
          <TelemetryCard
            label="$SENT FLYWHEEL"
            value="50 / 30 / 20"
            sub="Burn $SENT · Marketing · Treasury"
            accent
          />
          <TelemetryCard
            label="TOTAL $SENT BURNED"
            value={`${burnedSent} SENT`}
            sub={`${flywheel.burnEvents.toLocaleString("en-US")} executed protocol burns`}
            tone="up"
          />
          <TelemetryCard
            label="LIVE ELYSIUM STOCK RAILS"
            value={`${ORDERED_STOCK_RAILS.length} Assets`}
            sub={stockRailsSummary}
          />
        </div>
      </section>

      {/* SECTION 3 — LIVE PRO MARKET BOARD */}
      <section className="container-wide" style={{ display: "grid", gap: "20px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "12px" }}>
          <div style={{ display: "grid", gap: "6px" }}>
            <span className="eyebrow">ON-CHAIN UNISWAP V4 DISCOVERY</span>
            <h2 className="section-title">Live Elysium Markets</h2>
          </div>
          <Link href="/explore" className="btn-subtle" style={{ padding: "9px 15px" }}>
            Open Full Market Terminal →
          </Link>
        </div>

        <ExploreBoard initialMarkets={markets} compact />
      </section>

      {/* SECTION 4 — WHY SENT BEATS STANDARD LAUNCHPADS */}
      <section className="container-wide" style={{ display: "grid", gap: "24px" }}>
        <div style={{ display: "grid", gap: "6px", maxWidth: "680px" }}>
          <span className="eyebrow">INSTITUTIONAL ARCHITECTURE</span>
          <h2 className="section-title">Why SENT Beats Standard Launchpads</h2>
          <p style={{ fontSize: "14px", color: "var(--text-dim)", lineHeight: 1.6 }}>
            Engineered natively on Uniswap V4 hooks for Kinetiq Elysium (99901) — eliminating migration gaps, off-chain
            reward custody, and sniper extraction.
          </p>
        </div>

        {/* 3-Column Architectural Bento */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
            gap: "16px",
          }}
        >
          {PILLARS.map((pillar) => (
            <div
              key={pillar.index}
              className="glass-card"
              style={{
                padding: "22px",
                display: "grid",
                gap: "12px",
                alignContent: "start",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span className="eyebrow" style={{ fontSize: "10px" }}>
                  {pillar.eyebrow}
                </span>
                <span className="mono" style={{ fontSize: "12px", color: "var(--text-dim)", fontWeight: 700 }}>
                  {pillar.index}
                </span>
              </div>
              <h3 style={{ fontSize: "18px", fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1.25 }}>
                {pillar.title}
              </h3>
              <p style={{ fontSize: "13px", color: "var(--text-secondary)", lineHeight: 1.6 }}>
                {pillar.body}
              </p>
            </div>
          ))}
        </div>

        {/* Institutional Comparison Matrix */}
        <div className="glass-card" style={{ overflowX: "auto" }}>
          <table className="table-luxury">
            <thead>
              <tr>
                <th style={{ width: "22%" }}>Architecture Dimension</th>
                <th style={{ color: "var(--volt)", width: "44%" }}>SENT v2 (Elysium Uniswap V4)</th>
                <th style={{ width: "34%" }}>Legacy Bonding Curves</th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.dimension}>
                  <td style={{ fontWeight: 700, color: "var(--text)" }}>{row.dimension}</td>
                  <td>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "8px", color: "var(--text)", fontWeight: 600 }}>
                      <span
                        aria-hidden="true"
                        style={{
                          width: "18px",
                          height: "18px",
                          borderRadius: "999px",
                          background: "rgba(198, 246, 0, 0.14)",
                          border: "1px solid rgba(198, 246, 0, 0.4)",
                          color: "var(--volt)",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: "11px",
                          flexShrink: 0,
                        }}
                      >
                        ✓
                      </span>
                      {row.sent}
                    </span>
                  </td>
                  <td style={{ color: "var(--text-dim)" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                      <span
                        aria-hidden="true"
                        style={{
                          width: "16px",
                          height: "16px",
                          borderRadius: "999px",
                          background: "rgba(255, 255, 255, 0.04)",
                          border: "1px solid var(--border)",
                          color: "var(--text-dim)",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: "10px",
                          flexShrink: 0,
                        }}
                      >
                        ×
                      </span>
                      {row.legacy}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* SECTION 5 — LIVE ELYSIUM STOCK DIVIDEND RAILS */}
      <section className="container-wide" style={{ display: "grid", gap: "20px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "12px" }}>
          <div style={{ display: "grid", gap: "6px" }}>
            <span className="eyebrow">VERIFIED 1-HOP V4 LIQUIDITY RAILS</span>
            <h2 className="section-title">Live Elysium Stock Dividend Rails</h2>
            <p style={{ fontSize: "14px", color: "var(--text-dim)" }}>
              Every enabled asset routes autonomously through live Uniswap V4 pools on Kinetiq Elysium (99901) with
              1-hour linear on-chain dividend streaming.
            </p>
          </div>
          <Link href="/create?preset=stock_dividend" className="btn-volt" style={{ padding: "10px 18px", fontSize: "13px" }}>
            Configure Stock Vault →
          </Link>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: "14px",
          }}
        >
          {ORDERED_STOCK_RAILS.map((asset) => {
            const isStock = asset.kind === "stock";
            return (
              <div
                key={asset.symbol}
                className="glass-card"
                style={{
                  padding: "18px",
                  display: "grid",
                  gap: "12px",
                  borderColor: isStock ? "rgba(198, 246, 0, 0.2)" : "var(--border)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                  <span
                    className="mono"
                    style={{
                      fontSize: "17px",
                      fontWeight: 800,
                      color: isStock ? "var(--volt-glow)" : "var(--text)",
                    }}
                  >
                    {asset.symbol}
                  </span>
                  <span className={isStock ? "pill-stock" : "pill"} style={{ fontSize: "9px", padding: "3px 8px" }}>
                    {formatAssetKind(asset.kind)}
                  </span>
                </div>

                <div style={{ display: "grid", gap: "3px" }}>
                  <div style={{ fontSize: "13px", fontWeight: 600, color: "var(--text-secondary)" }}>
                    {asset.name}
                  </div>
                  <div className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                    {asset.native ? "Native Gas Currency" : truncateAddress(asset.address, 6, 4)}
                  </div>
                </div>

                <div
                  style={{
                    paddingTop: "10px",
                    borderTop: "1px solid rgba(255, 255, 255, 0.06)",
                    display: "flex",
                    alignItems: "center",
                    gap: "7px",
                  }}
                >
                  <span className="live-dot-up" style={{ width: "6px", height: "6px" }} />
                  <span className="mono" style={{ fontSize: "10px", fontWeight: 700, color: "var(--up)", letterSpacing: "0.05em" }}>
                    LIVE 1-HOP V4 POOL
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function TrustProof({ label }: { readonly label: string }): JSX.Element {
  return (
    <span
      className="mono"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "7px",
        fontSize: "12px",
        fontWeight: 600,
        color: "var(--text-secondary)",
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: "16px",
          height: "16px",
          borderRadius: "999px",
          background: "rgba(198, 246, 0, 0.14)",
          border: "1px solid rgba(198, 246, 0, 0.45)",
          color: "var(--volt)",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: "10px",
          fontWeight: 800,
        }}
      >
        ✓
      </span>
      {label}
    </span>
  );
}

function TelemetryCard({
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
      className={accent ? "glass-card-volt" : "glass-card"}
      style={{
        padding: "20px 22px",
        display: "grid",
        gap: "6px",
      }}
    >
      <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)", letterSpacing: "0.08em", fontWeight: 600 }}>
        {label}
      </span>
      <span className="kpi-value" style={{ fontSize: "clamp(1.35rem, 2vw, 1.75rem)", color: valueColor, lineHeight: 1.15 }}>
        {value}
      </span>
      <span style={{ fontSize: "12px", color: "var(--text-dim)", lineHeight: 1.45 }}>{sub}</span>
    </div>
  );
}
