import type { Metadata } from "next";
import Link from "next/link";
import type { JSX } from "react";
import { getCandles, getConfig, getMarket, getSwaps } from "../../../lib/api.ts";
import { TerminalWorkspace } from "../../../components/TerminalWorkspace.tsx";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ address: string }>;
}): Promise<Metadata> {
  const { address } = await params;
  const market = await getMarket(address);
  return { title: market ? `$${market.symbol} (${market.name})` : "Token Terminal" };
}

export default async function TokenTerminalPage({
  params,
}: {
  params: Promise<{ address: string }>;
}): Promise<JSX.Element> {
  const { address } = await params;
  const [config, market] = await Promise.all([getConfig(), getMarket(address)]);

  if (!market) {
    return (
      <div data-mode="trading">
        <div className="container-wide" style={{ paddingTop: "72px", paddingBottom: "72px", display: "grid", placeItems: "center" }}>
          <div className="glass-card" style={{ maxWidth: "480px", width: "100%", padding: "32px", textAlign: "center", display: "grid", gap: "14px" }}>
            <span className="eyebrow">ELYSIUM {config.chainId} · MARKET NOT FOUND</span>
            <h1 className="section-title">No Uniswap V4 Pool Indexed</h1>
            <p className="mono" style={{ color: "var(--text-dim)", fontSize: "12.5px", wordBreak: "break-all" }}>
              {address}
            </p>
            <div style={{ display: "flex", justifyContent: "center", gap: "10px", paddingTop: "6px" }}>
              <Link href="/explore" className="btn-volt">
                Back to Explore →
              </Link>
              <Link href="/create" className="btn-ghost">
                Launch Token
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const [swaps, candles] = await Promise.all([
    getSwaps(market.poolId, 50),
    getCandles(market.poolId, 300, 200),
  ]);

  return (
    <div data-mode="trading">
      <TerminalWorkspace
        config={config}
        market={market}
        initialSwaps={swaps}
        initialCandles={candles}
      />
    </div>
  );
}
