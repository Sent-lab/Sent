"use client";

import { useEffect } from "react";
import type { JSX } from "react";
import { RELAY_BRIDGE_URL } from "@sent/config";
import type { WalletOption } from "../lib/wallet.ts";

interface Props {
  readonly open: boolean;
  readonly wallets: readonly WalletOption[];
  readonly activeWalletId: string | null;
  readonly connecting: boolean;
  readonly onSelect: (walletId: string) => void;
  readonly onClose: () => void;
}

const RECOMMENDED_WALLETS = [
  { name: "Rabby Wallet", url: "https://rabby.io/", note: "Best for EVM DeFi & tx simulation" },
  { name: "MetaMask", url: "https://metamask.io/download/", note: "Browser & mobile EVM wallet" },
  { name: "OKX Wallet", url: "https://www.okx.com/web3", note: "Multi-chain desktop & mobile" },
] as const;

export function WalletPickerModal({
  open,
  wallets,
  activeWalletId,
  connecting,
  onSelect,
  onClose,
}: Props): JSX.Element | null {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Connect EVM wallet"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 90,
        background: "rgba(3, 5, 7, 0.78)",
        backdropFilter: "blur(10px)",
        display: "grid",
        placeItems: "center",
        padding: "20px",
      }}
    >
      <div
        className="glass-card-volt"
        style={{
          width: "100%",
          maxWidth: "400px",
          padding: "22px",
          display: "grid",
          gap: "16px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
          <div style={{ display: "grid", gap: "3px" }}>
            <span className="eyebrow">KINETIQ ELYSIUM · CHAIN 99901</span>
            <h2 style={{ fontSize: "18px", fontWeight: 800, color: "var(--text)" }}>Connect Wallet</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wallet picker"
            className="btn-subtle"
            style={{ width: "32px", height: "32px", padding: 0, fontSize: "16px" }}
          >
            ×
          </button>
        </div>

        {wallets.length > 0 ? (
          <div style={{ display: "grid", gap: "8px" }}>
            <span className="mono" style={{ fontSize: "10.5px", color: "var(--text-dim)", letterSpacing: "0.06em" }}>
              DETECTED BROWSER WALLETS (EIP-6963)
            </span>
            {wallets.map((w) => {
              const isSelected = w.id === activeWalletId;
              return (
                <button
                  key={w.id}
                  type="button"
                  disabled={connecting}
                  onClick={() => onSelect(w.id)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "12px",
                    padding: "12px 14px",
                    borderRadius: "12px",
                    background: isSelected ? "rgba(198, 246, 0, 0.08)" : "rgba(5, 6, 7, 0.65)",
                    border: isSelected ? "1px solid var(--volt-border)" : "1px solid var(--border)",
                    color: "var(--text)",
                    textAlign: "left",
                    transition: "all var(--dur-fast) var(--ease-out)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                    {w.icon ? (
                      <img
                        src={w.icon}
                        alt=""
                        width={26}
                        height={26}
                        style={{ borderRadius: "7px", flexShrink: 0 }}
                      />
                    ) : (
                      <span
                        className="mono"
                        style={{
                          width: "26px",
                          height: "26px",
                          borderRadius: "7px",
                          background: "var(--volt-dim)",
                          color: "var(--volt)",
                          display: "grid",
                          placeItems: "center",
                          fontSize: "11px",
                          fontWeight: 800,
                          flexShrink: 0,
                        }}
                      >
                        {w.name.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                    <span style={{ fontWeight: 700, fontSize: "14px" }}>{w.name}</span>
                  </div>
                  <span className="mono" style={{ fontSize: "11px", color: "var(--volt)" }}>
                    {connecting && isSelected ? "Connecting…" : "Select →"}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div style={{ display: "grid", gap: "10px" }}>
            <p style={{ fontSize: "13px", color: "var(--text-secondary)", lineHeight: 1.55 }}>
              No injected EVM wallet detected in this browser. Install an EIP-6963 wallet or open{" "}
              <span className="mono" style={{ color: "var(--text)" }}>sentmarkets.com</span> inside your mobile wallet browser.
            </p>
            <div style={{ display: "grid", gap: "8px" }}>
              {RECOMMENDED_WALLETS.map((rec) => (
                <a
                  key={rec.name}
                  href={rec.url}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "10px",
                    padding: "11px 13px",
                    borderRadius: "10px",
                    background: "rgba(5, 6, 7, 0.65)",
                    border: "1px solid var(--border)",
                  }}
                >
                  <div style={{ display: "grid", gap: "2px" }}>
                    <span style={{ fontWeight: 700, fontSize: "13.5px", color: "var(--text)" }}>{rec.name}</span>
                    <span style={{ fontSize: "11.5px", color: "var(--text-dim)" }}>{rec.note}</span>
                  </div>
                  <span className="mono" style={{ fontSize: "11.5px", color: "var(--volt)" }}>
                    Install ↗
                  </span>
                </a>
              ))}
            </div>
          </div>
        )}

        <div
          style={{
            borderTop: "1px solid var(--border)",
            paddingTop: "12px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "10px",
            fontSize: "11.5px",
            color: "var(--text-dim)",
          }}
        >
          <span>Need HYPE on Elysium?</span>
          <a
            href={RELAY_BRIDGE_URL}
            target="_blank"
            rel="noreferrer"
            className="mono"
            style={{ color: "var(--volt)", fontWeight: 700 }}
          >
            Bridge via Relay ↗
          </a>
        </div>
      </div>
    </div>
  );
}
