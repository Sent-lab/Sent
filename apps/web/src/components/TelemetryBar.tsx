"use client";

import { useEffect, useState } from "react";
import { ELYSIUM_MAINNET_CHAIN_ID, SENT_DEPLOYMENTS } from "@sent/config";
import { getHealth } from "../lib/api.ts";
import { truncateAddress } from "../lib/format.ts";
import type { JSX } from "react";

export function TelemetryBar(): JSX.Element {
  const [block, setBlock] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [copied, setCopied] = useState(false);
  const factory = SENT_DEPLOYMENTS[ELYSIUM_MAINNET_CHAIN_ID]?.factory ?? null;

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      const h = await getHealth();
      if (!alive) return;
      if (h?.ok) {
        setLive(true);
        if (h.indexedBlock && h.indexedBlock !== "0") {
          setBlock(Number(h.indexedBlock).toLocaleString("en-US"));
        }
      } else {
        setLive(false);
      }
    };
    void poll();
    const id = setInterval(() => void poll(), 4_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const copyFactory = () => {
    if (!factory || typeof navigator === "undefined") return;
    void navigator.clipboard.writeText(factory);
    setCopied(true);
    setTimeout(() => setCopied(false), 1_600);
  };

  return (
    <div
      style={{
        background: "rgba(5, 6, 7, 0.92)",
        borderBottom: "1px solid rgba(255, 255, 255, 0.06)",
        fontSize: "11px",
        fontFamily: "var(--font-mono)",
        color: "var(--text-dim)",
      }}
    >
      <div
        className="container-wide"
        style={{
          height: "34px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "16px",
          overflowX: "auto",
          whiteSpace: "nowrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "7px", color: live ? "var(--volt)" : "var(--text-dim)", fontWeight: 600 }}>
            <span className={live ? "live-dot" : undefined} style={live ? undefined : { width: 7, height: 7, borderRadius: 999, background: "var(--text-dim)" }} />
            ELYSIUM 99901
          </span>
          <span className="hide-mobile">
            BLOCK <strong style={{ color: "var(--text)" }}>{block ? `#${block}` : "SYNCING…"}</strong>
          </span>
          <span className="hide-mobile">
            CADENCE <strong style={{ color: "var(--text)" }}>~108ms</strong>
          </span>
          <span className="hide-mobile">
            LAUNCH FEE <strong style={{ color: "var(--volt)" }}>0 HYPE</strong>
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
          <span className="hide-mobile">
            PROTOCOL <strong style={{ color: "var(--text)" }}>0.40%</strong> ·{" "}
            <strong style={{ color: "var(--volt)" }}>50% BURN</strong> / 30% MKT / 20% TRS
          </span>
          {factory && (
            <button
              type="button"
              onClick={copyFactory}
              title="Copy live SentFactory contract address"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "2px 8px",
                borderRadius: "6px",
                border: "1px solid rgba(255, 255, 255, 0.1)",
                background: "rgba(255, 255, 255, 0.03)",
                color: copied ? "var(--volt)" : "var(--text-secondary)",
                fontSize: "11px",
              }}
            >
              FACTORY {truncateAddress(factory)} {copied ? "✓" : "⧉"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
