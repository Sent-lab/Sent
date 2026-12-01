import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import type { JSX } from "react";
import { getCandles, getConfig, getMarket, getPrices, getSwaps, getVaultEvents } from "../../../lib/api.ts";
import { parseTokenMetadata } from "../../../lib/metadata.ts";
import { TerminalWorkspace } from "../../../components/TerminalWorkspace.tsx";

export const dynamic = "force-dynamic";

const getCachedMarket = cache((address: string) => getMarket(address));

export async function generateMetadata({
  params,
}: {
  params: Promise<{ address: string }>;
}): Promise<Metadata> {
  const { address } = await params;
  const market = await getCachedMarket(address);
  if (!market) return { title: "Token Terminal" };
  const title = `$${market.symbol} (${market.name})`;
  const description = `Trade $${market.symbol} (${market.name}) on SENT — Uniswap V4 direct pool on Kinetiq Elysium (${market.quoteSymbol} pair) with permanently locked LP${
    market.holderBps > 0 ? ` and ${market.holderBps / 100}% on-chain ${market.rewardSymbol} dividends` : ""
  }.`;
  const hasTokenImage = parseTokenMetadata(market.metadataUri).image !== null;
  const tokenImageUrl = hasTokenImage
    ? `https://api.sentmarkets.com/v1/markets/${market.token}/image`
    : undefined;
  return {
    title,
    description,
    openGraph: {
      title: `${title} · SENT`,
      description,
      url: `https://sentmarkets.com/t/${market.token}`,
      ...(tokenImageUrl ? { images: [{ url: tokenImageUrl, alt: `${market.name} ($${market.symbol})` }] } : {}),
    },
    twitter: {
      card: "summary_large_image",
      site: "@sentmarkets",
      title: `${title} · SENT`,
      description,
      ...(tokenImageUrl ? { images: [tokenImageUrl] } : {}),
    },
  };
}

export default async function TokenTerminalPage({
  params,
}: {
  params: Promise<{ address: string }>;
}): Promise<JSX.Element> {
  const { address } = await params;
  const [config, market] = await Promise.all([getConfig(), getCachedMarket(address)]);

  if (!market) {
    return (
      <div data-mode="trading">
        <div className="container-wide" style={{ paddingTop: "40px", paddingBottom: "40px", display: "grid", placeItems: "center" }}>
          <div className="glass-card" style={{ maxWidth: "480px", width: "100%", padding: "28px", textAlign: "center", display: "grid", gap: "12px" }}>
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

  const [swaps, candles, vaultEvents, prices] = await Promise.all([
    getSwaps(market.poolId, 50),
    getCandles(market.poolId, 300, 200),
    getVaultEvents(market.poolId, 60),
    getPrices(),
  ]);

  return (
    <div data-mode="trading">
      <TerminalWorkspace
        key={market.poolId}
        config={config}
        market={market}
        initialSwaps={swaps}
        initialCandles={candles}
        initialVaultEvents={vaultEvents}
        prices={prices}
      />
    </div>
  );
}
