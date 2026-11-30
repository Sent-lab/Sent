import type { Metadata } from "next";
import type { JSX } from "react";
import { getConfig, getMarkets, getPrices } from "../../lib/api.ts";
import { PortfolioDashboard } from "../../components/PortfolioDashboard.tsx";

export const metadata: Metadata = { title: "Portfolio" };
export const dynamic = "force-dynamic";

export default async function PortfolioPage(): Promise<JSX.Element> {
  const [config, markets, prices] = await Promise.all([
    getConfig(),
    getMarkets({ limit: 200 }),
    getPrices(),
  ]);

  return <PortfolioDashboard config={config} markets={markets} prices={prices} />;
}
