"use client";

import { useEffect, useMemo, useState } from "react";
import type { JSX } from "react";
import { createPublicClient, formatUnits, http, parseUnits } from "viem";
import {
  ELYSIUM_MAINNET_RPC,
  ELYSIUM_TESTNET_CHAIN_ID,
  ELYSIUM_TESTNET_RPC,
  NATIVE_HYPE_ADDRESS,
  findCuratedAsset,
} from "@sent/config";
import { sentRouterAbi } from "@sent/contracts";
import { buildApproveIntent, buildSwapIntent, type TransactionIntent } from "@sent/sdk";
import type { AppConfig, MarketView } from "../lib/api.ts";
import { ReviewCalldataModal } from "./ReviewCalldataModal.tsx";

interface Props {
  readonly market: MarketView;
  readonly config: AppConfig;
}

const SLIPPAGE_PRESETS = [100, 300, 500] as const;
const HYPE_BUY_PRESETS = ["0.1", "0.5", "1", "5"] as const;
const STABLE_BUY_PRESETS = ["25", "100", "500", "1000"] as const;
const SELL_TOKEN_PRESETS = ["10000", "100000", "1000000", "10000000"] as const;

function formatTokenShort(raw: string): string {
  const n = Number(raw);
  if (n >= 1_000_000) return `${n / 1_000_000}M`;
  if (n >= 1_000) return `${n / 1_000}K`;
  return raw;
}

export function SwapPanelV4({ market, config }: Props): JSX.Element {
  const quoteAsset = useMemo(() => findCuratedAsset(market.quote), [market.quote]);
  const isStableQuote =
    quoteAsset?.kind === "stable" ||
    market.quoteSymbol.toUpperCase().includes("USD") ||
    market.quoteDecimals === 6;

  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [amount, setAmount] = useState(isStableQuote ? "100" : "1");
  const [slippageBps, setSlippageBps] = useState<number>(300);
  const [quotedOut, setQuotedOut] = useState<bigint | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [intent, setIntent] = useState<TransactionIntent | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isBuy = side === "BUY";
  const inSymbol = isBuy ? market.quoteSymbol : market.symbol;
  const outSymbol = isBuy ? market.symbol : market.quoteSymbol;
  const inDecimals = isBuy ? market.quoteDecimals : 18;
  const outDecimals = isBuy ? 18 : market.quoteDecimals;
  const isNativeIn = isBuy && market.quote.toLowerCase() === NATIVE_HYPE_ADDRESS;
  const zeroForOne = isBuy ? !market.tokenIs0 : market.tokenIs0;

  const poolKey = useMemo(
    () => ({
      currency0: market.tokenIs0 ? market.token : market.quote,
      currency1: market.tokenIs0 ? market.quote : market.token,
      fee: 0,
      tickSpacing: 200,
      hooks: config.contracts.hook ?? ("0x0000000000000000000000000000000000000000" as `0x${string}`),
    }),
    [market.tokenIs0, market.token, market.quote, config.contracts.hook],
  );

  // Live on-chain V4 quote via SentRouter.quoteExactIn so minAmountOut enforces real slippage protection
  useEffect(() => {
    const router = config.contracts.router;
    if (!router) return;
    let rawIn: bigint;
    try {
      rawIn = parseUnits(amount.trim() || "0", inDecimals);
    } catch {
      setQuotedOut(null);
      return;
    }
    if (rawIn <= 0n) {
      setQuotedOut(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      setQuoting(true);
      const rpcUrl = config.chainId === ELYSIUM_TESTNET_CHAIN_ID ? ELYSIUM_TESTNET_RPC : ELYSIUM_MAINNET_RPC;
      const client = createPublicClient({ transport: http(rpcUrl) });
      void client
        .simulateContract({
          address: router,
          abi: sentRouterAbi,
          functionName: "quoteExactIn",
          args: [poolKey, zeroForOne, rawIn],
        })
        .then(({ result }) => {
          if (!cancelled) setQuotedOut(result[0]);
        })
        .catch(() => {
          if (!cancelled) setQuotedOut(null);
        })
        .finally(() => {
          if (!cancelled) setQuoting(false);
        });
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [amount, inDecimals, zeroForOne, poolKey, config.contracts.router, config.chainId]);

  const minOut =
    quotedOut !== null && quotedOut > 0n
      ? (quotedOut * BigInt(10_000 - slippageBps)) / 10_000n || 1n
      : 1n;

  const formattedQuoteOut =
    quotedOut !== null
      ? `${Number(formatUnits(quotedOut, outDecimals)).toLocaleString("en-US", { maximumFractionDigits: outDecimals === 18 && isBuy ? 2 : 6 })} ${outSymbol}`
      : `— ${outSymbol}`;

  const formattedMinOut =
    quotedOut !== null && quotedOut > 0n
      ? `${Number(formatUnits(minOut, outDecimals)).toLocaleString("en-US", { maximumFractionDigits: outDecimals === 18 && isBuy ? 2 : 6 })} ${outSymbol}`
      : `— ${outSymbol}`;

  const vaultTaxPct = (market.creatorFeePips / 10_000).toFixed(2);
  const protocolFeePct = (market.protocolFeePips / 10_000).toFixed(2);

  const handleSwitchSide = (next: "BUY" | "SELL") => {
    setSide(next);
    setError(null);
    setQuotedOut(null);
    if (next === "BUY") {
      setAmount(isStableQuote ? "100" : "1");
    } else {
      setAmount("100000");
    }
  };

  const handleAction = (kind: "APPROVE" | "SWAP") => {
    setError(null);
    if (!config.contracts.router) {
      setError("Router address not configured yet.");
      return;
    }
    let rawIn: bigint;
    try {
      rawIn = parseUnits(amount.trim() || "0", inDecimals);
    } catch {
      setError("Invalid amount.");
      return;
    }
    if (rawIn <= 0n) {
      setError("Enter an amount greater than 0.");
      return;
    }

    if (kind === "APPROVE") {
      setIntent(
        buildApproveIntent({
          chainId: config.chainId,
          token: isBuy ? market.quote : market.token,
          tokenSymbol: inSymbol,
          spender: config.contracts.router,
          amount: rawIn,
        }),
      );
      return;
    }

    const totalPct = ((market.creatorFeePips + market.protocolFeePips) / 10_000).toFixed(2);
    setIntent(
      buildSwapIntent({
        chainId: config.chainId,
        router: config.contracts.router,
        poolKey,
        zeroForOne,
        isBuy,
        amountIn: rawIn,
        minAmountOut: minOut,
        deadline: BigInt(Math.floor(Date.now() / 1000) + 300),
        inputSymbol: inSymbol,
        outputSymbol: outSymbol,
        feeLabel: `${totalPct}% (${vaultTaxPct}% vault + ${protocolFeePct}% protocol)`,
      }),
    );
  };

  const buyPresets = isStableQuote ? STABLE_BUY_PRESETS : HYPE_BUY_PRESETS;

  return (
    <section
      className="glass-card"
      style={{
        padding: "20px",
        display: "grid",
        gap: "16px",
      }}
    >
      {/* Top Header + Slippage Control */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <span className="eyebrow">V4 EXECUTION</span>
          <span className="pill" style={{ padding: "2px 8px", fontSize: "10px" }}>
            DIRECT POOL
          </span>
        </div>
        <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
          <span className="mono" style={{ fontSize: "10.5px", color: "var(--text-dim)", marginRight: "4px" }}>
            SLIP
          </span>
          {SLIPPAGE_PRESETS.map((bps) => {
            const active = slippageBps === bps;
            return (
              <button
                key={bps}
                type="button"
                onClick={() => setSlippageBps(bps)}
                className="mono"
                style={{
                  padding: "3px 7px",
                  borderRadius: "6px",
                  border: active ? "1px solid var(--volt-border)" : "1px solid var(--border)",
                  background: active ? "var(--volt-dim)" : "rgba(255, 255, 255, 0.02)",
                  color: active ? "var(--volt)" : "var(--text-dim)",
                  fontSize: "11px",
                  fontWeight: 700,
                }}
              >
                {(bps / 100).toFixed(0)}%
              </button>
            );
          })}
        </div>
      </div>

      {/* Buy / Sell Segmented Switcher */}
      <div
        role="tablist"
        aria-label="Order side"
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: "6px",
          padding: "4px",
          borderRadius: "12px",
          background: "rgba(5, 6, 7, 0.72)",
          border: "1px solid var(--border)",
        }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={isBuy}
          onClick={() => handleSwitchSide("BUY")}
          style={{
            padding: "10px 12px",
            borderRadius: "9px",
            fontWeight: 800,
            fontSize: "13.5px",
            letterSpacing: "-0.01em",
            background: isBuy
              ? "linear-gradient(180deg, #d7ff26 0%, #c6f600 60%, #b2df00 100%)"
              : "transparent",
            color: isBuy ? "#050607" : "var(--text-dim)",
            boxShadow: isBuy ? "inset 0 1px 0 rgba(255,255,255,0.4)" : "none",
            transition: "all var(--dur-fast) var(--ease-out)",
          }}
        >
          Buy ${market.symbol}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={!isBuy}
          onClick={() => handleSwitchSide("SELL")}
          style={{
            padding: "10px 12px",
            borderRadius: "9px",
            fontWeight: 800,
            fontSize: "13.5px",
            letterSpacing: "-0.01em",
            background: !isBuy
              ? "linear-gradient(180deg, #fb7185 0%, #e11d48 100%)"
              : "transparent",
            color: !isBuy ? "#ffffff" : "var(--text-dim)",
            boxShadow: !isBuy ? "inset 0 1px 0 rgba(255,255,255,0.28)" : "none",
            transition: "all var(--dur-fast) var(--ease-out)",
          }}
        >
          Sell ${market.symbol}
        </button>
      </div>

      {/* Amount Input Box */}
      <div style={{ display: "grid", gap: "8px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12px" }}>
          <span style={{ color: "var(--text-dim)", fontWeight: 600 }}>You Pay</span>
          <span className="mono" style={{ color: "var(--text-secondary)", fontSize: "11.5px" }}>
            {inSymbol} {isNativeIn ? "· Native" : "· ERC-20"}
          </span>
        </div>

        <div style={{ position: "relative" }}>
          <input
            aria-label={`Amount in ${inSymbol}`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.0"
            inputMode="decimal"
            className="input-luxury mono num"
            style={{
              fontSize: "20px",
              fontWeight: 700,
              padding: "14px 86px 14px 14px",
            }}
          />
          <span
            className="pill"
            style={{
              position: "absolute",
              right: "10px",
              top: "50%",
              transform: "translateY(-50%)",
              pointerEvents: "none",
            }}
          >
            {inSymbol}
          </span>
        </div>

        {/* Quick Amount Chips */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "6px" }}>
          {isBuy
            ? buyPresets.map((preset) => {
                const active = amount.trim() === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmount(preset)}
                    className="btn-subtle mono num"
                    style={{
                      padding: "6px 4px",
                      fontSize: "11.5px",
                      borderColor: active ? "var(--volt-border)" : undefined,
                      background: active ? "var(--volt-dim)" : undefined,
                      color: active ? "var(--volt)" : undefined,
                    }}
                  >
                    {preset} {market.quoteSymbol}
                  </button>
                );
              })
            : SELL_TOKEN_PRESETS.map((preset) => {
                const active = amount.trim() === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmount(preset)}
                    className="btn-subtle mono num"
                    style={{
                      padding: "6px 4px",
                      fontSize: "11.5px",
                      borderColor: active ? "rgba(251, 113, 133, 0.45)" : undefined,
                      background: active ? "var(--down-dim)" : undefined,
                      color: active ? "var(--down)" : undefined,
                    }}
                  >
                    {formatTokenShort(preset)}
                  </button>
                );
              })}
        </div>
      </div>

      {/* Execution Breakdown Box */}
      <div
        style={{
          background: "rgba(5, 6, 7, 0.65)",
          border: "1px solid var(--border)",
          borderRadius: "12px",
          padding: "12px 14px",
          display: "grid",
          gap: "8px",
          fontSize: "12px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <span style={{ color: "var(--text-dim)" }}>Est. Receive</span>
          <span className="mono num" style={{ fontWeight: 700, fontSize: "13px", color: isBuy ? "var(--volt)" : "var(--text)" }}>
            {quoting ? "Quoting V4…" : formattedQuoteOut}
          </span>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <span style={{ color: "var(--text-dim)" }}>Min Received ({(slippageBps / 100).toFixed(0)}% slip)</span>
          <span className="mono num" style={{ color: "var(--text-secondary)", fontWeight: 600 }}>
            {quoting ? "…" : formattedMinOut}
          </span>
        </div>

        <div style={{ height: "1px", background: "rgba(255, 255, 255, 0.06)", margin: "2px 0" }} />

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <span style={{ color: "var(--text-dim)" }}>Vault Tax</span>
          <span className="mono num" style={{ color: "var(--text-secondary)" }}>
            {vaultTaxPct}% {market.feeLocked ? "· Locked" : "· Lower-Only"}
          </span>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <span style={{ color: "var(--text-dim)" }}>Protocol Fee</span>
          <span className="mono" style={{ color: "var(--text-secondary)" }}>
            0.40% → 50% $SENT Burn
          </span>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <span style={{ color: "var(--text-dim)" }}>Route</span>
          <span className="mono" style={{ color: "var(--up)", fontWeight: 600 }}>
            Uniswap V4 Direct Pool
          </span>
        </div>
      </div>

      {error && (
        <div
          style={{
            color: "var(--down)",
            fontSize: "12px",
            background: "var(--down-dim)",
            border: "1px solid rgba(251, 113, 133, 0.3)",
            borderRadius: "8px",
            padding: "9px 12px",
          }}
        >
          {error}
        </div>
      )}

      {/* Action Buttons */}
      <div style={{ display: "grid", gap: "8px" }}>
        {!isNativeIn && (
          <button type="button" onClick={() => handleAction("APPROVE")} className="btn-ghost" style={{ width: "100%" }}>
            1. Approve {inSymbol} for V4 Router
          </button>
        )}

        {isBuy ? (
          <button
            type="button"
            onClick={() => handleAction("SWAP")}
            className="btn-volt"
            style={{ width: "100%", padding: "14px 18px", fontSize: "14.5px" }}
          >
            {isNativeIn ? `Buy $${market.symbol} with ${inSymbol}` : `2. Swap ${inSymbol} → $${market.symbol}`}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => handleAction("SWAP")}
            style={{
              width: "100%",
              padding: "14px 18px",
              borderRadius: "var(--radius)",
              background: "linear-gradient(180deg, #fb7185 0%, #e11d48 100%)",
              color: "#ffffff",
              fontWeight: 800,
              fontSize: "14.5px",
              letterSpacing: "-0.01em",
              border: "1px solid rgba(251, 113, 133, 0.55)",
              boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.3), 0 8px 24px rgba(225, 29, 72, 0.25)",
              transition: "transform var(--dur-fast) var(--ease-out), filter var(--dur-fast) var(--ease-out)",
            }}
          >
            2. Sell ${market.symbol} → {outSymbol}
          </button>
        )}
      </div>

      <ReviewCalldataModal intent={intent} onClose={() => setIntent(null)} />
    </section>
  );
}
