import type { Metadata } from "next";
import Link from "next/link";
import { formatUnits } from "viem";
import {
  DEAD_ADDRESS,
  ELYSIUM_MAINNET_CHAIN_ID,
  SENT_DEPLOYMENTS,
} from "@sent/config";
import {
  formatUsdCompact,
  getConfig,
  getFlywheel,
  getPrices,
  resolveUsdPrice,
  type FlywheelQuoteView,
  type PriceSnapshot,
} from "../../lib/api.ts";
import {
  RewardsPreview,
  VerifiedContractGrid,
  type VerifiedContractItem,
} from "../../components/RewardsPreview.tsx";
import type { JSX } from "react";

export const metadata: Metadata = { title: "$SENT Flywheel" };
export const dynamic = "force-dynamic";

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

function summarizeFlywheelUsd(
  byQuote: readonly FlywheelQuoteView[] | undefined,
  prices: PriceSnapshot,
  field: "buybackQuote" | "marketingQuote" | "treasuryQuote",
): { readonly usd: number | null; readonly breakdown: string } {
  if (!byQuote || byQuote.length === 0) return { usd: 0, breakdown: "Multi-quote native accrual" };
  let totalUsd = 0;
  let pricedAny = false;
  let unpricedAny = false;
  const parts: string[] = [];
  for (const row of byQuote) {
    const raw = safeBigInt(row[field]);
    if (raw === 0n) continue;
    const qty = Number(formatUnits(raw, row.decimals));
    parts.push(`${qty.toLocaleString("en-US", { maximumFractionDigits: 3 })} ${row.symbol}`);
    const px = resolveUsdPrice(prices, row.quote, row.symbol);
    if (px !== null) {
      totalUsd += qty * px;
      pricedAny = true;
    } else {
      unpricedAny = true;
    }
  }
  if (parts.length === 0) return { usd: 0, breakdown: "Multi-quote native accrual" };
  return {
    usd: pricedAny && !unpricedAny ? totalUsd : null,
    breakdown: parts.join(" · "),
  };
}

export default async function FlywheelPage(): Promise<JSX.Element> {
  const [fw, config, prices] = await Promise.all([getFlywheel(), getConfig(), getPrices()]);

  const buybackAgg = summarizeFlywheelUsd(fw.byQuote, prices, "buybackQuote");
  const marketingAgg = summarizeFlywheelUsd(fw.byQuote, prices, "marketingQuote");
  const treasuryAgg = summarizeFlywheelUsd(fw.byQuote, prices, "treasuryQuote");

  const fallbackDep =
    SENT_DEPLOYMENTS[config.chainId] ?? SENT_DEPLOYMENTS[ELYSIUM_MAINNET_CHAIN_ID]!;
  const protocolFeeVault = config.contracts.protocolFeeVault ?? fallbackDep.protocolFeeVault;
  const sentHook = config.contracts.hook ?? fallbackDep.hook;
  const officialSentToken = fallbackDep.sentToken;

  const buybackPct = Math.round(fw.splitBps.buybackBurnSent / 100);
  const marketingPct = Math.round(fw.splitBps.marketing / 100);
  const treasuryPct = Math.round(fw.splitBps.treasury / 100);

  const protocolFeePctNum = config.protocol.protocolFeePips / 10_000;
  const protocolFeeLabel = protocolFeePctNum.toFixed(2);
  const buybackVolLabel = ((protocolFeePctNum * buybackPct) / 100).toFixed(2);
  const marketingVolLabel = ((protocolFeePctNum * marketingPct) / 100).toFixed(2);
  const treasuryVolLabel = ((protocolFeePctNum * treasuryPct) / 100).toFixed(2);

  const verifiedContracts: VerifiedContractItem[] = [
    ...(officialSentToken
      ? [{ label: "Official $SENT", role: "PROTOCOL TOKEN", address: officialSentToken }]
      : []),
    ...(protocolFeeVault
      ? [{ label: "ProtocolFeeVault", role: "FEE SPLITTER", address: protocolFeeVault }]
      : []),
    ...(sentHook
      ? [{ label: "SentHook", role: `V4 HOOK · ${protocolFeeLabel}%`, address: sentHook }]
      : []),
    { label: "Burn Sink", role: "PERMANENT 0xDEAD", address: DEAD_ADDRESS },
  ];

  return (
    <div style={{ display: "grid", gap: "52px", paddingTop: "40px", paddingBottom: "36px" }}>
      <style>{`
        .fw-desktop-svg { display: block; }
        .fw-mobile-flow { display: none; }
        @media (max-width: 767px) {
          .fw-desktop-svg { display: none; }
          .fw-mobile-flow { display: grid; }
        }
      `}</style>

      {/* SECTION 1 — HERO + 4 CLEAN KPI CARDS (Immediate First-Paint Readability) */}
      <section className="hero-aura">
        <div className="container-wide" style={{ display: "grid", gap: "30px" }}>
          <div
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
                <span
                  className="pill-volt"
                  style={{ padding: "6px 14px", fontSize: "11px", letterSpacing: "0.08em" }}
                >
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
                  {protocolFeeLabel}%
                </span>{" "}
                protocol fee on-chain —{" "}
                <strong style={{ color: "var(--volt)" }}>{buybackPct}%</strong> auto-buys and permanently
                burns $SENT to <span className="mono">0xdead</span>, {marketingPct}% fuels growth, and{" "}
                {treasuryPct}% strengthens treasury.
              </p>
            </div>

            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              {officialSentToken && (
                <Link
                  href={`/t/${officialSentToken}`}
                  className="btn-volt"
                  style={{ padding: "12px 22px", fontSize: "13px" }}
                >
                  Trade Official $SENT →
                </Link>
              )}
              <Link href="/explore" className="btn-ghost" style={{ padding: "12px 18px", fontSize: "13px" }}>
                Explore Markets
              </Link>
              <Link
                href="/create"
                className={officialSentToken ? "btn-ghost" : "btn-volt"}
                style={{ padding: "12px 22px", fontSize: "13px" }}
              >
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
            />
            <FlywheelKpi
              label={`${buybackPct}% BUYBACK · ACCRUED FEES`}
              value={
                buybackAgg.usd !== null
                  ? formatUsdCompact(buybackAgg.usd) ?? "$0"
                  : buybackAgg.breakdown
              }
              note={
                buybackAgg.usd !== null && fw.byQuote && fw.byQuote.length > 0
                  ? buybackAgg.breakdown
                  : "Auto-swapped & burned · multi-quote"
              }
              tone="up"
            />
            <FlywheelKpi
              label={`${marketingPct}% MARKETING · ACCRUED FEES`}
              value={
                marketingAgg.usd !== null
                  ? formatUsdCompact(marketingAgg.usd) ?? "$0"
                  : marketingAgg.breakdown
              }
              note={
                marketingAgg.usd !== null && fw.byQuote && fw.byQuote.length > 0
                  ? marketingAgg.breakdown
                  : "Listings & growth · multi-quote"
              }
            />
            <FlywheelKpi
              label={`${treasuryPct}% TREASURY · ACCRUED FEES`}
              value={
                treasuryAgg.usd !== null
                  ? formatUsdCompact(treasuryAgg.usd) ?? "$0"
                  : treasuryAgg.breakdown
              }
              note={
                treasuryAgg.usd !== null && fw.byQuote && fw.byQuote.length > 0
                  ? treasuryAgg.breakdown
                  : "Audits & infra · multi-quote"
              }
            />
          </div>
        </div>
      </section>

      {/* SECTION 2 — ANIMATED MONEY-FLOW DIAGRAM (Desktop SVG + Mobile Vertical Flow) */}
      <section className="container-wide" style={{ display: "grid", gap: "18px" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <div style={{ display: "grid", gap: "6px" }}>
            <span className="eyebrow">LIVE ON-CHAIN ROUTING</span>
            <h2 className="section-title">
              {buybackPct} / {marketingPct} / {treasuryPct} Burn Architecture
            </h2>
          </div>
          <span className="pill-up mono" style={{ fontSize: "10px" }}>
            <span className="live-dot-up" style={{ width: "6px", height: "6px" }} />
            ATOMIC V4 HOOK FLOW
          </span>
        </div>

        {/* Desktop Wide SVG Diagram (>= 768px) */}
        <div className="glass-card fw-desktop-svg" style={{ padding: "26px" }}>
          <svg
            viewBox="0 0 1040 310"
            role="img"
            aria-label={`Animated SENT flywheel diagram showing Elysium V4 swaps flowing through SentHook ${protocolFeeLabel}% and ProtocolFeeVault into ${buybackPct}% Burn $SENT, ${marketingPct}% Marketing, and ${treasuryPct}% Treasury`}
            style={{ width: "100%", height: "auto", display: "block" }}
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
              <marker
                id="arrowVolt"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#C6F600" />
              </marker>
              <marker
                id="arrowEmerald"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#34D399" />
              </marker>
              <marker
                id="arrowSlate"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#94A3B8" />
              </marker>
            </defs>

            {/* Soft ambient rails (base guides) — zero card overlaps */}
            <g fill="none" opacity="0.22">
              <path d="M 218 142 L 274 142" stroke="#C6F600" strokeWidth="2.4" />
              <path d="M 468 142 L 524 142" stroke="#C6F600" strokeWidth="2.4" />
              <path d="M 718 118 C 750 118, 750 44, 800 44" stroke="#C6F600" strokeWidth="2.8" />
              <path d="M 718 144 L 800 144" stroke="#34D399" strokeWidth="2.2" />
              <path d="M 718 166 C 750 166, 750 230, 800 230" stroke="#94A3B8" strokeWidth="2.2" />
              <path
                d="M 372 266 L 754 266 Q 768 266, 768 252 L 768 88 Q 768 74, 782 74 L 800 74"
                stroke="#C6F600"
                strokeWidth="1.6"
              />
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
              d="M 718 118 C 750 118, 750 44, 800 44"
              fill="none"
              stroke="#C6F600"
              strokeWidth="3"
              className="flow-dash"
              filter="url(#voltGlow)"
              markerEnd="url(#arrowVolt)"
            />
            <path
              d="M 718 144 L 800 144"
              fill="none"
              stroke="#34D399"
              strokeWidth="2.4"
              className="flow-dash"
              markerEnd="url(#arrowEmerald)"
            />
            <path
              d="M 718 166 C 750 166, 750 230, 800 230"
              fill="none"
              stroke="#94A3B8"
              strokeWidth="2.2"
              className="flow-dash"
              markerEnd="url(#arrowSlate)"
            />
            {/* Dual-Burn Boost routes cleanly along x=768 outside Marketing & Treasury into left edge of Burn $SENT */}
            <path
              d="M 372 266 L 754 266 Q 768 266, 768 252 L 768 88 Q 768 74, 782 74 L 800 74"
              fill="none"
              stroke="#C6F600"
              strokeWidth="2"
              className="flow-dash"
              opacity="0.82"
              markerEnd="url(#arrowVolt)"
            />

            {/* NODE 1: Elysium V4 Swaps */}
            <g transform="translate(18, 92)">
              <rect
                width="200"
                height="100"
                rx="16"
                fill="url(#darkNodeFill)"
                stroke="rgba(255,255,255,0.14)"
                strokeWidth="1.2"
              />
              <text
                x="18"
                y="28"
                fill="#8B96A6"
                fontSize="10"
                fontFamily="var(--font-mono)"
                fontWeight="700"
                letterSpacing="1"
              >
                01 · VOLUME
              </text>
              <text x="18" y="56" fill="#F5F7FA" fontSize="15.5" fontFamily="var(--font-sans)" fontWeight="800">
                Elysium V4 Swaps
              </text>
              <text x="18" y="78" fill="#C8D0DC" fontSize="11.5" fontFamily="var(--font-mono)">
                Every SENT Pool
              </text>
            </g>

            {/* NODE 2: SentHook */}
            <g transform="translate(278, 92)">
              <rect
                width="190"
                height="100"
                rx="16"
                fill="url(#darkNodeFill)"
                stroke="rgba(198,246,0,0.42)"
                strokeWidth="1.4"
              />
              <text
                x="18"
                y="28"
                fill="#C6F600"
                fontSize="10"
                fontFamily="var(--font-mono)"
                fontWeight="700"
                letterSpacing="1"
              >
                02 · V4 HOOK
              </text>
              <text x="18" y="56" fill="#F5F7FA" fontSize="15.5" fontFamily="var(--font-sans)" fontWeight="800">
                SentHook {protocolFeeLabel}%
              </text>
              <text x="18" y="78" fill="#8B96A6" fontSize="11" fontFamily="var(--font-mono)">
                Flat Protocol Capture
              </text>
            </g>

            {/* NODE 3: ProtocolFeeVault */}
            <g transform="translate(528, 92)">
              <rect
                width="190"
                height="100"
                rx="16"
                fill="url(#darkNodeFill)"
                stroke="rgba(255,255,255,0.18)"
                strokeWidth="1.3"
              />
              <text
                x="18"
                y="28"
                fill="#C6F600"
                fontSize="10"
                fontFamily="var(--font-mono)"
                fontWeight="700"
                letterSpacing="1"
              >
                03 · SPLITTER
              </text>
              <text x="18" y="56" fill="#F5F7FA" fontSize="15.5" fontFamily="var(--font-sans)" fontWeight="800">
                ProtocolFeeVault
              </text>
              <text x="18" y="78" fill="#8B96A6" fontSize="11" fontFamily="var(--font-mono)">
                On-Chain {buybackPct} / {marketingPct} / {treasuryPct}
              </text>
            </g>

            {/* OUTPUT 1: Burn $SENT */}
            <g transform="translate(804, 14)">
              <rect
                width="220"
                height="80"
                rx="16"
                fill="url(#voltCardFill)"
                stroke="#C6F600"
                strokeWidth="1.6"
              />
              <text
                x="18"
                y="25"
                fill="#C6F600"
                fontSize="10.5"
                fontFamily="var(--font-mono)"
                fontWeight="700"
                letterSpacing="0.8"
              >
                {buybackPct}% · PERMANENT BURN
              </text>
              <text x="18" y="49" fill="#F5F7FA" fontSize="15" fontFamily="var(--font-sans)" fontWeight="800">
                Burn $SENT
              </text>
              <text x="18" y="68" fill="#E8FF78" fontSize="11" fontFamily="var(--font-mono)">
                → 0xdead ({buybackVolLabel}% Vol)
              </text>
            </g>

            {/* OUTPUT 2: Marketing */}
            <g transform="translate(804, 108)">
              <rect
                width="220"
                height="72"
                rx="16"
                fill="url(#darkNodeFill)"
                stroke="rgba(52,211,153,0.42)"
                strokeWidth="1.2"
              />
              <text
                x="18"
                y="25"
                fill="#34D399"
                fontSize="10.5"
                fontFamily="var(--font-mono)"
                fontWeight="700"
                letterSpacing="0.8"
              >
                {marketingPct}% · GROWTH
              </text>
              <text x="18" y="48" fill="#F5F7FA" fontSize="14.5" fontFamily="var(--font-sans)" fontWeight="700">
                Marketing
              </text>
              <text x="18" y="64" fill="#8B96A6" fontSize="10.5" fontFamily="var(--font-mono)">
                {marketingVolLabel}% of Volume
              </text>
            </g>

            {/* OUTPUT 3: Treasury */}
            <g transform="translate(804, 194)">
              <rect
                width="220"
                height="72"
                rx="16"
                fill="url(#darkNodeFill)"
                stroke="rgba(148,163,184,0.34)"
                strokeWidth="1.2"
              />
              <text
                x="18"
                y="25"
                fill="#CBD5E1"
                fontSize="10.5"
                fontFamily="var(--font-mono)"
                fontWeight="700"
                letterSpacing="0.8"
              >
                {treasuryPct}% · RESERVES
              </text>
              <text x="18" y="48" fill="#F5F7FA" fontSize="14.5" fontFamily="var(--font-sans)" fontWeight="700">
                Treasury
              </text>
              <text x="18" y="64" fill="#8B96A6" fontSize="10.5" fontFamily="var(--font-mono)">
                {treasuryVolLabel}% of Volume
              </text>
            </g>

            {/* Secondary Dual-Burn Engine Pill */}
            <g transform="translate(18, 242)">
              <rect
                width="354"
                height="48"
                rx="12"
                fill="rgba(198,246,0,0.08)"
                stroke="rgba(198,246,0,0.34)"
                strokeWidth="1.1"
              />
              <text
                x="16"
                y="21"
                fill="#C6F600"
                fontSize="10"
                fontFamily="var(--font-mono)"
                fontWeight="700"
                letterSpacing="0.8"
              >
                DUAL-BURN BOOST · $SENT VAULT
              </text>
              <text x="16" y="38" fill="#E8FF78" fontSize="11.5" fontFamily="var(--font-mono)">
                100% of $SENT&apos;s own vault fees → Burn $SENT
              </text>
            </g>
          </svg>
        </div>

        {/* Mobile Vertical Money-Flow Diagram (< 768px) */}
        <div
          className="glass-card fw-mobile-flow"
          style={{ padding: "18px", gap: "0px" }}
          aria-label={`SENT flywheel vertical flow showing ${buybackPct}% Burn $SENT, ${marketingPct}% Marketing, and ${treasuryPct}% Treasury`}
        >
          <MobileFlowNode
            step="01 · VOLUME"
            title="Elysium V4 Swaps"
            sub="Every SENT Pool"
          />
          <MobileFlowArrow />
          <MobileFlowNode
            step="02 · V4 HOOK"
            title={`SentHook ${protocolFeeLabel}%`}
            sub="Flat Protocol Capture"
            accent="volt"
          />
          <MobileFlowArrow />
          <MobileFlowNode
            step="03 · SPLITTER"
            title="ProtocolFeeVault"
            sub={`On-Chain ${buybackPct} / ${marketingPct} / ${treasuryPct}`}
          />
          <MobileFlowArrow />

          <div style={{ display: "grid", gap: "10px" }}>
            <div
              style={{
                background:
                  "linear-gradient(135deg, rgba(198, 246, 0, 0.16) 0%, rgba(11, 14, 18, 0.96) 100%)",
                border: "1px solid var(--volt)",
                borderRadius: "14px",
                padding: "14px 16px",
                display: "grid",
                gap: "4px",
              }}
            >
              <span className="mono" style={{ fontSize: "10px", fontWeight: 700, color: "var(--volt)", letterSpacing: "0.08em" }}>
                {buybackPct}% · PERMANENT BURN
              </span>
              <span style={{ fontSize: "16px", fontWeight: 800, color: "var(--text)" }}>
                Burn $SENT
              </span>
              <span className="mono" style={{ fontSize: "11px", color: "var(--volt-glow)" }}>
                → 0xdead ({buybackVolLabel}% of Volume)
              </span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <div
                style={{
                  background: "rgba(10, 13, 17, 0.92)",
                  border: "1px solid rgba(52, 211, 153, 0.38)",
                  borderRadius: "14px",
                  padding: "12px 14px",
                  display: "grid",
                  gap: "3px",
                }}
              >
                <span className="mono" style={{ fontSize: "10px", fontWeight: 700, color: "var(--up)", letterSpacing: "0.06em" }}>
                  {marketingPct}% · GROWTH
                </span>
                <span style={{ fontSize: "14px", fontWeight: 700, color: "var(--text)" }}>
                  Marketing
                </span>
                <span className="mono" style={{ fontSize: "10.5px", color: "var(--text-dim)" }}>
                  {marketingVolLabel}% Vol
                </span>
              </div>

              <div
                style={{
                  background: "rgba(10, 13, 17, 0.92)",
                  border: "1px solid rgba(148, 163, 184, 0.3)",
                  borderRadius: "14px",
                  padding: "12px 14px",
                  display: "grid",
                  gap: "3px",
                }}
              >
                <span className="mono" style={{ fontSize: "10px", fontWeight: 700, color: "#CBD5E1", letterSpacing: "0.06em" }}>
                  {treasuryPct}% · RESERVES
                </span>
                <span style={{ fontSize: "14px", fontWeight: 700, color: "var(--text)" }}>
                  Treasury
                </span>
                <span className="mono" style={{ fontSize: "10.5px", color: "var(--text-dim)" }}>
                  {treasuryVolLabel}% Vol
                </span>
              </div>
            </div>

            <div
              style={{
                marginTop: "4px",
                background: "rgba(198, 246, 0, 0.08)",
                border: "1px solid rgba(198, 246, 0, 0.32)",
                borderRadius: "12px",
                padding: "12px 14px",
                display: "grid",
                gap: "3px",
              }}
            >
              <span className="mono" style={{ fontSize: "10px", fontWeight: 700, color: "var(--volt)", letterSpacing: "0.08em" }}>
                DUAL-BURN BOOST · $SENT VAULT
              </span>
              <span className="mono" style={{ fontSize: "11.5px", color: "var(--volt-glow)" }}>
                100% of $SENT&apos;s own vault fees → Burn $SENT
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3 — INTERACTIVE FLYWHEEL BURN PREVIEW */}
      <section className="container-wide anim-up anim-delay-1">
        <RewardsPreview
          mode="flywheel"
          splitBps={fw.splitBps}
          protocolFeePips={config.protocol.protocolFeePips}
        />
      </section>

      {/* SECTION 4 — VERIFIED INTERACTIVE CONTRACT GRID + BRIDGE */}
      <section className="container-wide anim-up anim-delay-2" style={{ display: "grid", gap: "18px" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <span className="eyebrow">VERIFIED CONTRACTS · ELYSIUM {config.chainId}</span>
          <a href={config.bridgeUrl} target="_blank" rel="noreferrer" className="btn-subtle">
            Bridge HYPE via Relay ↗
          </a>
        </div>

        <VerifiedContractGrid items={verifiedContracts} />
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
      className={highlight ? "glass-card-volt card-beam" : "glass-card"}
      style={{
        padding: "22px 24px",
        display: "grid",
        gap: "6px",
      }}
    >
      <span
        className="mono"
        style={{ fontSize: "10px", color: "var(--text-dim)", letterSpacing: "0.08em", fontWeight: 700 }}
      >
        {label}
      </span>
      <span className="kpi-value" style={{ fontSize: "clamp(1.35rem, 2.2vw, 1.8rem)", color, lineHeight: 1.15 }}>
        {value}
      </span>
      <span style={{ fontSize: "12px", color: "var(--text-dim)" }}>{note}</span>
    </div>
  );
}

function MobileFlowNode({
  step,
  title,
  sub,
  accent = "default",
}: {
  readonly step: string;
  readonly title: string;
  readonly sub: string;
  readonly accent?: "default" | "volt";
}): JSX.Element {
  return (
    <div
      style={{
        background: "linear-gradient(180deg, #141920 0%, #0A0D11 100%)",
        border: accent === "volt" ? "1px solid rgba(198, 246, 0, 0.42)" : "1px solid rgba(255, 255, 255, 0.14)",
        borderRadius: "14px",
        padding: "14px 16px",
        display: "grid",
        gap: "3px",
      }}
    >
      <span
        className="mono"
        style={{
          fontSize: "10px",
          fontWeight: 700,
          letterSpacing: "0.08em",
          color: accent === "volt" ? "var(--volt)" : "var(--text-dim)",
        }}
      >
        {step}
      </span>
      <span style={{ fontSize: "15.5px", fontWeight: 800, color: "var(--text)" }}>{title}</span>
      <span className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
        {sub}
      </span>
    </div>
  );
}

function MobileFlowArrow(): JSX.Element {
  return (
    <div style={{ display: "flex", justifyContent: "center", paddingBlock: "2px" }} aria-hidden="true">
      <svg viewBox="0 0 24 30" style={{ width: "24px", height: "30px", display: "block" }}>
        <line
          x1="12"
          y1="2"
          x2="12"
          y2="22"
          stroke="#C6F600"
          strokeWidth="2.2"
          className="flow-dash"
        />
        <path d="M 7 19 L 12 27 L 17 19 Z" fill="#C6F600" />
      </svg>
    </div>
  );
}
