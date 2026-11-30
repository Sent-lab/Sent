import type { Metadata } from "next";
import type { JSX } from "react";
import { getConfig, getPrices } from "../../lib/api.ts";
import { LaunchStudioForm } from "../../components/LaunchStudioForm.tsx";

export const metadata: Metadata = { title: "Launch" };
export const dynamic = "force-dynamic";

export default async function CreatePage({
  searchParams,
}: {
  searchParams: Promise<{ preset?: string | string[]; reward?: string | string[] }>;
}): Promise<JSX.Element> {
  const [config, prices, resolvedParams] = await Promise.all([getConfig(), getPrices(), searchParams]);
  const rawPreset = resolvedParams.preset;
  const rawReward = resolvedParams.reward;
  const initialPreset = typeof rawPreset === "string" ? rawPreset : undefined;
  const initialReward = typeof rawReward === "string" ? rawReward : undefined;

  return (
    <div className="hero-aura">
      <div
        className="container-wide"
        style={{ paddingTop: "28px", paddingBottom: "48px", display: "grid", gap: "22px" }}
      >
        <header className="anim-up" style={{ display: "grid", gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span className="pill-volt">
              <span className="live-dot" />
              ELYSIUM {config.chainId}
            </span>
            <span className="pill-up">FREE LAUNCH · 0 HYPE</span>
            <span className="pill-stock">STOCK DIVIDENDS READY</span>
          </div>

          <h1
            className="section-title"
            style={{ fontSize: "clamp(1.75rem, 3vw, 2.45rem)", letterSpacing: "-0.03em", marginTop: "2px" }}
          >
            Launch a Token in <span className="text-shimmer">Seconds</span>
          </h1>

          <p style={{ color: "var(--text-dim)", fontSize: "14.5px", maxWidth: "640px", lineHeight: 1.55 }}>
            Upload your token photo, pick a quote pair and reward style, and deploy straight to Uniswap V4 with
            permanently locked liquidity.
          </p>
        </header>

        <LaunchStudioForm
          config={config}
          prices={prices}
          {...(initialPreset !== undefined ? { initialPreset } : {})}
          {...(initialReward !== undefined ? { initialReward } : {})}
        />
      </div>
    </div>
  );
}
