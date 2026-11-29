import { getConfig } from "../../lib/api.ts";
import { LaunchStudioForm } from "../../components/LaunchStudioForm.tsx";
import type { JSX } from "react";

export const dynamic = "force-dynamic";

export default async function CreatePage(): Promise<JSX.Element> {
  const config = await getConfig();

  return (
    <div className="container-wide" style={{ paddingTop: "32px", display: "grid", gap: "20px" }}>
      <div style={{ maxWidth: "760px", margin: "0 auto", width: "100%" }}>
        <div style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.08em", color: "var(--volt)" }}>
          FLAP-STYLE V4 LAUNCH STUDIO · ELYSIUM {config.chainId}
        </div>
        <h1 style={{ margin: "6px 0 4px", fontSize: "28px" }}>Launch a Token on SENT</h1>
        <p style={{ margin: 0, color: "var(--text-dim)", fontSize: "14px" }}>
          0 HYPE launch fee · Permanently locked Uniswap V4 LP · Unlocked creator fees · 100% on-chain Stock Dividends.
        </p>
      </div>
      <LaunchStudioForm config={config} />
    </div>
  );
}
