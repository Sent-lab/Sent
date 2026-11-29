import Link from "next/link";
import { formatUnits } from "viem";
import { getConfig, getMarket, getSwaps } from "../../../lib/api.ts";
import { truncateAddress } from "../../../lib/format.ts";
import { SwapPanelV4 } from "../../../components/SwapPanelV4.tsx";
import { DividendClaimCard } from "../../../components/DividendClaimCard.tsx";
import type { JSX } from "react";

export const dynamic = "force-dynamic";

export default async function TokenTerminalPage({
  params,
}: {
  params: Promise<{ address: string }>;
}): Promise<JSX.Element> {
  const { address } = await params;
  const [config, market] = await Promise.all([getConfig(), getMarket(address)]);

  if (!market) {
    return (
      <div className="container-wide" style={{ paddingTop: "64px", textAlign: "center" }}>
        <h1>Market not found</h1>
        <p style={{ color: "var(--text-dim)" }}>No Elysium V4 pool indexed for {address}.</p>
        <Link href="/explore" style={{ color: "var(--volt)" }}>
          Back to Explore →
        </Link>
      </div>
    );
  }

  const swaps = await getSwaps(market.poolId, 40);
  const burned = Number(formatUnits(BigInt(market.totalBurned || "0"), 18)).toLocaleString("en-US", {
    maximumFractionDigits: 0,
  });

  return (
    <div className="container-wide" style={{ paddingTop: "28px", display: "grid", gap: "20px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <div style={{ fontSize: "12px", color: "var(--volt)", fontWeight: 700 }}>
            {market.quoteSymbol} PAIR · UNISWAP V4 PERMANENT LP · {market.graduated ? "GRADUATED" : `${(market.graduationProgressBps / 100).toFixed(1)}% TO GRADUATION`}
          </div>
          <h1 style={{ margin: "4px 0", fontSize: "30px" }}>
            ${market.symbol} <span style={{ color: "var(--text-dim)", fontWeight: 400, fontSize: "18px" }}>{market.name}</span>
          </h1>
          <div style={{ fontSize: "12px", color: "var(--text-dim)" }}>
            Token: {truncateAddress(market.token)} · Creator: {truncateAddress(market.creator)}
          </div>
        </div>
        <div style={{ display: "flex", gap: "18px", fontVariantNumeric: "tabular-nums" }}>
          <div>
            <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>Market Cap ({market.quoteSymbol})</div>
            <div style={{ fontSize: "20px", fontWeight: 800 }}>{market.marketCapQuote.toFixed(2)} {market.quoteSymbol}</div>
          </div>
          <div>
            <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>Burned to 0xdead</div>
            <div style={{ fontSize: "20px", fontWeight: 800, color: "var(--volt)" }}>{burned}</div>
          </div>
        </div>
      </div>

      <div style={{ height: "8px", background: "var(--surface)", borderRadius: "999px", overflow: "hidden", border: "1px solid var(--border)" }}>
        <div
          style={{
            width: `${Math.min(100, market.graduationProgressBps / 100)}%`,
            height: "100%",
            background: market.graduated ? "var(--up)" : "var(--volt)",
          }}
        />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.6fr) minmax(320px, 1fr)", gap: "20px", alignItems: "start" }}>
        <div
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "14px",
            padding: "18px",
            display: "grid",
            gap: "12px",
          }}
        >
          <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--text-dim)", letterSpacing: "0.06em" }}>
            RECENT V4 SWAPS ({swaps.length})
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
            <thead>
              <tr style={{ color: "var(--text-dim)", borderBottom: "1px solid var(--border)", textAlign: "left" }}>
                <th style={{ padding: "8px 4px" }}>Side</th>
                <th style={{ padding: "8px 4px" }}>{market.quoteSymbol}</th>
                <th style={{ padding: "8px 4px" }}>{market.symbol}</th>
                <th style={{ padding: "8px 4px" }}>Trader</th>
              </tr>
            </thead>
            <tbody>
              {swaps.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ padding: "24px", textAlign: "center", color: "var(--text-dim)" }}>
                    No swaps recorded yet.
                  </td>
                </tr>
              ) : (
                swaps.map((s) => (
                  <tr key={`${s.blockNumber}-${s.logIndex}`} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "8px 4px", fontWeight: 700, color: s.side === "BUY" ? "var(--up)" : "var(--down)" }}>
                      {s.side}
                    </td>
                    <td style={{ padding: "8px 4px", fontVariantNumeric: "tabular-nums" }}>
                      {Number(formatUnits(BigInt(s.quoteAmount), market.quoteDecimals)).toFixed(4)}
                    </td>
                    <td style={{ padding: "8px 4px", fontVariantNumeric: "tabular-nums" }}>
                      {Number(formatUnits(BigInt(s.tokenAmount), 18)).toLocaleString("en-US", { maximumFractionDigits: 0 })}
                    </td>
                    <td style={{ padding: "8px 4px", color: "var(--text-dim)" }}>{truncateAddress(s.sender)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div style={{ display: "grid", gap: "16px" }}>
          <SwapPanelV4 market={market} config={config} />
          <DividendClaimCard market={market} config={config} />
        </div>
      </div>
    </div>
  );
}
