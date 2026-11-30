"use client";

import { useState } from "react";
import Link from "next/link";
import { ELYSIUM_MAINNET_CHAIN_ID, RELAY_BRIDGE_URL, SENT_DEPLOYMENTS, UNISWAP_V4_99901 } from "@sent/config";
import { truncateAddress } from "../lib/format.ts";
import { Logo } from "./Logo.tsx";
import { GitHubIcon, SENT_GITHUB_URL, SENT_X_URL, XIcon } from "./SocialIcons.tsx";
import type { JSX } from "react";

const DEPLOYMENT = SENT_DEPLOYMENTS[ELYSIUM_MAINNET_CHAIN_ID]!;

const CONTRACTS = [
  { label: "SentFactory", addr: DEPLOYMENT.factory },
  { label: "SentHook (0x2ACC)", addr: DEPLOYMENT.hook },
  { label: "SentRouter", addr: DEPLOYMENT.router },
  { label: "ProtocolFeeVault", addr: DEPLOYMENT.protocolFeeVault },
  { label: "SentVault (Impl)", addr: DEPLOYMENT.vaultImplementation },
  { label: "Uniswap V4 PoolManager", addr: UNISWAP_V4_99901.poolManager },
] as const;

export function Footer(): JSX.Element {
  const [copied, setCopied] = useState<string | null>(null);

  const copy = (addr: string) => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(addr).then(() => {
      setCopied(addr);
      setTimeout(() => setCopied((curr) => (curr === addr ? null : curr)), 1_500);
    }).catch(() => {});
  };

  return (
    <footer
      style={{
        borderTop: "1px solid rgba(255, 255, 255, 0.08)",
        background: "linear-gradient(180deg, rgba(8, 10, 13, 0.7) 0%, rgba(5, 6, 7, 0.98) 100%)",
        paddingBlock: "44px 36px",
      }}
    >
      <div className="container-wide" style={{ display: "grid", gap: "28px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "24px", alignItems: "flex-start" }}>
          <div style={{ display: "grid", gap: "10px", maxWidth: "380px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <Logo size={24} />
              <span style={{ fontWeight: 800, letterSpacing: "0.24em", fontSize: "14px" }}>SENT</span>
              <span className="pill-volt">ELYSIUM 99901</span>
            </div>
            <p style={{ fontSize: "13px", color: "var(--text-dim)", lineHeight: 1.6 }}>
              Zero-fee Uniswap V4 direct-to-pool launchpad with permanently locked liquidity, 100% on-chain streaming
              Stock Dividends, and the 50/30/20 $SENT Buyback &amp; Burn flywheel.
            </p>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", paddingTop: "4px" }}>
              <a
                href={SENT_X_URL}
                target="_blank"
                rel="noreferrer"
                className="btn-subtle mono"
                style={{ padding: "6px 12px", fontSize: "11.5px", gap: "7px", borderRadius: "999px" }}
              >
                <XIcon size={12.5} />
                <span>@sentmarkets ↗</span>
              </a>
              <a
                href={SENT_GITHUB_URL}
                target="_blank"
                rel="noreferrer"
                className="btn-subtle mono"
                style={{ padding: "6px 12px", fontSize: "11.5px", gap: "7px", borderRadius: "999px" }}
              >
                <GitHubIcon size={13.5} />
                <span>GitHub ↗</span>
              </a>
            </div>
          </div>

          <div style={{ display: "flex", gap: "36px", flexWrap: "wrap" }}>
            <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
              <div className="eyebrow" style={{ fontSize: "10px" }}>PROTOCOL</div>
              <Link href="/explore" style={{ color: "var(--text-secondary)" }}>Explore Markets</Link>
              <Link href="/create" style={{ color: "var(--text-secondary)" }}>Launch Studio</Link>
              <Link href="/portfolio" style={{ color: "var(--text-secondary)" }}>Portfolio</Link>
              <Link href="/flywheel" style={{ color: "var(--text-secondary)" }}>$SENT Flywheel</Link>
              <Link href="/changelog" style={{ color: "var(--text-secondary)" }}>Changelog &amp; Roadmap</Link>
              <a href={RELAY_BRIDGE_URL} target="_blank" rel="noreferrer" style={{ color: "var(--text-secondary)" }}>
                Bridge HYPE ↗
              </a>
            </div>

            <div style={{ display: "grid", gap: "8px", fontSize: "12px" }}>
              <div className="eyebrow" style={{ fontSize: "10px" }}>VERIFIED ON-CHAIN CONTRACTS (99901)</div>
              <div style={{ display: "grid", gap: "6px" }}>
                {CONTRACTS.map((c) =>
                  c.addr ? (
                    <button
                      key={c.label}
                      type="button"
                      onClick={() => copy(c.addr!)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "16px",
                        fontFamily: "var(--font-mono)",
                        fontSize: "11px",
                        color: "var(--text-dim)",
                        textAlign: "left",
                      }}
                    >
                      <span>{c.label}</span>
                      <span style={{ color: copied === c.addr ? "var(--volt)" : "var(--text-secondary)" }}>
                        {truncateAddress(c.addr)} {copied === c.addr ? "✓" : "⧉"}
                      </span>
                    </button>
                  ) : null,
                )}
              </div>
            </div>
          </div>
        </div>

        <div
          style={{
            borderTop: "1px solid rgba(255, 255, 255, 0.06)",
            paddingTop: "18px",
            display: "flex",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "12px",
            fontSize: "11px",
            fontFamily: "var(--font-mono)",
            color: "var(--text-dim)",
          }}
        >
          <span>SENT PROTOCOL · DEPLOYED BLOCK #13,307,707 · PERMANENT UNISWAP V4 LP</span>
          <span>100% ON-CHAIN VERIFIABLE</span>
        </div>
      </div>
    </footer>
  );
}
