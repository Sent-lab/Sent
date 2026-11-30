"use client";

import { useEffect, useMemo, useState } from "react";
import { createPublicClient, formatUnits, http, parseUnits } from "viem";
import { ELYSIUM_MAINNET_RPC, ELYSIUM_TESTNET_CHAIN_ID, ELYSIUM_TESTNET_RPC, NATIVE_HYPE_ADDRESS } from "@sent/config";
import { sentRouterAbi } from "@sent/contracts";
import { buildApproveIntent, buildSwapIntent, type TransactionIntent } from "@sent/sdk";
import type { AppConfig, MarketView } from "../lib/api.ts";
import { ReviewCalldataModal } from "./ReviewCalldataModal.tsx";
import type { JSX } from "react";

interface Props {
  readonly market: MarketView;
  readonly config: AppConfig;
}

const SLIPPAGE_PRESETS = [100, 300, 500] as const;

export function SwapPanelV4({ market, config }: Props): JSX.Element {
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [amount, setAmount] = useState("1");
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
        feeLabel: `${totalPct}% (${(market.creatorFeePips / 10_000).toFixed(2)}% vault + 0.40% protocol)`,
      }),
    );
  };

  return (
    <div
      style={{
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: "14px",
        padding: "18px",
        display: "grid",
        gap: "12px",
      }}
    >
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
        <button
          type="button"
          onClick={() => setSide("BUY")}
          style={{
            padding: "10px",
            borderRadius: "8px",
            border: "none",
            fontWeight: 700,
            cursor: "pointer",
            background: isBuy ? "var(--volt)" : "var(--bg)",
            color: isBuy ? "#050607" : "var(--text-dim)",
          }}
        >
          Buy {market.symbol}
        </button>
        <button
          type="button"
          onClick={() => setSide("SELL")}
          style={{
            padding: "10px",
            borderRadius: "8px",
            border: "none",
            fontWeight: 700,
            cursor: "pointer",
            background: !isBuy ? "var(--down)" : "var(--bg)",
            color: !isBuy ? "#050607" : "var(--text-dim)",
          }}
        >
          Sell {market.symbol}
        </button>
      </div>

      <label style={{ display: "grid", gap: "6px", fontSize: "12px", color: "var(--text-dim)" }}>
        Amount ({inSymbol})
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          style={{
            background: "var(--bg)",
            border: "1px solid var(--border-strong)",
            borderRadius: "8px",
            padding: "12px",
            color: "var(--text)",
            fontSize: "16px",
            fontVariantNumeric: "tabular-nums",
          }}
        />
      </label>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12px", color: "var(--text-dim)" }}>
        <span>
          Est. Receive:{" "}
          <strong style={{ color: "var(--text)", fontVariantNumeric: "tabular-nums" }}>
            {quoting
              ? "Quoting..."
              : quotedOut !== null
                ? `${Number(formatUnits(quotedOut, outDecimals)).toLocaleString("en-US", { maximumFractionDigits: 4 })} ${outSymbol}`
                : `— ${outSymbol}`}
          </strong>
        </span>
        <span style={{ display: "inline-flex", gap: "4px", alignItems: "center" }}>
          {SLIPPAGE_PRESETS.map((bps) => (
            <button
              key={bps}
              type="button"
              onClick={() => setSlippageBps(bps)}
              style={{
                padding: "3px 6px",
                borderRadius: "6px",
                border: "1px solid var(--border-strong)",
                background: slippageBps === bps ? "var(--volt-dim)" : "transparent",
                color: slippageBps === bps ? "var(--volt)" : "var(--text-dim)",
                fontSize: "11px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {(bps / 100).toFixed(0)}%
            </button>
          ))}
        </span>
      </div>

      {error && <div style={{ color: "var(--down)", fontSize: "12px" }}>{error}</div>}

      <div style={{ display: "grid", gap: "8px" }}>
        {!isNativeIn && (
          <button
            type="button"
            onClick={() => handleAction("APPROVE")}
            style={{
              padding: "10px",
              borderRadius: "8px",
              border: "1px solid var(--border-strong)",
              background: "transparent",
              color: "var(--text)",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            1. Approve {inSymbol}
          </button>
        )}
        <button
          type="button"
          onClick={() => handleAction("SWAP")}
          style={{
            padding: "12px",
            borderRadius: "8px",
            border: "none",
            background: isBuy ? "var(--volt)" : "var(--down)",
            color: "#050607",
            fontWeight: 800,
            fontSize: "14px",
            cursor: "pointer",
          }}
        >
          {isBuy ? `Swap ${inSymbol} → ${outSymbol}` : `Sell ${inSymbol} → ${outSymbol}`}
        </button>
      </div>

      <ReviewCalldataModal intent={intent} onClose={() => setIntent(null)} />
    </div>
  );
}
