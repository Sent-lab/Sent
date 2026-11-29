import Link from "next/link";
import { getMarkets } from "../../lib/api.ts";
import type { JSX } from "react";

export const dynamic = "force-dynamic";

export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; sort?: string }>;
}): Promise<JSX.Element> {
  const sp = await searchParams;
  const filter = (sp.filter ?? "all") as "all" | "new" | "graduated" | "stocks_dividend";
  const sort = (sp.sort ?? "new") as "new" | "volume";
  const markets = await getMarkets({ filter, sort, limit: 100 });

  const tabs = [
    { key: "all", label: "All Markets" },
    { key: "stocks_dividend", label: "Stocks Dividends ★" },
    { key: "graduated", label: "Graduated" },
  ] as const;

  return (
    <div className="container-wide" style={{ paddingTop: "32px", display: "grid", gap: "20px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "26px" }}>Explore Elysium Markets</h1>
          <div style={{ fontSize: "13px", color: "var(--text-dim)" }}>
            Direct-to-pool Uniswap V4 launches with permanently locked liquidity
          </div>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          {tabs.map((t) => {
            const active = filter === t.key;
            return (
              <Link
                key={t.key}
                href={`/explore?filter=${t.key}&sort=${sort}`}
                style={{
                  padding: "8px 14px",
                  borderRadius: "8px",
                  textDecoration: "none",
                  fontSize: "13px",
                  fontWeight: 700,
                  background: active ? "var(--volt)" : "var(--surface)",
                  color: active ? "#050607" : "var(--text)",
                  border: "1px solid var(--border-strong)",
                }}
              >
                {t.label}
              </Link>
            );
          })}
        </div>
      </div>

      <div
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "14px",
          overflowX: "auto",
        }}
      >
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--border)", color: "var(--text-dim)", textAlign: "left" }}>
              <th style={{ padding: "14px" }}>Token</th>
              <th style={{ padding: "14px" }}>Quote</th>
              <th style={{ padding: "14px" }}>Tax</th>
              <th style={{ padding: "14px" }}>Vault Split</th>
              <th style={{ padding: "14px" }}>Graduation</th>
              <th style={{ padding: "14px" }}>Swaps</th>
            </tr>
          </thead>
          <tbody>
            {markets.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ padding: "32px", textAlign: "center", color: "var(--text-dim)" }}>
                  No markets match this filter yet.
                </td>
              </tr>
            ) : (
              markets.map((m) => (
                <tr key={m.poolId} style={{ borderBottom: "1px solid var(--border)" }}>
                  <td style={{ padding: "14px" }}>
                    <Link href={`/t/${m.token}`} style={{ color: "var(--text)", textDecoration: "none", fontWeight: 700 }}>
                      ${m.symbol} <span style={{ color: "var(--text-dim)", fontWeight: 400 }}>{m.name}</span>
                    </Link>
                  </td>
                  <td style={{ padding: "14px" }}>{m.quoteSymbol}</td>
                  <td style={{ padding: "14px" }}>{(m.creatorFeePips / 10_000).toFixed(1)}%</td>
                  <td style={{ padding: "14px", fontSize: "12px" }}>
                    C:{m.creatorBps / 100}% · B:{m.buybackBurnBps / 100}% ·{" "}
                    <span style={{ color: m.holderBps > 0 ? "var(--volt)" : "var(--text-dim)" }}>
                      H:{m.holderBps / 100}% {m.holderBps > 0 ? `(${m.rewardSymbol})` : ""}
                    </span>
                  </td>
                  <td style={{ padding: "14px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <div style={{ width: "80px", height: "6px", background: "var(--bg)", borderRadius: "4px", overflow: "hidden" }}>
                        <div
                          style={{
                            width: `${Math.min(100, m.graduationProgressBps / 100)}%`,
                            height: "100%",
                            background: m.graduated ? "var(--up)" : "var(--volt)",
                          }}
                        />
                      </div>
                      <span style={{ fontSize: "12px", color: m.graduated ? "var(--up)" : "var(--text)" }}>
                        {m.graduated ? "Graduated" : `${(m.graduationProgressBps / 100).toFixed(0)}%`}
                      </span>
                    </div>
                  </td>
                  <td style={{ padding: "14px", fontVariantNumeric: "tabular-nums" }}>{m.swapCount}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
