"use client";

import { useState } from "react";
import type { TransactionIntent } from "@sent/sdk";
import { useWallet } from "../lib/wallet.ts";
import type { JSX } from "react";

interface Props {
  readonly intent: TransactionIntent | null;
  readonly onClose: () => void;
  readonly onSuccess?: (txHash: `0x${string}`) => void;
}

export function ReviewCalldataModal({ intent, onClose, onSuccess }: Props): JSX.Element | null {
  const wallet = useWallet();
  const [submitting, setSubmitting] = useState(false);
  const [txHash, setTxHash] = useState<`0x${string}` | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!intent) return null;

  const handleSign = async () => {
    setError(null);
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
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(5, 6, 7, 0.82)",
        display: "grid",
        placeItems: "center",
        zIndex: 100,
        padding: "16px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "520px",
          background: "var(--bg-raised)",
          border: "1px solid var(--border-strong)",
          borderRadius: "14px",
          padding: "24px",
          display: "grid",
          gap: "16px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: "11px", color: "var(--volt)", letterSpacing: "0.08em", fontWeight: 700 }}>
              REVIEW ≡ CALLDATA · ELYSIUM {intent.tx.chainId}
            </div>
            <h3 style={{ margin: "4px 0 0", fontSize: "18px", color: "var(--text)" }}>{intent.review.summary}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: "none", border: "none", color: "var(--text-dim)", fontSize: "20px", cursor: "pointer" }}
          >
            ×
          </button>
        </div>

        <div
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "10px",
            padding: "14px",
            display: "grid",
            gap: "10px",
          }}
        >
          {intent.review.rows.map((row) => (
            <div key={row.label} style={{ display: "flex", justifyContent: "space-between", gap: "12px", fontSize: "13px" }}>
              <span style={{ color: "var(--text-dim)" }}>{row.label}</span>
              <span
                style={{
                  color:
                    row.emphasis === "accent"
                      ? "var(--volt)"
                      : row.emphasis === "warning"
                        ? "var(--warn)"
                        : "var(--text)",
                  fontWeight: row.emphasis ? 600 : 400,
                  textAlign: "right",
                  wordBreak: "break-all",
                }}
              >
                {row.value}
              </span>
            </div>
          ))}
        </div>

        <details style={{ fontSize: "12px", color: "var(--text-dim)" }}>
          <summary style={{ cursor: "pointer", color: "var(--text-dim)" }}>Inspect exact signed calldata</summary>
          <div
            style={{
              marginTop: "8px",
              padding: "10px",
              background: "#050607",
              border: "1px solid var(--border)",
              borderRadius: "8px",
              wordBreak: "break-all",
              fontSize: "11px",
            }}
          >
            <div>to: {intent.tx.to}</div>
            <div>value: {intent.tx.value.toString()} wei</div>
            <div>selector: {intent.tx.data.slice(0, 10)}</div>
            <div>bytes: {(intent.tx.data.length - 2) / 2}</div>
          </div>
        </details>

        {error && (
          <div style={{ color: "var(--down)", fontSize: "13px", background: "rgba(251,113,133,0.1)", padding: "10px", borderRadius: "8px" }}>
            {error}
          </div>
        )}

        {txHash && (
          <div style={{ color: "var(--up)", fontSize: "13px", background: "rgba(52,211,153,0.1)", padding: "10px", borderRadius: "8px" }}>
            Confirmed on Elysium: <span style={{ fontWeight: 700 }}>{txHash.slice(0, 14)}…{txHash.slice(-8)}</span>
          </div>
        )}

        <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: "10px 16px",
              borderRadius: "8px",
              border: "1px solid var(--border-strong)",
              background: "transparent",
              color: "var(--text)",
              cursor: "pointer",
            }}
          >
            Close
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSign()}
            style={{
              padding: "10px 20px",
              borderRadius: "8px",
              border: "none",
              background: "var(--volt)",
              color: "#050607",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {submitting ? "Signing…" : txHash ? "Send Again" : "Confirm & Sign"}
          </button>
        </div>
      </div>
    </div>
  );
}
