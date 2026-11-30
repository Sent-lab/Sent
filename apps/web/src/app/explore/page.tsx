import Link from "next/link";
import type { Metadata } from "next";
import { getMarkets } from "../../lib/api.ts";
import { ExploreBoard } from "../../components/ExploreBoard.tsx";
import type { JSX } from "react";

export const metadata: Metadata = { title: "Markets" };
export const dynamic = "force-dynamic";

export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; sort?: string }>;
}): Promise<JSX.Element> {
  const sp = await searchParams;
  const filter = sp.filter ?? "all";
  const sort = sp.sort ?? "trending";

  const markets = await getMarkets({ limit: 100 });

  const totalPools = markets.length;
  const graduatedCount = markets.filter((m) => m.graduated).length;
  const stockRewardCount = markets.filter((m) => m.holderBps > 0).length;

  return (
    <div style={{ display: "grid", gap: "36px", paddingTop: "40px", paddingBottom: "32px" }}>
      {/* Clean Animated Header */}
      <section className="hero-aura">
        <div className="container-wide" style={{ display: "grid", gap: "28px" }}>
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
            <div style={{ display: "grid", gap: "12px", maxWidth: "660px" }}>
              <div>
                <span className="pill-volt" style={{ padding: "6px 13px", fontSize: "11px", letterSpacing: "0.08em" }}>
                  <span className="live-dot" />
                  KINETIQ ELYSIUM · LIVE MARKETS
                </span>
              </div>

              <h1
                style={{
                  fontSize: "clamp(2.1rem, 4vw, 3.1rem)",
                  fontWeight: 800,
                  letterSpacing: "-0.035em",
                  lineHeight: 1.06,
                  color: "var(--text)",
                }}
              >
                Explore <span className="text-shimmer">Elysium</span> Markets
              </h1>

              <p style={{ fontSize: "15px", color: "var(--text-secondary)", lineHeight: 1.6 }}>
                Discover permanently locked Uniswap V4 pools streaming real stock dividends and nonstop burns.
              </p>
            </div>

            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <Link href="/flywheel" className="btn-ghost" style={{ padding: "12px 18px", fontSize: "13px" }}>
                $SENT Flywheel
              </Link>
              <Link href="/create" className="btn-volt" style={{ padding: "12px 22px", fontSize: "13px" }}>
                Launch Token — Free
              </Link>
            </div>
          </div>

          {/* Compact Live Counters */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
              gap: "16px",
            }}
          >
            <CounterCard
              label="LIVE POOLS"
              value={totalPools.toLocaleString("en-US")}
              sub="Uniswap V4 · Elysium 99901"
              delayClass="anim-delay-1"
            />
            <CounterCard
              label="GRADUATED"
              value={graduatedCount.toLocaleString("en-US")}
              sub="Full-range permanent LP"
              tone="up"
              delayClass="anim-delay-2"
            />
            <CounterCard
              label="STOCK REWARDS"
              value={stockRewardCount.toLocaleString("en-US")}
              sub="Streaming wNVDAx · wSPYx · EQTSLA"
              tone="volt"
              delayClass="anim-delay-3"
            />
          </div>
        </div>
      </section>

      {/* Interactive Market Directory */}
      <section className="container-wide anim-up anim-delay-2">
        <ExploreBoard initialMarkets={markets} initialFilter={filter} initialSort={sort} />
      </section>
    </div>
  );
}

function CounterCard({
  label,
  value,
  sub,
  tone = "default",
  delayClass,
}: {
  readonly label: string;
  readonly value: string;
  readonly sub: string;
  readonly tone?: "default" | "volt" | "up";
  readonly delayClass: string;
}): JSX.Element {
  const color =
    tone === "volt" ? "var(--volt)" : tone === "up" ? "var(--up)" : "var(--text)";

  return (
    <div
      className={`${tone === "volt" ? "glass-card-volt" : "glass-card"} anim-up ${delayClass}`}
      style={{
        padding: "20px 22px",
        display: "grid",
        gap: "5px",
      }}
    >
      <span className="mono" style={{ fontSize: "10px", fontWeight: 700, letterSpacing: "0.08em", color: "var(--text-dim)" }}>
        {label}
      </span>
      <span className="kpi-value" style={{ fontSize: "28px", color, lineHeight: 1.15 }}>
        {value}
      </span>
      <span style={{ fontSize: "12px", color: "var(--text-dim)" }}>{sub}</span>
    </div>
  );
}
