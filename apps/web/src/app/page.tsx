import Link from "next/link";
import { RELAY_BRIDGE_URL } from "@sent/config";
import { getMarkets, getPrices } from "../lib/api.ts";
import { RewardsPreview } from "../components/RewardsPreview.tsx";
import { ExploreBoard } from "../components/ExploreBoard.tsx";
import type { JSX } from "react";

export const dynamic = "force-dynamic";

const MARQUEE_ITEMS: readonly { readonly label: string; readonly accent?: boolean }[] = [
  { label: "wNVDAx · NVIDIA Dividends", accent: true },
  { label: "wSPYx · S&P 500 Dividends", accent: true },
  { label: "EQTSLA · Tesla Dividends", accent: true },
  { label: "HYPE · Native Elysium Gas" },
  { label: "0 HYPE Launch Fee" },
  { label: "0.40% Flat Protocol Fee" },
  { label: "50% $SENT Buyback & Burn", accent: true },
  { label: "Permanent Uniswap V4 LP" },
  { label: "100% On-Chain 1h Streaming" },
] as const;

const FEATURES = [
  {
    id: "lp",
    eyebrow: "UNISWAP V4",
    title: "Direct V4 Permanent LP",
    body: "100% supply seeded on Uniswap V4 at block 1. Liquidity is permanently locked forever — zero migration gap, zero rugs.",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="4" y="11" width="16" height="10" rx="3" stroke="currentColor" strokeWidth="1.8" />
        <path d="M8 11V7.5a4 4 0 0 1 8 0V11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="12" cy="16" r="1.5" fill="currentColor" />
      </svg>
    ),
  },
  {
    id: "dividends",
    eyebrow: "STOCK RAILS",
    title: "100% On-Chain Stock Dividends",
    body: "Every trade streams real wNVDAx, wSPYx, EQTSLA, or HYPE directly to holders every hour via Elysium V4 pools.",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 17L9.5 11.5L13.5 15L20 7.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M15.5 7.5H20V12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: "flywheel",
    eyebrow: "DEFLATIONARY",
    title: "50 / 30 / 20 $SENT Flywheel",
    body: "Half of all protocol fees automatically buy back and permanently burn $SENT to 0xdead — powering nonstop deflation.",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 3.5C14.8 7 18 9.7 18 14a6 6 0 1 1-12 0c0-2.5 1.3-4.6 2.8-6.4.1 1.6 1 2.7 2.2 3.1C10.5 8.4 11.2 5.9 12 3.5Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
] as const;

export default async function HomePage(): Promise<JSX.Element> {
  const [markets, prices] = await Promise.all([
    getMarkets({ sort: "volume", limit: 100 }),
    getPrices(),
  ]);

  return (
    <div style={{ display: "grid", gap: "80px", paddingTop: "44px", paddingBottom: "32px" }}>
      {/* SECTION 1 — DRAMATIC ANIMATED SPLIT HERO */}
      <section className="hero-aura">
        <div className="container-wide">
          <div className="grid-hero">
            {/* Left Narrative — immediate crisp first paint */}
            <div style={{ display: "grid", gap: "26px", alignContent: "center" }}>
              <div>
                <span className="pill-volt" style={{ padding: "6px 14px", fontSize: "11px", letterSpacing: "0.08em" }}>
                  <span className="live-dot" />
                  KINETIQ ELYSIUM · UNISWAP V4 LAUNCHPAD
                </span>
              </div>

              <h1
                style={{
                  fontSize: "var(--text-hero)",
                  fontWeight: 800,
                  lineHeight: 1.04,
                  letterSpacing: "-0.035em",
                  color: "var(--text)",
                }}
              >
                Launch in <span className="text-shimmer">HYPE</span>.
                <br />
                Reward holders in <span className="text-shimmer">Real Stocks</span>.
              </h1>

              <p
                style={{
                  color: "var(--text-secondary)",
                  fontSize: "16px",
                  lineHeight: 1.65,
                  maxWidth: "560px",
                }}
              >
                Zero launch fee, permanently locked Uniswap V4 liquidity from block 1, unlocked creator fees, and 100%
                on-chain Stock Dividends.
              </p>

              {/* CTAs */}
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "14px", paddingTop: "2px" }}>
                <Link href="/create" className="btn-volt" style={{ padding: "14px 26px", fontSize: "15px" }}>
                  Launch Token — Free
                </Link>
                <Link href="/explore" className="btn-ghost" style={{ padding: "14px 24px", fontSize: "15px" }}>
                  Explore Markets
                </Link>
                <a
                  href={RELAY_BRIDGE_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-ghost"
                  style={{ padding: "14px 20px", fontSize: "15px" }}
                >
                  Bridge HYPE ↗
                </a>
              </div>

              {/* 3 Crisp Inline Highlight Chips */}
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: "10px",
                  paddingTop: "6px",
                }}
              >
                <HighlightChip label="0 HYPE Fee" />
                <HighlightChip label="Permanent LP Lock" />
                <HighlightChip label="50/30/20 $SENT Burn" />
              </div>
            </div>

            {/* Right Interactive Spotlight */}
            <div>
              <RewardsPreview mode="hero" />
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2 — CONTINUOUS ANIMATED ELYSIUM TICKER MARQUEE */}
      <section aria-label="Elysium highlights" className="marquee-wrap">
        <div className="marquee-track">
          {[0, 1].map((dup) => (
            <div
              key={dup}
              aria-hidden={dup === 1}
              style={{ display: "flex", alignItems: "center", gap: "16px", flexShrink: 0 }}
            >
              {MARQUEE_ITEMS.map((item) => (
                <span
                  key={`${dup}-${item.label}`}
                  className={item.accent ? "pill-stock mono" : "pill mono"}
                  style={{ padding: "6px 14px", fontSize: "12px" }}
                >
                  {item.accent && <span className="live-dot" style={{ width: "6px", height: "6px" }} />}
                  {item.label}
                </span>
              ))}
            </div>
          ))}
        </div>
      </section>

      {/* SECTION 3 — LIVE MARKETS */}
      <section className="container-wide anim-up anim-delay-1" style={{ display: "grid", gap: "24px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "12px" }}>
          <div style={{ display: "grid", gap: "6px" }}>
            <span className="eyebrow">DISCOVER ON ELYSIUM</span>
            <h2 className="section-title">Live Markets</h2>
          </div>
          <Link href="/explore" className="btn-subtle" style={{ padding: "9px 16px", fontSize: "13px" }}>
            View all →
          </Link>
        </div>

        {markets.length === 0 ? (
          <GenesisSpotlightCard />
        ) : (
          <ExploreBoard initialMarkets={markets} prices={prices} compact />
        )}
      </section>

      {/* SECTION 4 — 3 SCULPTURAL ANIMATED FEATURE CARDS */}
      <section className="container-wide" style={{ display: "grid", gap: "28px" }}>
        <div className="anim-up" style={{ display: "grid", gap: "8px", maxWidth: "560px" }}>
          <span className="eyebrow">BUILT FOR ELYSIUM</span>
          <h2 className="section-title">Everything a modern launchpad should be.</h2>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))",
            gap: "20px",
          }}
        >
          {FEATURES.map((feat, idx) => {
            const delayClass =
              idx === 0 ? "anim-delay-1" : idx === 1 ? "anim-delay-2" : "anim-delay-3";
            return (
              <div
                key={feat.id}
                className={`glass-card-interactive anim-up ${delayClass}`}
                style={{
                  padding: "28px",
                  display: "grid",
                  gap: "16px",
                  alignContent: "start",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div
                    style={{
                      width: "44px",
                      height: "44px",
                      borderRadius: "12px",
                      background: "rgba(198, 246, 0, 0.1)",
                      border: "1px solid rgba(198, 246, 0, 0.28)",
                      color: "var(--volt)",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {feat.icon}
                  </div>
                  <span className="eyebrow" style={{ fontSize: "10px", opacity: 0.85 }}>
                    {feat.eyebrow}
                  </span>
                </div>

                <h3 style={{ fontSize: "20px", fontWeight: 800, letterSpacing: "-0.025em", lineHeight: 1.2 }}>
                  {feat.title}
                </h3>

                <p style={{ fontSize: "14px", color: "var(--text-secondary)", lineHeight: 1.65 }}>
                  {feat.body}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 5 — CLEAN BOTTOM LAUNCH BANNER */}
      <section className="container-wide anim-up anim-delay-2">
        <div
          className="glass-card-volt card-beam"
          style={{
            padding: "40px 36px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "24px",
          }}
        >
          <div style={{ display: "grid", gap: "8px", maxWidth: "580px" }}>
            <span className="eyebrow">0 HYPE TO DEPLOY</span>
            <h2
              style={{
                fontSize: "clamp(1.6rem, 3vw, 2.35rem)",
                fontWeight: 800,
                letterSpacing: "-0.03em",
                lineHeight: 1.1,
                color: "var(--text)",
              }}
            >
              Ready to launch on <span className="text-shimmer">Elysium</span>?
            </h2>
            <p style={{ fontSize: "15px", color: "var(--text-secondary)", lineHeight: 1.6 }}>
              Deploy a permanent Uniswap V4 pool with live Stock Dividends in under a minute.
            </p>
          </div>

          <Link href="/create" className="btn-volt" style={{ padding: "15px 28px", fontSize: "15px" }}>
            Open Launch Studio →
          </Link>
        </div>
      </section>
    </div>
  );
}

function GenesisSpotlightCard(): JSX.Element {
  return (
    <div
      className="glass-card-volt card-beam"
      style={{
        padding: "32px",
        display: "grid",
        gap: "24px",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "24px",
        }}
      >
        <div style={{ display: "grid", gap: "12px", maxWidth: "640px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span className="pill-volt mono">
              <span className="live-dot" />
              OFFICIAL $SENT GENESIS POOL
            </span>
            <span className="pill mono" style={{ fontSize: "10px" }}>
              50 / 30 / 20 FLYWHEEL
            </span>
            <span className="pill-up mono" style={{ fontSize: "10px" }}>
              0 HYPE TO DEPLOY
            </span>
          </div>

          <h3
            style={{
              fontSize: "clamp(1.45rem, 2.6vw, 2rem)",
              fontWeight: 800,
              letterSpacing: "-0.025em",
              lineHeight: 1.12,
              color: "var(--text)",
            }}
          >
            Seed the First Live Pool on <span className="text-shimmer">Elysium</span>.
          </h3>

          <p style={{ fontSize: "14.5px", color: "var(--text-secondary)", lineHeight: 1.65 }}>
            Uniswap V4 pools on SENT launch with permanently locked liquidity from block 1, hourly on-chain
            Stock Dividends, and automatic 50/30/20 <strong style={{ color: "var(--volt)" }}>$SENT</strong>{" "}
            buyback-and-burn routing.
          </p>
        </div>

        <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "center" }}>
          <Link href="/create" className="btn-volt" style={{ padding: "13px 24px", fontSize: "14px" }}>
            Launch First Token →
          </Link>
          <Link href="/explore" className="btn-ghost" style={{ padding: "13px 20px", fontSize: "14px" }}>
            Browse Templates →
          </Link>
        </div>
      </div>
    </div>
  );
}

function HighlightChip({ label }: { readonly label: string }): JSX.Element {
  return (
    <span
      className="mono"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "7px",
        padding: "6px 12px",
        borderRadius: "999px",
        background: "rgba(255, 255, 255, 0.035)",
        border: "1px solid rgba(255, 255, 255, 0.09)",
        fontSize: "12px",
        fontWeight: 600,
        color: "var(--text-secondary)",
      }}
    >
      <span style={{ color: "var(--volt)", fontWeight: 800 }}>✓</span>
      {label}
    </span>
  );
}
