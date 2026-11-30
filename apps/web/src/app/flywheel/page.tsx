import type { Metadata } from "next";
import Link from "next/link";
import { formatUnits } from "viem";
import {
  DEAD_ADDRESS,
  ELYSIUM_MAINNET_CHAIN_ID,
  RELAY_BRIDGE_URL,
  SENT_DEPLOYMENTS,
} from "@sent/config";
import { getFlywheel } from "../../lib/api.ts";
import { truncateAddress } from "../../lib/format.ts";
import { RewardsPreview } from "../../components/RewardsPreview.tsx";
import type { JSX } from "react";

export const metadata: Metadata = { title: "$SENT Flywheel" };
export const dynamic = "force-dynamic";

const DEPLOYMENT = SENT_DEPLOYMENTS[ELYSIUM_MAINNET_CHAIN_ID]!;
const PROTOCOL_FEE_VAULT =
  DEPLOYMENT.protocolFeeVault ?? ("0x0B2cDEE782bBea1e812c50a23567C430F9067246" as const);
const SENT_HOOK = DEPLOYMENT.hook ?? ("0x2709627671f0E3E791e1296738b54f7e06046acc" as const);

function safeBigInt(raw: string): bigint {
  try {
    return BigInt(raw || "0");
  } catch {
    return 0n;
  }
}

function formatToken(raw: string, decimals = 18): string {
  return Number(formatUnits(safeBigInt(raw), decimals)).toLocaleString("en-US", {
    maximumFractionDigits: 4,
  });
}

export default async function FlywheelPage(): Promise<JSX.Element> {
  const fw = await getFlywheel();

  const buybackPct = Math.round(fw.splitBps.buybackBurnSent / 100);
  const marketingPct = Math.round(fw.splitBps.marketing / 100);
  const treasuryPct = Math.round(fw.splitBps.treasury / 100);

  return (
    <div style={{ display: "grid", gap: "52px", paddingTop: "40px", paddingBottom: "36px" }}>
      {/* SECTION 1 — ANIMATED HERO + 4 CLEAN KPI CARDS */}
      <section className="hero-aura">
        <div className="container-wide" style={{ display: "grid", gap: "30px" }}>
          <div
            className="anim-up"
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-end",
              flexWrap: "wrap",
              gap: "20px",
            }}
          >
            <div style={{ display: "grid", gap: "14px", maxWidth: "700px" }}>
              <div>
                <span className="pill-volt" style={{ padding: "6px 14px", fontSize: "11px", letterSpacing: "0.08em" }}>
                  <span className="live-dot" />
                  $SENT FLYWHEEL · {buybackPct} / {marketingPct} / {treasuryPct}
                </span>
              </div>

              <h1
                style={{
                  fontSize: "clamp(2.2rem, 4.5vw, 3.5rem)",
                  fontWeight: 800,
                  letterSpacing: "-0.035em",
                  lineHeight: 1.04,
                  color: "var(--text)",
                }}
              >
                Every Swap Burns <span className="text-shimmer">$SENT</span>
              </h1>

              <p style={{ fontSize: "16px", color: "var(--text-secondary)", lineHeight: 1.65 }}>
                Every trade across SENT routes a flat{" "}
                <span className="mono" style={{ color: "var(--volt-glow)" }}>
                  0.40%
                </span>{" "}
                protocol fee on-chain —{" "}
                <strong style={{ color: "var(--volt)" }}>{buybackPct}%</strong> auto-buys and permanently burns $SENT
                to <span className="mono">0xdead</span>, {marketingPct}% fuels growth, and {treasuryPct}% strengthens
                treasury.
              </p>
            </div>

            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <Link href="/explore" className="btn-ghost" style={{ padding: "12px 18px", fontSize: "13px" }}>
                Explore Markets
              </Link>
              <Link href="/create" className="btn-volt" style={{ padding: "12px 22px", fontSize: "13px" }}>
                Launch a Pool →
              </Link>
            </div>
          </div>

          {/* 4 Clean KPI Cards */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
              gap: "16px",
            }}
          >
            <FlywheelKpi
              label="TOTAL $SENT BURNED"
              value={`${formatToken(fw.totalSentBurned)} SENT`}
              note={`${fw.burnEvents.toLocaleString("en-US")} on-chain burns → 0xdead`}
              highlight
              delayClass="anim-delay-1"
            />
            <FlywheelKpi
              label={`${buybackPct}% BUYBACK & BURN`}
              value={`${formatToken(fw.totalBuybackQuote)} HYPE`}
              note="Auto-swapped & burned forever"
              tone="up"
              delayClass="anim-delay-2"
            />
            <FlywheelKpi
              label={`${marketingPct}% MARKETING`}
              value={`${formatToken(fw.totalMarketingQuote)} HYPE`}
              note="Listings, partnerships & growth"
              delayClass="anim-delay-3"
            />
            <FlywheelKpi
              label={`${treasuryPct}% TREASURY`}
              value={`${formatToken(fw.totalTreasuryQuote)} HYPE`}
              note="Audits & core infrastructure"
              delayClass="anim-delay-4"
            />
          </div>
        </div>
      </section>

      {/* SECTION 2 — ANIMATED SVG MONEY-FLOW DIAGRAM (.flow-dash) */}
      <section className="container-wide anim-up anim-delay-2" style={{ display: "grid", gap: "18px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "12px" }}>
          <div style={{ display: "grid", gap: "6px" }}>
            <span className="eyebrow">LIVE ON-CHAIN ROUTING</span>
            <h2 className="section-title">50 / 30 / 20 Burn Architecture</h2>
          </div>
          <span className="pill-up mono" style={{ fontSize: "10px" }}>
            <span className="live-dot-up" style={{ width: "6px", height: "6px" }} />
            ATOMIC V4 HOOK FLOW
          </span>
        </div>

        <div className="glass-card" style={{ padding: "26px", overflowX: "auto" }}>
          <div style={{ minWidth: "780px" }}>
            <svg
              viewBox="0 0 1040 310"
              width="100%"
              height="auto"
              role="img"
              aria-label="Animated SENT flywheel diagram showing Elysium V4 swaps flowing through SentHook 0.40% and ProtocolFeeVault into 50% Burn $SENT, 30% Marketing, and 20% Treasury"
              style={{ display: "block" }}
            >
              <defs>
                <linearGradient id="voltRail" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#7BA000" />
                  <stop offset="100%" stopColor="#C6F600" />
                </linearGradient>
                <linearGradient id="voltCardFill" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="rgba(198,246,0,0.18)" />
                  <stop offset="100%" stopColor="rgba(11,14,18,0.96)" />
                </linearGradient>
                <linearGradient id="darkNodeFill" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#141920" />
                  <stop offset="100%" stopColor="#0A0D11" />
                </linearGradient>
                <filter id="voltGlow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="3" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
                <marker id="arrowVolt" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#C6F600" />
                </marker>
                <marker id="arrowEmerald" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#34D399" />
                </marker>
                <marker id="arrowSlate" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#94A3B8" />
                </marker>
              </defs>

              {/* Soft ambient rails (base guides) */}
              <g fill="none" opacity="0.22">
                <path d="M 218 142 L 274 142" stroke="#C6F600" strokeWidth="2.4" />
                <path d="M 468 142 L 524 142" stroke="#C6F600" strokeWidth="2.4" />
                <path d="M 718 122 C 756 122, 756 54, 796 54" stroke="#C6F600" strokeWidth="2.8" />
                <path d="M 718 142 L 796 142" stroke="#34D399" strokeWidth="2.2" />
                <path d="M 718 162 C 756 162, 756 230, 796 230" stroke="#94A3B8" strokeWidth="2.2" />
                <path d="M 372 266 L 916 266 L 916 98" stroke="#C6F600" strokeWidth="1.6" />
              </g>

              {/* Animated Glowing Energy Streams (.flow-dash) */}
              <path
                d="M 218 142 L 274 142"
                fill="none"
                stroke="url(#voltRail)"
                strokeWidth="2.6"
                className="flow-dash"
                filter="url(#voltGlow)"
                markerEnd="url(#arrowVolt)"
              />
              <path
                d="M 468 142 L 524 142"
                fill="none"
                stroke="url(#voltRail)"
                strokeWidth="2.6"
                className="flow-dash"
                filter="url(#voltGlow)"
                markerEnd="url(#arrowVolt)"
              />
              <path
                d="M 718 122 C 756 122, 756 54, 796 54"
                fill="none"
                stroke="#C6F600"
                strokeWidth="3"
                className="flow-dash"
                filter="url(#voltGlow)"
                markerEnd="url(#arrowVolt)"
              />
              <path
                d="M 718 142 L 796 142"
                fill="none"
                stroke="#34D399"
                strokeWidth="2.4"
                className="flow-dash"
                markerEnd="url(#arrowEmerald)"
              />
              <path
                d="M 718 162 C 756 162, 756 230, 796 230"
                fill="none"
                stroke="#94A3B8"
                strokeWidth="2.2"
                className="flow-dash"
                markerEnd="url(#arrowSlate)"
              />
              <path
                d="M 372 266 L 916 266 L 916 98"
                fill="none"
                stroke="#C6F600"
                strokeWidth="2"
                className="flow-dash"
                opacity="0.78"
                markerEnd="url(#arrowVolt)"
              />

              {/* NODE 1: Elysium V4 Swaps */}
              <g transform="translate(18, 92)">
                <rect width="200" height="100" rx="16" fill="url(#darkNodeFill)" stroke="rgba(255,255,255,0.14)" strokeWidth="1.2" />
                <text x="18" y="28" fill="#8B96A6" fontSize="10" fontFamily="var(--font-mono)" fontWeight="700" letterSpacing="1">
                  01 · VOLUME
                </text>
                <text x="18" y="56" fill="#F5F7FA" fontSize="15.5" fontFamily="var(--font-sans)" fontWeight="800">
                  Elysium V4 Swaps
                </text>
                <text x="18" y="78" fill="#C8D0DC" fontSize="11.5" fontFamily="var(--font-mono)">
                  Every SENT Pool
                </text>
              </g>

              {/* NODE 2: SentHook (0.40%) */}
              <g transform="translate(278, 92)">
                <rect width="190" height="100" rx="16" fill="url(#darkNodeFill)" stroke="rgba(198,246,0,0.42)" strokeWidth="1.4" />
                <text x="18" y="28" fill="#C6F600" fontSize="10" fontFamily="var(--font-mono)" fontWeight="700" letterSpacing="1">
                  02 · V4 HOOK
                </text>
                <text x="18" y="56" fill="#F5F7FA" fontSize="15.5" fontFamily="var(--font-sans)" fontWeight="800">
                  SentHook 0.40%
                </text>
                <text x="18" y="78" fill="#8B96A6" fontSize="11" fontFamily="var(--font-mono)">
                  Flat Protocol Capture
                </text>
              </g>

              {/* NODE 3: ProtocolFeeVault */}
              <g transform="translate(528, 92)">
                <rect width="190" height="100" rx="16" fill="url(#darkNodeFill)" stroke="rgba(255,255,255,0.18)" strokeWidth="1.3" />
                <text x="18" y="28" fill="#C6F600" fontSize="10" fontFamily="var(--font-mono)" fontWeight="700" letterSpacing="1">
                  03 · SPLITTER
                </text>
                <text x="18" y="56" fill="#F5F7FA" fontSize="15.5" fontFamily="var(--font-sans)" fontWeight="800">
                  ProtocolFeeVault
                </text>
                <text x="18" y="78" fill="#8B96A6" fontSize="11" fontFamily="var(--font-mono)">
                  Immutable 50 / 30 / 20
                </text>
              </g>

              {/* OUTPUT 1: 50% Burn $SENT */}
              <g transform="translate(800, 14)">
                <rect width="224" height="80" rx="16" fill="url(#voltCardFill)" stroke="#C6F600" strokeWidth="1.6" />
                <text x="18" y="25" fill="#C6F600" fontSize="10.5" fontFamily="var(--font-mono)" fontWeight="700" letterSpacing="0.8">
                  50% · PERMANENT BURN
                </text>
                <text x="18" y="49" fill="#F5F7FA" fontSize="15" fontFamily="var(--font-sans)" fontWeight="800">
                  Burn $SENT
                </text>
                <text x="18" y="68" fill="#E8FF78" fontSize="11" fontFamily="var(--font-mono)">
                  → 0xdead (0.20% Vol)
                </text>
              </g>

              {/* OUTPUT 2: 30% Marketing */}
              <g transform="translate(800, 106)">
                <rect width="224" height="72" rx="16" fill="url(#darkNodeFill)" stroke="rgba(52,211,153,0.42)" strokeWidth="1.2" />
                <text x="18" y="25" fill="#34D399" fontSize="10.5" fontFamily="var(--font-mono)" fontWeight="700" letterSpacing="0.8">
                  30% · GROWTH
                </text>
                <text x="18" y="48" fill="#F5F7FA" fontSize="14.5" fontFamily="var(--font-sans)" fontWeight="700">
                  Marketing
                </text>
                <text x="18" y="64" fill="#8B96A6" fontSize="10.5" fontFamily="var(--font-mono)">
                  0.12% of Volume
                </text>
              </g>

              {/* OUTPUT 3: 20% Treasury */}
              <g transform="translate(800, 192)">
                <rect width="224" height="72" rx="16" fill="url(#darkNodeFill)" stroke="rgba(148,163,184,0.34)" strokeWidth="1.2" />
                <text x="18" y="25" fill="#CBD5E1" fontSize="10.5" fontFamily="var(--font-mono)" fontWeight="700" letterSpacing="0.8">
                  20% · RESERVES
                </text>
                <text x="18" y="48" fill="#F5F7FA" fontSize="14.5" fontFamily="var(--font-sans)" fontWeight="700">
                  Treasury
                </text>
                <text x="18" y="64" fill="#8B96A6" fontSize="10.5" fontFamily="var(--font-mono)">
                  0.08% of Volume
                </text>
              </g>

              {/* Secondary Dual-Burn Engine Pill */}
              <g transform="translate(18, 242)">
                <rect width="354" height="48" rx="12" fill="rgba(198,246,0,0.08)" stroke="rgba(198,246,0,0.34)" strokeWidth="1.1" />
                <text x="16" y="21" fill="#C6F600" fontSize="10" fontFamily="var(--font-mono)" fontWeight="700" letterSpacing="0.8">
                  DUAL-BURN BOOST · $SENT VAULT
                </text>
                <text x="16" y="38" fill="#E8FF78" fontSize="11.5" fontFamily="var(--font-mono)">
                  100% of $SENT&apos;s own vault fees → Burn $SENT
                </text>
              </g>
            </svg>
          </div>
        </div>
      </section>

      {/* SECTION 3 — INTERACTIVE FLYWHEEL BURN PREVIEW */}
      <section className="container-wide anim-up anim-delay-3">
        <RewardsPreview mode="flywheel" />
      </section>

      {/* SECTION 4 — VERIFIED CONTRACT ADDRESS PILLS + BRIDGE */}
      <section className="container-wide anim-up anim-delay-4" style={{ display: "grid", gap: "18px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
          <span className="eyebrow">VERIFIED CONTRACTS · ELYSIUM 99901</span>
          <a href={RELAY_BRIDGE_URL} target="_blank" rel="noreferrer" className="btn-subtle">
            Bridge HYPE via Relay ↗
          </a>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "12px" }}>
          <ContractPill label="ProtocolFeeVault" address={PROTOCOL_FEE_VAULT} />
          <ContractPill label="SentHook" address={SENT_HOOK} />
          <ContractPill label="Burn Sink" address={DEAD_ADDRESS} />
        </div>
      </section>
    </div>
  );
}

function FlywheelKpi({
  label,
  value,
  note,
  highlight = false,
  tone = "default",
  delayClass,
}: {
  readonly label: string;
  readonly value: string;
  readonly note: string;
  readonly highlight?: boolean;
  readonly tone?: "default" | "up";
  readonly delayClass: string;
}): JSX.Element {
  const color = highlight ? "var(--volt)" : tone === "up" ? "var(--up)" : "var(--text)";

  return (
    <div
      className={`${highlight ? "glass-card-volt card-beam" : "glass-card"} anim-up ${delayClass}`}
      style={{
        padding: "22px 24px",
        display: "grid",
        gap: "6px",
      }}
    >
      <span className="mono" style={{ fontSize: "10px", color: "var(--text-dim)", letterSpacing: "0.08em", fontWeight: 700 }}>
        {label}
      </span>
      <span className="kpi-value" style={{ fontSize: "clamp(1.35rem, 2.2vw, 1.8rem)", color, lineHeight: 1.15 }}>
        {value}
      </span>
      <span style={{ fontSize: "12px", color: "var(--text-dim)" }}>{note}</span>
    </div>
  );
}

function ContractPill({
  label,
  address,
}: {
  readonly label: string;
  readonly address: `0x${string}`;
}): JSX.Element {
  return (
    <div
      className="glass-card"
      style={{
        padding: "11px 16px",
        borderRadius: "999px",
        display: "inline-flex",
        alignItems: "center",
        gap: "10px",
        flexWrap: "wrap",
      }}
      title={address}
    >
      <span className="live-dot-up" style={{ width: "6px", height: "6px" }} />
      <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--text)" }}>{label}</span>
      <span className="mono" style={{ fontSize: "12px", color: "var(--volt-glow)" }}>
        {truncateAddress(address, 6, 4)}
      </span>
    </div>
  );
}
