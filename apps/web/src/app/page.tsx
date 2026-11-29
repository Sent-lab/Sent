import Link from "next/link";
import { formatUnits } from "viem";
import { RELAY_BRIDGE_URL } from "@sent/config";
import { getFlywheel, getMarkets } from "../lib/api.ts";
import type { JSX } from "react";

export const dynamic = "force-dynamic";

export default async function HomePage(): Promise<JSX.Element> {
  const [markets, flywheel] = await Promise.all([
    getMarkets({ sort: "volume", limit: 6 }),
    getFlywheel(),
  ]);

  const burnedSent = Number(formatUnits(BigInt(flywheel.totalSentBurned || "0"), 18)).toLocaleString("en-US", {
    maximumFractionDigits: 0,
  });

  return (
    <div className="container-wide" style={{ paddingTop: "48px", display: "grid", gap: "40px" }}>
      <section style={{ display: "grid", gap: "20px", maxWidth: "820px" }}>
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            fontSize: "12px",
            fontWeight: 700,
            letterSpacing: "0.08em",
            color: "var(--volt)",
          }}
        >
          KINETIQ ELYSIUM (99901) · UNISWAP V4 DIRECT-TO-POOL · 0 HYPE LAUNCH FEE
        </div>

        <h1 style={{ fontSize: "clamp(2.25rem, 6vw, 4.25rem)", lineHeight: 1.05, margin: 0, letterSpacing: "-0.03em" }}>
          Launch memes in <span style={{ color: "var(--volt)" }}>HYPE</span>. Pay holders real{" "}
          <span style={{ color: "var(--volt)" }}>Stocks</span>.
        </h1>

        <p style={{ color: "var(--text-dim)", fontSize: "16px", lineHeight: 1.6, margin: 0, maxWidth: "660px" }}>
          Permanent single-sided Uniswap V4 liquidity from block 1, unlocked creator fees, customizable anti-sniper
          decay, and 100% on-chain streaming dividends in wNVDAx, wSPYx, EQTSLA, or HYPE. Powered by the 50/30/20
          official $SENT Buyback &amp; Burn flywheel.
        </p>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", paddingTop: "6px" }}>
          <Link
            href="/create"
            style={{
              padding: "13px 24px",
              borderRadius: "10px",
              background: "var(--volt)",
              color: "#050607",
              fontWeight: 800,
              textDecoration: "none",
              fontSize: "14px",
            }}
          >
            Launch Token (Free)
          </Link>
          <Link
            href="/explore"
            style={{
              padding: "13px 24px",
              borderRadius: "10px",
              border: "1px solid var(--border-strong)",
              background: "var(--surface)",
              color: "var(--text)",
              fontWeight: 700,
              textDecoration: "none",
              fontSize: "14px",
            }}
          >
            Explore Markets
          </Link>
          <a
            href={RELAY_BRIDGE_URL}
            target="_blank"
            rel="noreferrer"
            style={{
              padding: "13px 20px",
              borderRadius: "10px",
              border: "1px solid var(--border)",
              color: "var(--text-dim)",
              fontWeight: 600,
              textDecoration: "none",
              fontSize: "14px",
            }}
          >
            Bridge HYPE to Elysium ↗
          </a>
        </div>
      </section>

      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px" }}>
        <StatCard label="Protocol Fee" value="0.40%" sub="Parity with Elysium V4 leaders" />
        <StatCard label="$SENT Flywheel Split" value="50 / 30 / 20" sub="Burn $SENT · Marketing · Treasury" accent />
        <StatCard label="Total $SENT Burned" value={`${burnedSent} SENT`} sub={`${flywheel.burnEvents} protocol burns`} />
        <StatCard label="On-Chain Stock Rewards" value="wNVDAx · wSPYx · EQTSLA" sub="Live 1-hop V4 auto-swaps" />
      </section>

      <section style={{ display: "grid", gap: "16px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0, fontSize: "20px" }}>Live Elysium Markets</h2>
          <Link href="/explore" style={{ color: "var(--volt)", fontSize: "13px", textDecoration: "none", fontWeight: 600 }}>
            View all →
          </Link>
        </div>

        {markets.length === 0 ? (
          <div
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: "14px",
              padding: "32px",
              textAlign: "center",
              color: "var(--text-dim)",
            }}
          >
            No launches indexed yet on Elysium (99901). Be the first in{" "}
            <Link href="/create" style={{ color: "var(--volt)" }}>
              Launch Studio
            </Link>
            .
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: "14px" }}>
            {markets.map((m) => (
              <Link
                key={m.poolId}
                href={`/t/${m.token}`}
                style={{
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  borderRadius: "14px",
                  padding: "16px",
                  textDecoration: "none",
                  color: "var(--text)",
                  display: "grid",
                  gap: "10px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: "16px" }}>${m.symbol}</div>
                    <div style={{ fontSize: "12px", color: "var(--text-dim)" }}>{m.name}</div>
                  </div>
                  <span
                    style={{
                      fontSize: "11px",
                      fontWeight: 700,
                      padding: "3px 8px",
                      borderRadius: "999px",
                      background: m.graduated ? "rgba(52,211,153,0.15)" : "rgba(198,246,0,0.12)",
                      color: m.graduated ? "var(--up)" : "var(--volt)",
                    }}
                  >
                    {m.graduated ? "GRADUATED" : `${(m.graduationProgressBps / 100).toFixed(1)}%`}
                  </span>
                </div>
                <div style={{ fontSize: "12px", color: "var(--text-dim)", display: "flex", justifyContent: "space-between" }}>
                  <span>Pair: {m.quoteSymbol}</span>
                  <span>Tax: {(m.creatorFeePips / 10_000).toFixed(1)}%</span>
                  {m.holderBps > 0 && <span style={{ color: "var(--volt)" }}>Pays {m.rewardSymbol}</span>}
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function StatCard({ label, value, sub, accent }: { label: string; value: string; sub: string; accent?: boolean }) {
  return (
    <div
      style={{
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: "14px",
        padding: "18px",
        display: "grid",
        gap: "4px",
      }}
    >
      <div style={{ fontSize: "11px", color: "var(--text-dim)", letterSpacing: "0.06em", textTransform: "uppercase" }}>
        {label}
      </div>
      <div style={{ fontSize: "20px", fontWeight: 800, color: accent ? "var(--volt)" : "var(--text)" }}>{value}</div>
      <div style={{ fontSize: "12px", color: "var(--text-dim)" }}>{sub}</div>
    </div>
  );
}
