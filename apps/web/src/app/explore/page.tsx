import Link from "next/link";
import { getMarkets } from "../../lib/api.ts";
import { ExploreBoard } from "../../components/ExploreBoard.tsx";
import type { JSX } from "react";

export const dynamic = "force-dynamic";

export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; sort?: string }>;
}): Promise<JSX.Element> {
  const sp = await searchParams;
  const filter = sp.filter ?? "all";
  const sort = sp.sort ?? "volume";

  // Fetch the full indexed set so summary telemetry and instant client filter tabs stay exact.
  const markets = await getMarkets({ limit: 100 });

  const totalPools = markets.length;
  const graduatedCount = markets.filter((m) => m.graduated).length;
  const stockDividendCount = markets.filter((m) => m.holderBps > 0).length;

  return (
    <div style={{ display: "grid", gap: "32px", paddingTop: "36px" }}>
      {/* Institutional Header + Live Summary Stats */}
      <section className="hero-aura">
        <div className="container-wide" style={{ display: "grid", gap: "24px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "18px" }}>
            <div style={{ display: "grid", gap: "10px", maxWidth: "700px" }}>
              <div>
                <span className="pill-volt" style={{ padding: "5px 12px", fontSize: "10px", letterSpacing: "0.08em" }}>
                  <span className="live-dot" />
                  KINETIQ ELYSIUM 99901 · DIRECT-TO-POOL MARKETS
                </span>
              </div>
              <h1
                style={{
                  fontSize: "clamp(1.9rem, 3.6vw, 2.85rem)",
                  fontWeight: 800,
                  letterSpacing: "-0.03em",
                  lineHeight: 1.08,
                  color: "var(--text)",
                }}
              >
                Explore Elysium V4 Markets
              </h1>
              <p style={{ fontSize: "15px", color: "var(--text-secondary)", lineHeight: 1.6 }}>
                Every pool launches directly onto Uniswap V4 PoolManager with permanently locked liquidity, unlocked
                creator fees, and optional 1-hour streaming Stock Dividends.
              </p>
            </div>

            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <Link href="/flywheel" className="btn-ghost" style={{ padding: "11px 18px", fontSize: "13px" }}>
                $SENT Flywheel
              </Link>
              <Link href="/create" className="btn-volt" style={{ padding: "11px 20px", fontSize: "13px" }}>
                + Launch Token Free
              </Link>
            </div>
          </div>

          {/* Live Stats Summary Strip */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "14px",
            }}
          >
            <SummaryTile
              label="TOTAL INDEXED POOLS"
              value={totalPools.toLocaleString("en-US")}
              sub="Verified Elysium 99901 V4 pools"
            />
            <SummaryTile
              label="GRADUATED"
              value={graduatedCount.toLocaleString("en-US")}
              sub="Full-range permanent V4 LP"
              tone="up"
            />
            <SummaryTile
              label="STOCK DIVIDEND PAYERS"
              value={stockDividendCount.toLocaleString("en-US")}
              sub="Streaming wNVDAx · wSPYx · EQTSLA"
              accent
            />
          </div>
        </div>
      </section>

      {/* Full Interactive Market Board */}
      <section className="container-wide">
        <ExploreBoard initialMarkets={markets} initialFilter={filter} initialSort={sort} />
      </section>
    </div>
  );
}

function SummaryTile({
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
  const color = accent ? "var(--volt)" : tone === "up" ? "var(--up)" : "var(--text)";

  return (
    <div
      className={accent ? "glass-card-volt" : "glass-card"}
      style={{
        padding: "18px 20px",
        display: "grid",
        gap: "4px",
      }}
    >
      <span className="mono" style={{ fontSize: "10px", color: "var(--text-dim)", letterSpacing: "0.08em", fontWeight: 600 }}>
        {label}
      </span>
      <span className="kpi-value" style={{ fontSize: "26px", color, lineHeight: 1.15 }}>
        {value}
      </span>
      <span style={{ fontSize: "12px", color: "var(--text-dim)" }}>{sub}</span>
    </div>
  );
}
