import Link from "next/link";
import { formatUnits } from "viem";
import {
  DEAD_ADDRESS,
  ELYSIUM_MAINNET_CHAIN_ID,
  RELAY_BRIDGE_URL,
  SENT_DEPLOYMENTS,
} from "@sent/config";
import { getFlywheel } from "../../lib/api.ts";
import { QuantYieldSimulator } from "../../components/QuantYieldSimulator.tsx";
import type { JSX } from "react";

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
    <div style={{ display: "grid", gap: "40px", paddingTop: "36px" }}>
      {/* SECTION 1 — HERO COMMAND CENTER HEADER */}
      <section className="hero-aura">
        <div className="container-wide" style={{ display: "grid", gap: "26px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "20px" }}>
            <div style={{ display: "grid", gap: "12px", maxWidth: "780px" }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                <span className="pill-volt" style={{ padding: "6px 13px", fontSize: "10px", letterSpacing: "0.08em" }}>
                  <span className="live-dot" />
                  OFFICIAL $SENT PROTOCOL FLYWHEEL · {buybackPct} / {marketingPct} / {treasuryPct}
                </span>
                <span className="pill-up mono" style={{ fontSize: "10px" }}>
                  DUAL-BURN ON-CHAIN ENGINE
                </span>
              </div>

              <h1
                style={{
                  fontSize: "clamp(2rem, 4.2vw, 3.35rem)",
                  fontWeight: 800,
                  letterSpacing: "-0.035em",
                  lineHeight: 1.05,
                  color: "var(--text)",
                }}
              >
                Every Swap on SENT{" "}
                <span style={{ color: "var(--volt)", textShadow: "0 0 32px rgba(198, 246, 0, 0.24)" }}>
                  Burns $SENT
                </span>
                .
              </h1>

              <p style={{ fontSize: "15px", color: "var(--text-secondary)", lineHeight: 1.65 }}>
                A deterministic, two-engine deflationary flywheel enforced on-chain by Uniswap V4 hooks. Every swap
                across every SENT pool captures a flat{" "}
                <span className="mono" style={{ color: "var(--volt-glow)" }}>
                  0.40%
                </span>{" "}
                protocol fee in quote currency — routed{" "}
                <strong style={{ color: "var(--text)" }}>{buybackPct}%</strong> to MEV-safe Buyback &amp; Burn of{" "}
                <strong style={{ color: "var(--volt)" }}>$SENT</strong> to{" "}
                <span className="mono" style={{ color: "var(--text)" }}>
                  0xdead
                </span>
                , <strong style={{ color: "var(--text)" }}>{marketingPct}%</strong> to Marketing &amp; Ecosystem Growth,
                and <strong style={{ color: "var(--text)" }}>{treasuryPct}%</strong> to Protocol Treasury. Simultaneously,{" "}
                <strong style={{ color: "var(--volt-glow)" }}>100%</strong> of official $SENT&apos;s own creator vault
                buys back and permanently burns $SENT.
              </p>
            </div>

            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <Link href="/explore" className="btn-ghost" style={{ padding: "11px 18px", fontSize: "13px" }}>
                Explore Pools
              </Link>
              <Link href="/create" className="btn-volt" style={{ padding: "11px 20px", fontSize: "13px" }}>
                Launch a Pool →
              </Link>
            </div>
          </div>

          {/* SECTION 2 — LIVE 4-CARD KPI STRIP */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
              gap: "14px",
            }}
          >
            <FlywheelKpi
              label="TOTAL $SENT BURNED"
              value={`${formatToken(fw.totalSentBurned)} SENT`}
              note={`${fw.burnEvents.toLocaleString("en-US")} executed on-chain burns`}
              highlight
            />
            <FlywheelKpi
              label={`${buybackPct}% BUYBACK ALLOCATION`}
              value={`${formatToken(fw.totalBuybackQuote)} HYPE`}
              note="MEV-safe V4 buyback & burn → 0xdead"
              tone="up"
            />
            <FlywheelKpi
              label={`${marketingPct}% MARKETING`}
              value={`${formatToken(fw.totalMarketingQuote)} HYPE`}
              note="Growth, listings, KOLs & ecosystem"
            />
            <FlywheelKpi
              label={`${treasuryPct}% TREASURY`}
              value={`${formatToken(fw.totalTreasuryQuote)} HYPE`}
              note="Audits, infra & core protocol runway"
            />
          </div>
        </div>
      </section>

      {/* SECTION 3 — BESPOKE ARCHITECTURAL SVG MONEY-FLOW DIAGRAM */}
      <section className="container-wide" style={{ display: "grid", gap: "16px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "12px" }}>
          <div style={{ display: "grid", gap: "5px" }}>
            <span className="eyebrow">ON-CHAIN VALUE ROUTING ARCHITECTURE</span>
            <h2 className="section-title">Immutable 50 / 30 / 20 Money Flow</h2>
          </div>
          <span className="pill mono" style={{ fontSize: "10px" }}>
            ZERO ADMIN CUSTODY · ATOMIC HOOK SETTLEMENT
          </span>
        </div>

        <div className="glass-card" style={{ padding: "22px", overflowX: "auto" }}>
          <div style={{ minWidth: "780px" }}>
            <svg
              viewBox="0 0 1040 316"
              width="100%"
              height="auto"
              role="img"
              aria-label="SENT protocol money flow diagram: All Elysium V4 Swaps to SentHook 0.40% to ProtocolFeeVault split 50% Buyback and Burn $SENT to 0xdead, 30% Marketing, and 20% Treasury"
              style={{ display: "block" }}
            >
              <defs>
                <linearGradient id="voltStroke" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#7BA000" />
                  <stop offset="100%" stopColor="#C6F600" />
                </linearGradient>
                <linearGradient id="voltCardBg" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="rgba(198,246,0,0.16)" />
                  <stop offset="100%" stopColor="rgba(11,14,18,0.96)" />
                </linearGradient>
                <linearGradient id="nodeBg" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#141920" />
                  <stop offset="100%" stopColor="#0A0D11" />
                </linearGradient>
                <marker id="arrowVolt" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#C6F600" />
                </marker>
                <marker id="arrowUp" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#34D399" />
                </marker>
                <marker id="arrowSlate" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#94A3B8" />
                </marker>
              </defs>

              {/* Subtle Architectural Grid Lines */}
              <g stroke="rgba(255,255,255,0.035)" strokeWidth="1">
                <line x1="0" y1="78" x2="1040" y2="78" />
                <line x1="0" y1="158" x2="1040" y2="158" />
                <line x1="0" y1="238" x2="1040" y2="238" />
                <line x1="260" y1="0" x2="260" y2="316" />
                <line x1="520" y1="0" x2="520" y2="316" />
                <line x1="780" y1="0" x2="780" y2="316" />
              </g>

              {/* Flow Connectors */}
              {/* Node 1 -> Node 2 */}
              <path
                d="M 218 142 L 274 142"
                fill="none"
                stroke="url(#voltStroke)"
                strokeWidth="2.2"
                markerEnd="url(#arrowVolt)"
              />
              {/* Node 2 -> Node 3 */}
              <path
                d="M 468 142 L 524 142"
                fill="none"
                stroke="url(#voltStroke)"
                strokeWidth="2.2"
                markerEnd="url(#arrowVolt)"
              />

              {/* Node 3 -> Top Branch (50% Buyback & Burn) */}
              <path
                d="M 718 122 C 756 122, 756 54, 796 54"
                fill="none"
                stroke="#C6F600"
                strokeWidth="2.6"
                markerEnd="url(#arrowVolt)"
              />
              {/* Node 3 -> Middle Branch (30% Marketing) */}
              <path
                d="M 718 142 L 796 142"
                fill="none"
                stroke="#34D399"
                strokeWidth="2"
                markerEnd="url(#arrowUp)"
              />
              {/* Node 3 -> Bottom Branch (20% Treasury) */}
              <path
                d="M 718 162 C 756 162, 756 230, 796 230"
                fill="none"
                stroke="#94A3B8"
                strokeWidth="2"
                markerEnd="url(#arrowSlate)"
              />

              {/* Secondary Dual-Burn Callout Line: Official $SENT Vault -> Burn */}
              <path
                d="M 372 268 L 916 268 L 916 98"
                fill="none"
                stroke="rgba(198,246,0,0.45)"
                strokeWidth="1.5"
                strokeDasharray="5 5"
                markerEnd="url(#arrowVolt)"
              />

              {/* NODE 1: All Elysium V4 Swaps */}
              <g transform="translate(18, 92)">
                <rect width="200" height="100" rx="14" fill="url(#nodeBg)" stroke="rgba(255,255,255,0.14)" strokeWidth="1.2" />
                <text x="16" y="26" fill="#8B96A6" fontSize="10" fontFamily="var(--font-mono)" fontWeight="700" letterSpacing="1">
                  01 · LIQUIDITY LAYER
                </text>
                <text x="16" y="54" fill="#F5F7FA" fontSize="15" fontFamily="var(--font-sans)" fontWeight="700">
                  All Elysium V4 Swaps
                </text>
                <text x="16" y="76" fill="#C8D0DC" fontSize="11.5" fontFamily="var(--font-mono)">
                  Every SENT Launch Pool
                </text>
              </g>

              {/* NODE 2: SentHook (0.40%) */}
              <g transform="translate(278, 92)">
                <rect width="190" height="100" rx="14" fill="url(#nodeBg)" stroke="rgba(198,246,0,0.4)" strokeWidth="1.3" />
                <text x="16" y="26" fill="#C6F600" fontSize="10" fontFamily="var(--font-mono)" fontWeight="700" letterSpacing="1">
                  02 · UNISWAP V4 HOOK
                </text>
                <text x="16" y="54" fill="#F5F7FA" fontSize="15" fontFamily="var(--font-sans)" fontWeight="700">
                  SentHook (0.40%)
                </text>
                <text x="16" y="76" fill="#8B96A6" fontSize="11" fontFamily="var(--font-mono)">
                  0x2709...6acc · Flat Fee
                </text>
              </g>

              {/* NODE 3: ProtocolFeeVault */}
              <g transform="translate(528, 92)">
                <rect width="190" height="100" rx="14" fill="url(#nodeBg)" stroke="rgba(255,255,255,0.18)" strokeWidth="1.3" />
                <text x="16" y="26" fill="#C6F600" fontSize="10" fontFamily="var(--font-mono)" fontWeight="700" letterSpacing="1">
                  03 · IMMUTABLE VAULT
                </text>
                <text x="16" y="54" fill="#F5F7FA" fontSize="15" fontFamily="var(--font-sans)" fontWeight="700">
                  ProtocolFeeVault
                </text>
                <text x="16" y="76" fill="#8B96A6" fontSize="11" fontFamily="var(--font-mono)">
                  0x0B2c...7246 · 50/30/20
                </text>
              </g>

              {/* OUTPUT 1: 50% Buyback & Burn $SENT */}
              <g transform="translate(800, 14)">
                <rect width="224" height="80" rx="14" fill="url(#voltCardBg)" stroke="#C6F600" strokeWidth="1.5" />
                <text x="16" y="24" fill="#C6F600" fontSize="10.5" fontFamily="var(--font-mono)" fontWeight="700" letterSpacing="0.8">
                  50% · PERMANENT BURN
                </text>
                <text x="16" y="48" fill="#F5F7FA" fontSize="14.5" fontFamily="var(--font-sans)" fontWeight="800">
                  Buyback &amp; Burn $SENT
                </text>
                <text x="16" y="67" fill="#E8FF78" fontSize="11" fontFamily="var(--font-mono)">
                  → 0x000...dEaD (0.20% Vol)
                </text>
              </g>

              {/* OUTPUT 2: 30% Marketing */}
              <g transform="translate(800, 106)">
                <rect width="224" height="72" rx="14" fill="url(#nodeBg)" stroke="rgba(52,211,153,0.42)" strokeWidth="1.2" />
                <text x="16" y="24" fill="#34D399" fontSize="10.5" fontFamily="var(--font-mono)" fontWeight="700" letterSpacing="0.8">
                  30% · GROWTH ENGINE
                </text>
                <text x="16" y="47" fill="#F5F7FA" fontSize="14" fontFamily="var(--font-sans)" fontWeight="700">
                  Marketing &amp; Ecosystem
                </text>
                <text x="16" y="63" fill="#8B96A6" fontSize="10.5" fontFamily="var(--font-mono)">
                  0.12% of Protocol Volume
                </text>
              </g>

              {/* OUTPUT 3: 20% Treasury */}
              <g transform="translate(800, 192)">
                <rect width="224" height="72" rx="14" fill="url(#nodeBg)" stroke="rgba(148,163,184,0.34)" strokeWidth="1.2" />
                <text x="16" y="24" fill="#CBD5E1" fontSize="10.5" fontFamily="var(--font-mono)" fontWeight="700" letterSpacing="0.8">
                  20% · CORE RESERVES
                </text>
                <text x="16" y="47" fill="#F5F7FA" fontSize="14" fontFamily="var(--font-sans)" fontWeight="700">
                  Protocol Treasury
                </text>
                <text x="16" y="63" fill="#8B96A6" fontSize="10.5" fontFamily="var(--font-mono)">
                  0.08% of Protocol Volume
                </text>
              </g>

              {/* Bottom Engine 2 Pill */}
              <g transform="translate(18, 244)">
                <rect width="354" height="48" rx="11" fill="rgba(198,246,0,0.08)" stroke="rgba(198,246,0,0.32)" strokeWidth="1.1" />
                <text x="14" y="21" fill="#C6F600" fontSize="10" fontFamily="var(--font-mono)" fontWeight="700" letterSpacing="0.8">
                  ENGINE 02 · OFFICIAL $SENT TOKEN VAULT
                </text>
                <text x="14" y="38" fill="#E8FF78" fontSize="11.5" fontFamily="var(--font-mono)">
                  100% of $SENT creator vault fees → Buyback &amp; Burn
                </text>
              </g>
            </svg>
          </div>
        </div>
      </section>

      {/* SECTION 4 — QUANT BURN VELOCITY SIMULATOR */}
      <section className="container-wide">
        <div className="glass-card-volt" style={{ padding: "24px" }}>
          <QuantYieldSimulator mode="flywheel" />
        </div>
      </section>

      {/* SECTION 5 — VERIFIED LIVE CONTRACTS + RELAY BRIDGE CTA */}
      <section className="container-wide" style={{ display: "grid", gap: "18px" }}>
        <div style={{ display: "grid", gap: "5px" }}>
          <span className="eyebrow">ON-CHAIN VERIFICATION · ELYSIUM 99901</span>
          <h2 className="section-title">Verified Flywheel Smart Contracts</h2>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "16px" }}>
          <ContractCard
            name="ProtocolFeeVault"
            role="50% Buyback & Burn · 30% Marketing · 20% Treasury Splitter"
            address={PROTOCOL_FEE_VAULT}
            meta={`Burn Sink: ${DEAD_ADDRESS} · Deployed Block #13,307,707`}
          />
          <ContractCard
            name="SentHook (0x2ACC)"
            role="Uniswap V4 0.40% Protocol Fee Hook & Permanent LP Guard"
            address={SENT_HOOK}
            meta="ChainId: 99901 (Kinetiq Elysium Mainnet) · Immutable Hook Flags"
          />
        </div>

        {/* Relay Bridge CTA Bar */}
        <div
          className="glass-card"
          style={{
            padding: "22px 24px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "16px",
            borderColor: "rgba(198, 246, 0, 0.24)",
          }}
        >
          <div style={{ display: "grid", gap: "4px" }}>
            <div style={{ fontSize: "16px", fontWeight: 700, color: "var(--text)" }}>
              Need native HYPE on Kinetiq Elysium (99901)?
            </div>
            <div style={{ fontSize: "13px", color: "var(--text-dim)" }}>
              Bridge HYPE in seconds via Relay to deploy a 0-fee pool or trade live Elysium V4 markets.
            </div>
          </div>
          <a href={RELAY_BRIDGE_URL} target="_blank" rel="noreferrer" className="btn-volt" style={{ padding: "11px 20px", fontSize: "13px" }}>
            Open Relay Bridge ↗
          </a>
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
}: {
  readonly label: string;
  readonly value: string;
  readonly note: string;
  readonly highlight?: boolean;
  readonly tone?: "default" | "up";
}): JSX.Element {
  const color = highlight ? "var(--volt)" : tone === "up" ? "var(--up)" : "var(--text)";

  return (
    <div
      className={highlight ? "glass-card-volt" : "glass-card"}
      style={{
        padding: "20px 22px",
        display: "grid",
        gap: "6px",
      }}
    >
      <span className="mono" style={{ fontSize: "10px", color: "var(--text-dim)", letterSpacing: "0.08em", fontWeight: 600 }}>
        {label}
      </span>
      <span className="kpi-value" style={{ fontSize: "clamp(1.35rem, 2.2vw, 1.75rem)", color, lineHeight: 1.15 }}>
        {value}
      </span>
      <span style={{ fontSize: "12px", color: "var(--text-dim)" }}>{note}</span>
    </div>
  );
}

function ContractCard({
  name,
  role,
  address,
  meta,
}: {
  readonly name: string;
  readonly role: string;
  readonly address: `0x${string}`;
  readonly meta: string;
}): JSX.Element {
  return (
    <div
      className="glass-card"
      style={{
        padding: "20px 22px",
        display: "grid",
        gap: "12px",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
        <span style={{ fontSize: "16px", fontWeight: 800, letterSpacing: "-0.02em", color: "var(--text)" }}>
          {name}
        </span>
        <span className="pill-up mono" style={{ fontSize: "10px" }}>
          <span className="live-dot-up" style={{ width: "6px", height: "6px" }} />
          VERIFIED LIVE
        </span>
      </div>

      <div style={{ fontSize: "13px", color: "var(--text-secondary)" }}>{role}</div>

      <div
        className="mono"
        style={{
          fontSize: "12px",
          color: "var(--volt-glow)",
          background: "rgba(5, 6, 7, 0.68)",
          border: "1px solid var(--border)",
          borderRadius: "10px",
          padding: "10px 12px",
          wordBreak: "break-all",
        }}
      >
        {address}
      </div>

      <div className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
        {meta}
      </div>
    </div>
  );
}
