import type { JSX } from "react";
import { getConfig } from "../../lib/api.ts";
import { LaunchStudioForm } from "../../components/LaunchStudioForm.tsx";

export const dynamic = "force-dynamic";

export default async function CreatePage({
  searchParams,
}: {
  searchParams: Promise<{ preset?: string | string[] }>;
}): Promise<JSX.Element> {
  const [config, resolvedParams] = await Promise.all([getConfig(), searchParams]);
  const rawPreset = resolvedParams.preset;
  const initialPreset = typeof rawPreset === "string" ? rawPreset : undefined;

  return (
    <div className="hero-aura">
      <div
        className="container-wide"
        style={{ paddingTop: "36px", paddingBottom: "72px", display: "grid", gap: "28px" }}
      >
        <header style={{ display: "grid", gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <span className="pill-volt">
              <span className="live-dot" />
              ELYSIUM {config.chainId} · LAUNCH STUDIO
            </span>
            <span className="pill-up">0 HYPE LAUNCH FEE</span>
            <span className="pill-stock">100% ON-CHAIN STOCK DIVIDENDS</span>
          </div>

          <h1
            className="section-title"
            style={{ fontSize: "clamp(1.75rem, 3vw, 2.5rem)", letterSpacing: "-0.03em", marginTop: "2px" }}
          >
            Architect &amp; Deploy a Uniswap V4 Token Vault
          </h1>

          <p style={{ color: "var(--text-dim)", fontSize: "14.5px", maxWidth: "740px" }}>
            Configure swap tax, MEV anti-sniper decay, permanent V4 liquidity lock, unlocked Block-1 creator fees, and
            live 1-hour streaming xStock dividends — compiled deterministically with{" "}
            <span className="mono" style={{ color: "var(--text-secondary)" }}>
              Review ≡ Calldata
            </span>
            .
          </p>
        </header>

        <LaunchStudioForm config={config} {...(initialPreset !== undefined ? { initialPreset } : {})} />
      </div>
    </div>
  );
}
