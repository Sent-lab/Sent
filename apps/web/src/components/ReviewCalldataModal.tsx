"use client";

import { useEffect, useState } from "react";
import type { JSX } from "react";
import type { TransactionIntent } from "@sent/sdk";
import { truncateAddress, truncateHash } from "../lib/format.ts";
import { useWallet } from "../lib/wallet.ts";

interface Props {
  readonly intent: TransactionIntent | null;
  readonly onClose: () => void;
  readonly onSuccess?: (txHash: `0x${string}`) => void;
}

const EXPLORER_TX_BASE = "https://elysium.kinetiq.xyz/explorer/tx";

export function ReviewCalldataModal({ intent, onClose, onSuccess }: Props): JSX.Element | null {
  const wallet = useWallet();
  const [submitting, setSubmitting] = useState(false);
  const [txHash, setTxHash] = useState<`0x${string}` | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedCalldata, setCopiedCalldata] = useState(false);

  const intentDataKey = intent ? `${intent.kind}:${intent.tx.to}:${intent.tx.data}:${intent.tx.value.toString()}` : null;

  useEffect(() => {
    setTxHash(null);
    setError(null);
    setSubmitting(false);
    setCopiedCalldata(false);
  }, [intentDataKey]);

  useEffect(() => {
    if (!intent) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [intent, submitting, onClose]);

  if (!intent) return null;

  const byteLength = Math.max(0, (intent.tx.data.length - 2) / 2);

  const handleCopyCalldata = async () => {
    try {
      await navigator.clipboard.writeText(intent.tx.data);
      setCopiedCalldata(true);
      setTimeout(() => setCopiedCalldata(false), 1800);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  const handleSign = async () => {
    setError(null);
    if (!wallet.address) {
      await wallet.connect();
      return;
    }
    setSubmitting(true);
    try {
      const hash = await wallet.sendIntent(intent);
      setTxHash(hash);
      await wallet.waitForReceipt(hash);
      onSuccess?.(hash);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Transaction rejected");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={intent.review.summary}
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(5, 6, 7, 0.78)",
        backdropFilter: "blur(10px)",
        WebkitBackdropFilter: "blur(10px)",
        display: "grid",
        placeItems: "center",
        zIndex: "var(--z-modal)",
        padding: "16px",
      }}
    >
      <div
        className="glass-card-volt"
        style={{
          width: "100%",
          maxWidth: "548px",
          padding: "24px",
          display: "grid",
          gap: "18px",
          maxHeight: "90vh",
          overflowY: "auto",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px" }}>
          <div style={{ display: "grid", gap: "6px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span className="live-dot" />
              <span className="eyebrow">REVIEW ≡ CALLDATA · ELYSIUM {intent.tx.chainId}</span>
            </div>
            <h3 style={{ fontSize: "20px", fontWeight: 700, letterSpacing: "-0.02em", color: "var(--text)" }}>
              {intent.review.summary}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close review modal"
            onClick={onClose}
            disabled={submitting}
            className="btn-subtle"
            style={{ padding: "6px 10px", fontSize: "15px", lineHeight: 1 }}
          >
            ×
          </button>
        </div>

        {/* Receipt Table */}
        <div
          style={{
            background: "rgba(5, 6, 7, 0.65)",
            border: "1px solid var(--border)",
            borderRadius: "12px",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "10px 14px",
              borderBottom: "1px solid var(--border)",
              background: "rgba(255, 255, 255, 0.02)",
            }}
          >
            <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)", letterSpacing: "0.08em" }}>
              DETERMINISTIC EXECUTION RECEIPT
            </span>
            <span className="pill" style={{ padding: "2px 8px", fontSize: "10px" }}>
              {intent.kind}
            </span>
          </div>

          <div style={{ display: "grid" }}>
            {intent.review.rows.map((row, idx) => (
              <div
                key={`${row.label}-${idx}`}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  gap: "16px",
                  padding: "11px 14px",
                  fontSize: "13px",
                  borderBottom: idx < intent.review.rows.length - 1 ? "1px solid rgba(255, 255, 255, 0.05)" : "none",
                }}
              >
                <span style={{ color: "var(--text-dim)", flexShrink: 0 }}>{row.label}</span>
                <span
                  className="mono num"
                  style={{
                    color:
                      row.emphasis === "accent"
                        ? "var(--volt)"
                        : row.emphasis === "warning"
                          ? "var(--warn)"
                          : "var(--text)",
                    fontWeight: row.emphasis ? 700 : 500,
                    textAlign: "right",
                    wordBreak: "break-word",
                    fontSize: "12.5px",
                  }}
                >
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Expandable Calldata Inspector */}
        <details
          style={{
            background: "rgba(5, 6, 7, 0.52)",
            border: "1px solid var(--border)",
            borderRadius: "10px",
            padding: "10px 14px",
            fontSize: "12px",
          }}
        >
          <summary
            style={{
              cursor: "pointer",
              color: "var(--text-secondary)",
              fontWeight: 600,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              listStyle: "none",
            }}
          >
            <span>Inspect exact signed calldata</span>
            <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
              {intent.tx.data.slice(0, 10)} · {byteLength} bytes
            </span>
          </summary>

          <div style={{ marginTop: "12px", display: "grid", gap: "8px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "82px 1fr", gap: "6px", fontSize: "11.5px" }} className="mono">
              <span style={{ color: "var(--text-dim)" }}>TARGET</span>
              <span style={{ color: "var(--text)", wordBreak: "break-all" }}>{intent.tx.to}</span>
              <span style={{ color: "var(--text-dim)" }}>VALUE</span>
              <span style={{ color: "var(--volt)" }}>{intent.tx.value.toString()} wei</span>
              <span style={{ color: "var(--text-dim)" }}>SELECTOR</span>
              <span style={{ color: "var(--text-secondary)" }}>{intent.tx.data.slice(0, 10)}</span>
              <span style={{ color: "var(--text-dim)" }}>SIZE</span>
              <span style={{ color: "var(--text-secondary)" }}>{byteLength} bytes</span>
            </div>

            <div
              className="mono"
              style={{
                padding: "10px",
                background: "#050607",
                border: "1px solid var(--border)",
                borderRadius: "8px",
                fontSize: "11px",
                color: "var(--text-dim)",
                wordBreak: "break-all",
                maxHeight: "96px",
                overflowY: "auto",
                lineHeight: 1.5,
              }}
            >
              {intent.tx.data}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button type="button" onClick={() => void handleCopyCalldata()} className="btn-subtle">
                {copiedCalldata ? "✓ Calldata Copied" : "Copy Calldata"}
              </button>
            </div>
          </div>
        </details>

        {wallet.address && (
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              fontSize: "12px",
              color: "var(--text-dim)",
              padding: "0 2px",
            }}
          >
            <span>
              Signer: <strong className="mono" style={{ color: "var(--text-secondary)" }}>{truncateAddress(wallet.address)}</strong>
            </span>
            <span className="mono" style={{ color: wallet.wrongChain ? "var(--warn)" : "var(--up)" }}>
              {wallet.wrongChain ? `Will switch → Chain ${intent.tx.chainId}` : `Elysium ${intent.tx.chainId} Ready`}
            </span>
          </div>
        )}

        {error && (
          <div
            style={{
              color: "var(--down)",
              fontSize: "12.5px",
              background: "var(--down-dim)",
              border: "1px solid rgba(251, 113, 133, 0.3)",
              padding: "11px 14px",
              borderRadius: "10px",
              wordBreak: "break-word",
            }}
          >
            {error}
          </div>
        )}

        {txHash && (
          <div
            style={{
              color: "var(--up)",
              fontSize: "13px",
              background: "var(--up-dim)",
              border: "1px solid rgba(52, 211, 153, 0.32)",
              padding: "12px 14px",
              borderRadius: "10px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "12px",
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span className="live-dot-up" />
              <span>
                Confirmed: <strong className="mono">{truncateHash(txHash)}</strong>
              </span>
            </div>
            <a
              href={`${EXPLORER_TX_BASE}/${txHash}`}
              target="_blank"
              rel="noreferrer"
              className="mono"
              style={{
                color: "var(--volt)",
                fontWeight: 700,
                fontSize: "12px",
                textDecoration: "underline",
                textUnderlineOffset: "3px",
              }}
            >
              View on Explorer ↗
            </a>
          </div>
        )}

        <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", paddingTop: "2px" }}>
          <button type="button" onClick={onClose} disabled={submitting} className="btn-ghost">
            Close
          </button>
          <button type="button" disabled={submitting} onClick={() => void handleSign()} className="btn-volt">
            {!wallet.address
              ? wallet.connecting
                ? "Connecting…"
                : "Connect Wallet"
              : submitting
                ? "Signing on Elysium…"
                : txHash
                  ? "Sign Again"
                  : "Confirm & Sign"}
          </button>
        </div>
      </div>
    </div>
  );
}
