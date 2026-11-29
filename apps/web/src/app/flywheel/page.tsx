import { formatUnits } from "viem";
import { RELAY_BRIDGE_URL } from "@sent/config";
import { getFlywheel } from "../../lib/api.ts";
import type { JSX } from "react";

export const dynamic = "force-dynamic";

export default async function FlywheelPage(): Promise<JSX.Element> {
  const fw = await getFlywheel();

  const fmt = (raw: string, dec = 18) =>
    Number(formatUnits(BigInt(raw || "0"), dec)).toLocaleString("en-US", { maximumFractionDigits: 4 });

  return (
    <div className="container-wide" style={{ paddingTop: "36px", display: "grid", gap: "24px", maxWidth: "960px" }}>
      <div>
        <div style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.08em", color: "var(--volt)" }}>
          OFFICIAL $SENT PROTOCOL FLYWHEEL · 50 / 30 / 20
        </div>
        <h1 style={{ margin: "6px 0", fontSize: "32px" }}>Every Swap on SENT Burns $SENT</h1>
        <p style={{ margin: 0, color: "var(--text-dim)", fontSize: "15px", lineHeight: 1.6 }}>
          Every trade across SENT collects a flat 0.40% protocol fee in quote currency: 50% buys back and permanently
          burns official $SENT to 0xdead, 30% powers growth &amp; marketing, and 20% funds Treasury. In addition, 100%
          of official $SENT&apos;s own creator vault fee buys back and burns $SENT.
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px" }}>
        <Box title="Total $SENT Burned" value={`${fmt(fw.totalSentBurned)} SENT`} note={`${fw.burnEvents} executed burns`} highlight />
        <Box title="50% Buyback Allocation" value={`${fmt(fw.totalBuybackQuote)} HYPE`} note="MEV-safe V4 buyback & burn" />
        <Box title="30% Marketing Allocation" value={`${fmt(fw.totalMarketingQuote)} HYPE`} note="Growth, KOLs & ecosystem" />
        <Box title="20% Treasury Allocation" value={`${fmt(fw.totalTreasuryQuote)} HYPE`} note="Core protocol runway" />
      </div>

      <div
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "14px",
          padding: "20px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div>
          <div style={{ fontWeight: 700, fontSize: "15px" }}>Need HYPE on Kinetiq Elysium (99901)?</div>
          <div style={{ fontSize: "13px", color: "var(--text-dim)" }}>Bridge native HYPE in seconds via Relay.</div>
        </div>
        <a
          href={RELAY_BRIDGE_URL}
          target="_blank"
          rel="noreferrer"
          style={{
            padding: "10px 18px",
            borderRadius: "8px",
            background: "var(--volt)",
            color: "#050607",
            fontWeight: 800,
            textDecoration: "none",
            fontSize: "13px",
          }}
        >
          Open Relay Bridge ↗
        </a>
      </div>
    </div>
  );
}

function Box({ title, value, note, highlight }: { title: string; value: string; note: string; highlight?: boolean }) {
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
      <div style={{ fontSize: "11px", color: "var(--text-dim)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
        {title}
      </div>
      <div style={{ fontSize: "22px", fontWeight: 800, color: highlight ? "var(--volt)" : "var(--text)" }}>{value}</div>
      <div style={{ fontSize: "12px", color: "var(--text-dim)" }}>{note}</div>
    </div>
  );
}
