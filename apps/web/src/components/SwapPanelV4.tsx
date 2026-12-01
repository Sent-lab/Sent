"use client";

import { useEffect, useMemo, useState } from "react";
import type { JSX } from "react";
import { erc20Abi, formatUnits, parseUnits } from "viem";
import {
  NATIVE_HYPE_ADDRESS,
  RELAY_BRIDGE_URL,
  findCuratedAsset,
} from "@sent/config";
import { sentRouterAbi } from "@sent/contracts";
import { buildApproveIntent, buildSwapIntent, type TransactionIntent } from "@sent/sdk";
import {
  formatUsdCompact,
  resolveUsdPrice,
  type AppConfig,
  type MarketView,
  type PriceSnapshot,
} from "../lib/api.ts";
import { getElysiumPublicClient } from "../lib/rpc.ts";
import { formatWalletError, useWallet } from "../lib/wallet.ts";
import { ReviewCalldataModal } from "./ReviewCalldataModal.tsx";

interface Props {
  readonly market: MarketView;
  readonly config: AppConfig;
  readonly prices?: PriceSnapshot | undefined;
}

const SLIPPAGE_PRESETS = [100, 300, 500] as const;
const HYPE_BUY_PRESETS = ["0.1", "0.5", "1", "5"] as const;
const STABLE_BUY_PRESETS = ["25", "100", "500", "1000"] as const;
const SELL_PCT_PRESETS = [25, 50, 75, 100] as const;
const NATIVE_HYPE_GAS_BUFFER = 10_000_000_000_000_000n; // 0.01 HYPE

function formatBalanceCompact(raw: bigint, decimals: number): string {
  if (raw <= 0n) return "0";
  const num = Number(formatUnits(raw, decimals));
  if (!Number.isFinite(num) || num <= 0) return "0";
  if (num >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(2)}B`;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 100_000) return `${(num / 1_000).toFixed(2)}K`;
  if (num < 0.0001) return "<0.0001";
  return num.toLocaleString("en-US", {
    minimumFractionDigits: num < 1 ? 4 : 0,
    maximumFractionDigits: 4,
  });
}

/** Floor-truncates a BigInt balance into an input string so 100% / MAX never rounds above actual balance. */
function formatBigIntForInput(raw: bigint, decimals: number, maxFrac = 6): string {
  if (raw <= 0n) return "0";
  const full = formatUnits(raw, decimals);
  const [whole = "0", frac = ""] = full.split(".");
  if (!frac) return whole;
  const keep = Math.min(decimals, maxFrac);
  const clipped = frac.slice(0, keep).replace(/0+$/, "");
  if (clipped.length > 0) return `${whole}.${clipped}`;
  if (whole !== "0") return whole;
  return full.replace(/0+$/, "");
}

export function SwapPanelV4({ market, config, prices }: Props): JSX.Element {
  const wallet = useWallet();
  const quoteAsset = useMemo(() => findCuratedAsset(market.quote), [market.quote]);
  const isStableQuote =
    quoteAsset?.kind === "stable" ||
    market.quoteSymbol.toUpperCase().includes("USD") ||
    market.quoteDecimals === 6;

  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [amount, setAmount] = useState(isStableQuote ? "100" : "1");
  const [slippageBps, setSlippageBps] = useState<number>(300);
  const [quotedOut, setQuotedOut] = useState<bigint | null>(null);
  const [quotedProtocolFee, setQuotedProtocolFee] = useState<bigint | null>(null);
  const [quotedVaultFee, setQuotedVaultFee] = useState<bigint | null>(null);
  const [quoteError, setQuoteError] = useState<boolean>(false);
  const [quoteAttempt, setQuoteAttempt] = useState<number>(0);
  const [quoting, setQuoting] = useState(false);
  const [intent, setIntent] = useState<TransactionIntent | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Live connected wallet balances, ERC-20 allowances & native HYPE gas balance
  const [nativeHypeBalance, setNativeHypeBalance] = useState<bigint | null>(null);
  const [quoteBalance, setQuoteBalance] = useState<bigint | null>(null);
  const [tokenBalance, setTokenBalance] = useState<bigint | null>(null);
  const [quoteAllowance, setQuoteAllowance] = useState<bigint | null>(null);
  const [tokenAllowance, setTokenAllowance] = useState<bigint | null>(null);
  const [balanceTick, setBalanceTick] = useState<number>(0);

  // Opt-in 1-click Instant Swap mode (skips ReviewCalldataModal when enabled)
  const [instantSwap, setInstantSwap] = useState<boolean>(false);
  const [instantStatus, setInstantStatus] = useState<
    | { readonly state: "signing" }
    | { readonly state: "pending"; readonly hash: `0x${string}` }
    | { readonly state: "confirmed"; readonly hash: `0x${string}` }
    | { readonly state: "reverted"; readonly hash: `0x${string}` }
    | { readonly state: "timeout"; readonly hash: `0x${string}` }
    | null
  >(null);

  useEffect(() => {
    try {
      if (typeof window !== "undefined" && window.localStorage.getItem("sent.instantSwap") === "1") {
        setInstantSwap(true);
      }
    } catch {
      // Ignore restricted storage
    }
  }, []);

  const toggleInstantSwap = () => {
    setInstantSwap((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("sent.instantSwap", next ? "1" : "0");
      } catch {
        // Ignore restricted storage
      }
      return next;
    });
  };

  const isBuy = side === "BUY";
  const inSymbol = isBuy ? market.quoteSymbol : market.symbol;
  const outSymbol = isBuy ? market.symbol : market.quoteSymbol;
  const inDecimals = isBuy ? market.quoteDecimals : 18;
  const outDecimals = isBuy ? 18 : market.quoteDecimals;
  const isNativeQuote = market.quote.toLowerCase() === NATIVE_HYPE_ADDRESS;
  const isNativeIn = isBuy && isNativeQuote;
  const zeroForOne = isBuy ? !market.tokenIs0 : market.tokenIs0;

  const poolKey = useMemo(
    () => ({
      currency0: market.tokenIs0 ? market.token : market.quote,
      currency1: market.tokenIs0 ? market.quote : market.token,
      fee: 0,
      tickSpacing: quoteAsset?.tickSpacing ?? 200,
      hooks: config.contracts.hook ?? ("0x0000000000000000000000000000000000000000" as `0x${string}`),
    }),
    [market.tokenIs0, market.token, market.quote, quoteAsset?.tickSpacing, config.contracts.hook],
  );

  // Fetch connected wallet balances, gas HYPE, and router allowances on mount, every 20s, and after tx
  useEffect(() => {
    const account = wallet.address;
    // Always clear previous account's balances & allowances immediately on account/asset change
    setNativeHypeBalance(null);
    setQuoteBalance(null);
    setTokenBalance(null);
    setQuoteAllowance(null);
    setTokenAllowance(null);
    if (!account) {
      return;
    }

    const client = getElysiumPublicClient(config.chainId);
    const router = config.contracts.router;
    let alive = true;

    const fetchBalances = async () => {
      try {
        const [hypeBal, qBal, tBal, qAllow, tAllow] = await Promise.all([
          client.getBalance({ address: account }),
          isNativeQuote
            ? client.getBalance({ address: account })
            : client.readContract({
                address: market.quote,
                abi: erc20Abi,
                functionName: "balanceOf",
                args: [account],
              }),
          client.readContract({
            address: market.token,
            abi: erc20Abi,
            functionName: "balanceOf",
            args: [account],
          }),
          !isNativeQuote && router
            ? client.readContract({
                address: market.quote,
                abi: erc20Abi,
                functionName: "allowance",
                args: [account, router],
              })
            : Promise.resolve(null),
          router
            ? client.readContract({
                address: market.token,
                abi: erc20Abi,
                functionName: "allowance",
                args: [account, router],
              })
            : Promise.resolve(null),
        ]);
        if (alive) {
          setNativeHypeBalance(hypeBal);
          setQuoteBalance(qBal);
          setTokenBalance(tBal);
          setQuoteAllowance(qAllow);
          setTokenAllowance(tAllow);
        }
      } catch {
        // Keep last known balances on transient RPC failure
      }
    };

    void fetchBalances();
    const timer = setInterval(() => void fetchBalances(), 20_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [wallet.address, market.quote, market.token, isNativeQuote, config.chainId, config.contracts.router, balanceTick]);

  const parsedRawIn = useMemo<bigint>(() => {
    const trimmed = amount.trim();
    if (!trimmed || !/^\d+(\.\d+)?$/.test(trimmed)) return 0n;
    const dotIdx = trimmed.indexOf(".");
    if (dotIdx !== -1 && trimmed.length - dotIdx - 1 > inDecimals) return 0n;
    try {
      const val = parseUnits(trimmed, inDecimals);
      return val > 0n ? val : 0n;
    } catch {
      return 0n;
    }
  }, [amount, inDecimals]);

  // Live on-chain V4 quote via SentRouter.quoteExactIn so minAmountOut enforces real slippage protection
  useEffect(() => {
    const router = config.contracts.router;
    if (!router || parsedRawIn <= 0n) {
      setQuotedOut(null);
      setQuotedProtocolFee(null);
      setQuotedVaultFee(null);
      setQuoteError(false);
      setQuoting(false);
      return;
    }

    let cancelled = false;
    setQuoting(true);
    setQuoteError(false);
    const timer = setTimeout(() => {
      const client = getElysiumPublicClient(config.chainId);
      void client
        .simulateContract({
          address: router,
          abi: sentRouterAbi,
          functionName: "quoteExactIn",
          args: [poolKey, zeroForOne, parsedRawIn],
        })
        .then(({ result }) => {
          if (!cancelled) {
            const [amountOut, protocolFee, vaultFee] = result;
            setQuotedOut(amountOut);
            setQuotedProtocolFee(protocolFee);
            setQuotedVaultFee(vaultFee);
            setQuoteError(amountOut <= 0n);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setQuotedOut(null);
            setQuotedProtocolFee(null);
            setQuotedVaultFee(null);
            setQuoteError(true);
          }
        })
        .finally(() => {
          if (!cancelled) setQuoting(false);
        });
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [parsedRawIn, zeroForOne, poolKey, config.contracts.router, config.chainId, quoteAttempt]);

  const minOut: bigint | null =
    !quoting && quotedOut !== null && quotedOut > 0n
      ? (quotedOut * BigInt(10_000 - slippageBps)) / 10_000n || 1n
      : null;

  const formattedQuoteOut =
    quotedOut !== null && quotedOut > 0n
      ? `${Number(formatUnits(quotedOut, outDecimals)).toLocaleString("en-US", { maximumFractionDigits: outDecimals === 18 && isBuy ? 2 : 6 })} ${outSymbol}`
      : `— ${outSymbol}`;

  const formattedMinOut =
    minOut !== null
      ? `${Number(formatUnits(minOut, outDecimals)).toLocaleString("en-US", { maximumFractionDigits: outDecimals === 18 && isBuy ? 2 : 6 })} ${outSymbol}`
      : `— ${outSymbol}`;

  // Live $USD estimates for input & output amounts
  const quoteUsd = useMemo(
    () => resolveUsdPrice(prices, market.quote, market.quoteSymbol),
    [prices, market.quote, market.quoteSymbol],
  );

  const inputUsdDisplay = useMemo(() => {
    if (quoteUsd === null || parsedRawIn <= 0n) return null;
    if (isBuy) {
      const q = Number(formatUnits(parsedRawIn, market.quoteDecimals));
      return formatUsdCompact(q * quoteUsd);
    }
    if (!Number.isFinite(market.priceQuote) || market.priceQuote <= 0) return null;
    const t = Number(formatUnits(parsedRawIn, 18));
    return formatUsdCompact(t * market.priceQuote * quoteUsd);
  }, [quoteUsd, parsedRawIn, isBuy, market.quoteDecimals, market.priceQuote]);

  const outputUsdDisplay = useMemo(() => {
    if (quoteUsd === null || quoting || quotedOut === null || quotedOut <= 0n) return null;
    if (isBuy) {
      if (!Number.isFinite(market.priceQuote) || market.priceQuote <= 0) return null;
      const t = Number(formatUnits(quotedOut, 18));
      return formatUsdCompact(t * market.priceQuote * quoteUsd);
    }
    const q = Number(formatUnits(quotedOut, market.quoteDecimals));
    return formatUsdCompact(q * quoteUsd);
  }, [quoteUsd, quoting, quotedOut, isBuy, market.quoteDecimals, market.priceQuote]);

  // Live Price Impact % comparing pure AMM execution price (net of protocol/vault swap taxes) vs spot priceQuote
  const priceImpactPct = useMemo<number | null>(() => {
    if (quoting || quotedOut === null || quotedOut <= 0n || parsedRawIn <= 0n) return null;
    const spotPrice = market.priceQuote;
    if (!Number.isFinite(spotPrice) || spotPrice <= 0) return null;
    const totalFees = (quotedProtocolFee ?? 0n) + (quotedVaultFee ?? 0n);
    if (isBuy) {
      const netQuoteInWei = parsedRawIn > totalFees ? parsedRawIn - totalFees : 0n;
      const quoteIn = Number(formatUnits(netQuoteInWei, market.quoteDecimals));
      const tokensOut = Number(formatUnits(quotedOut, 18));
      if (quoteIn <= 0 || tokensOut <= 0) return null;
      const effPrice = quoteIn / tokensOut;
      const impact = ((effPrice - spotPrice) / spotPrice) * 100;
      return Number.isFinite(impact) ? Math.max(0, impact) : null;
    }
    const tokensIn = Number(formatUnits(parsedRawIn, 18));
    const grossQuoteOutWei = quotedOut + totalFees;
    const quoteOut = Number(formatUnits(grossQuoteOutWei, market.quoteDecimals));
    if (tokensIn <= 0) return null;
    const effPrice = quoteOut / tokensIn;
    const impact = ((spotPrice - effPrice) / spotPrice) * 100;
    return Number.isFinite(impact) ? Math.max(0, impact) : null;
  }, [quoting, quotedOut, quotedProtocolFee, quotedVaultFee, parsedRawIn, market.priceQuote, market.quoteDecimals, isBuy]);

  const priceImpactColor =
    priceImpactPct === null
      ? "var(--text-dim)"
      : priceImpactPct > 5
        ? "var(--down)"
        : priceImpactPct >= 2
          ? "var(--warn)"
          : "var(--text-secondary)";

  // Derive live effective fee rates from quoteExactIn (captures active Anti-Sniper fees on BUY)
  const grossQuoteForFee =
    quotedOut !== null && quotedProtocolFee !== null && quotedVaultFee !== null
      ? isBuy
        ? parsedRawIn
        : quotedOut + quotedProtocolFee + quotedVaultFee
      : 0n;
  const baseVaultPctNum = market.creatorFeePips / 10_000;
  const baseProtocolPctNum = market.protocolFeePips / 10_000;
  const liveVaultPctNum =
    grossQuoteForFee > 0n && quotedVaultFee !== null
      ? Number((quotedVaultFee * 10_000n) / grossQuoteForFee) / 100
      : baseVaultPctNum;
  const liveProtocolPctNum =
    grossQuoteForFee > 0n && quotedProtocolFee !== null
      ? Number((quotedProtocolFee * 10_000n) / grossQuoteForFee) / 100
      : baseProtocolPctNum;
  const isAntiSniperFee = isBuy && grossQuoteForFee > 0n && liveVaultPctNum > baseVaultPctNum + 0.05;

  const vaultTaxPct = liveVaultPctNum.toFixed(2);
  const protocolFeePct = baseProtocolPctNum.toFixed(2);
  const activeBalance = isBuy ? quoteBalance : tokenBalance;
  const activeAllowance = isNativeIn ? null : isBuy ? quoteAllowance : tokenAllowance;
  const needsApproval =
    !isNativeIn && parsedRawIn > 0n && (activeAllowance === null || activeAllowance < parsedRawIn);
  const alreadyApproved =
    !isNativeIn && parsedRawIn > 0n && activeAllowance !== null && activeAllowance >= parsedRawIn;
  const insufficientBalance =
    Boolean(wallet.address) &&
    activeBalance !== null &&
    (parsedRawIn > activeBalance || (isNativeIn && parsedRawIn === activeBalance && activeBalance > 0n));
  const insufficientGas =
    Boolean(wallet.address) && nativeHypeBalance !== null && nativeHypeBalance === 0n;
  const instantBusy = instantStatus?.state === "signing" || instantStatus?.state === "pending";
  const canSwap =
    !quoting &&
    !instantBusy &&
    minOut !== null &&
    parsedRawIn > 0n &&
    !insufficientBalance &&
    !insufficientGas &&
    !needsApproval;
  const maxBuyableQuote =
    quoteBalance !== null
      ? isNativeQuote
        ? quoteBalance > NATIVE_HYPE_GAS_BUFFER
          ? quoteBalance - NATIVE_HYPE_GAS_BUFFER
          : 0n
        : quoteBalance
      : 0n;
  const hasSellBalance = Boolean(wallet.address) && tokenBalance !== null && tokenBalance > 0n;

  const handleApplyMaxBuy = () => {
    if (!wallet.address || maxBuyableQuote <= 0n) return;
    setAmount(formatBigIntForInput(maxBuyableQuote, market.quoteDecimals, isStableQuote ? 2 : 6));
  };

  const handleApplySellPct = (pct: number) => {
    if (!hasSellBalance || tokenBalance === null) return;
    const slice = pct === 100 ? tokenBalance : (tokenBalance * BigInt(pct)) / 100n;
    setAmount(formatBigIntForInput(slice, 18, 6));
  };

  const handleSwitchSide = (next: "BUY" | "SELL") => {
    setSide(next);
    setError(null);
    setQuotedOut(null);
    setQuotedProtocolFee(null);
    setQuotedVaultFee(null);
    setQuoteError(false);
    if (next === "BUY") {
      setAmount(isStableQuote ? "100" : "1");
    } else if (wallet.address && tokenBalance !== null && tokenBalance > 0n) {
      setAmount(formatBigIntForInput((tokenBalance * 50n) / 100n, 18, 6));
    } else {
      setAmount("100000");
    }
  };

  const dispatchIntent = async (nextIntent: TransactionIntent) => {
    if (!instantSwap || !wallet.address || wallet.wrongChain) {
      setIntent(nextIntent);
      return;
    }
    setError(null);
    setInstantStatus({ state: "signing" });
    try {
      const hash = await wallet.sendIntent(nextIntent);
      setInstantStatus({ state: "pending", hash });
      const receipt = await wallet.waitForReceipt(hash);
      if (receipt === "confirmed") {
        setInstantStatus({ state: "confirmed", hash });
        setBalanceTick((n) => n + 1);
        setQuoteAttempt((n) => n + 1);
      } else if (receipt === "reverted") {
        setInstantStatus({ state: "reverted", hash });
        setError("Transaction reverted on-chain. Try higher slippage or retry.");
      } else {
        setInstantStatus({ state: "timeout", hash });
      }
    } catch (err: unknown) {
      setInstantStatus(null);
      setError(formatWalletError(err, "Transaction failed — retry in wallet."));
    }
  };

  const handleAction = (kind: "APPROVE" | "SWAP") => {
    setError(null);
    setInstantStatus(null);
    if (!config.contracts.router) {
      setError("Router address not configured yet.");
      return;
    }
    const trimmed = amount.trim();
    if (!trimmed || !/^\d+(\.\d+)?$/.test(trimmed)) {
      setError("Enter a valid positive amount.");
      return;
    }
    const dotIdx = trimmed.indexOf(".");
    if (dotIdx !== -1 && trimmed.length - dotIdx - 1 > inDecimals) {
      setError(`Maximum ${inDecimals} decimal places for ${inSymbol}.`);
      return;
    }
    let rawIn: bigint;
    try {
      rawIn = parseUnits(trimmed, inDecimals);
    } catch {
      setError("Invalid amount.");
      return;
    }
    if (rawIn <= 0n) {
      setError("Enter an amount greater than 0.");
      return;
    }

    if (kind === "APPROVE") {
      void dispatchIntent(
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

    if (insufficientGas) {
      setError("You need native HYPE on Elysium to pay transaction gas.");
      return;
    }
    if (insufficientBalance) {
      setError(`Insufficient ${inSymbol} balance.`);
      return;
    }
    if (quoting || minOut === null) {
      setError("Wait for a valid V4 quote before swapping.");
      return;
    }

    const totalPct = (liveVaultPctNum + liveProtocolPctNum).toFixed(2);
    const feeBreakdown = isAntiSniperFee
      ? `${totalPct}% (${vaultTaxPct}% vault + anti-sniper + ${liveProtocolPctNum.toFixed(2)}% protocol)`
      : `${totalPct}% (${vaultTaxPct}% vault + ${liveProtocolPctNum.toFixed(2)}% protocol)`;
    void dispatchIntent(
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
        feeLabel: feeBreakdown,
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
      {/* Top Header + Instant Mode & Slippage Control */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <span className="eyebrow">V4 EXECUTION</span>
          <button
            type="button"
            onClick={toggleInstantSwap}
            aria-pressed={instantSwap}
            title="Skip review modal and sign swaps directly in your wallet"
            className="mono"
            style={{
              padding: "2px 7px",
              borderRadius: "999px",
              fontSize: "10px",
              fontWeight: 700,
              border: instantSwap ? "1px solid var(--volt-border)" : "1px solid var(--border)",
              background: instantSwap ? "var(--volt-dim)" : "rgba(255, 255, 255, 0.02)",
              color: instantSwap ? "var(--volt)" : "var(--text-dim)",
            }}
          >
            ⚡ {instantSwap ? "INSTANT ON" : "INSTANT"}
          </button>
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
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "8px",
            fontSize: "12px",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
            <span style={{ color: "var(--text-dim)", fontWeight: 600 }}>You Pay</span>
            {inputUsdDisplay && (
              <span className="mono num" style={{ color: "var(--text-secondary)", fontSize: "11px" }}>
                ≈ {inputUsdDisplay}
              </span>
            )}
          </div>

          {wallet.address ? (
            <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <span className="mono num" style={{ color: "var(--text-secondary)", fontSize: "11.5px" }}>
                Balance:{" "}
                <strong style={{ color: "var(--text)" }}>
                  {activeBalance !== null ? formatBalanceCompact(activeBalance, inDecimals) : "…"}
                </strong>{" "}
                {inSymbol}
              </span>
              {isBuy && (
                <button
                  type="button"
                  onClick={handleApplyMaxBuy}
                  disabled={maxBuyableQuote <= 0n}
                  title={isNativeQuote ? "Use max HYPE balance (reserves 0.01 HYPE for gas)" : `Use full ${inSymbol} balance`}
                  className="mono"
                  style={{
                    padding: "2px 6px",
                    borderRadius: "5px",
                    fontSize: "10px",
                    fontWeight: 800,
                    letterSpacing: "0.04em",
                    border: "1px solid var(--volt-border)",
                    background: "var(--volt-dim)",
                    color: "var(--volt)",
                    opacity: maxBuyableQuote <= 0n ? 0.4 : 1,
                    cursor: maxBuyableQuote <= 0n ? "not-allowed" : "pointer",
                  }}
                >
                  MAX
                </button>
              )}
            </div>
          ) : (
            <span className="mono" style={{ color: "var(--text-dim)", fontSize: "11px" }}>
              {inSymbol} {isNativeIn ? "· Native" : "· ERC-20"}
            </span>
          )}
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
            : SELL_PCT_PRESETS.map((pct) => {
                const expectedInput =
                  hasSellBalance && tokenBalance !== null
                    ? formatBigIntForInput(pct === 100 ? tokenBalance : (tokenBalance * BigInt(pct)) / 100n, 18, 6)
                    : null;
                const active = expectedInput !== null && amount.trim() === expectedInput;
                return (
                  <button
                    key={pct}
                    type="button"
                    disabled={!hasSellBalance}
                    onClick={() => handleApplySellPct(pct)}
                    title={
                      !wallet.address
                        ? "Connect wallet to sell by balance %"
                        : !hasSellBalance
                          ? `No $${market.symbol} balance in connected wallet`
                          : `Fill ${pct}% of your $${market.symbol} balance`
                    }
                    className="btn-subtle mono num"
                    style={{
                      padding: "6px 4px",
                      fontSize: "11.5px",
                      borderColor: active ? "rgba(251, 113, 133, 0.45)" : undefined,
                      background: active ? "var(--down-dim)" : undefined,
                      color: active ? "var(--down)" : undefined,
                      opacity: hasSellBalance ? 1 : 0.42,
                      cursor: hasSellBalance ? "pointer" : "not-allowed",
                    }}
                  >
                    {pct}%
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
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "8px" }}>
          <span style={{ color: "var(--text-dim)" }}>Est. Receive</span>
          <div style={{ display: "grid", justifyItems: "end", gap: "1px" }}>
            <span className="mono num" style={{ fontWeight: 700, fontSize: "13px", color: isBuy ? "var(--volt)" : "var(--text)" }}>
              {quoting ? "Quoting V4…" : formattedQuoteOut}
            </span>
            {outputUsdDisplay && !quoting && (
              <span className="mono num" style={{ fontSize: "10.5px", color: "var(--text-dim)" }}>
                ≈ {outputUsdDisplay}
              </span>
            )}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <span style={{ color: "var(--text-dim)" }}>Min Received ({(slippageBps / 100).toFixed(0)}% slip)</span>
          <span className="mono num" style={{ color: "var(--text-secondary)", fontWeight: 600 }}>
            {quoting ? "…" : formattedMinOut}
          </span>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <span style={{ color: "var(--text-dim)" }}>Price Impact</span>
          <span
            className="mono num"
            style={{
              color: priceImpactColor,
              fontWeight: priceImpactPct !== null && priceImpactPct >= 2 ? 700 : 500,
            }}
          >
            {quoting
              ? "…"
              : priceImpactPct === null
                ? "—"
                : priceImpactPct < 0.01
                  ? "< 0.01%"
                  : `${priceImpactPct.toFixed(2)}%`}
          </span>
        </div>

        <div style={{ height: "1px", background: "rgba(255, 255, 255, 0.06)", margin: "2px 0" }} />

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <span style={{ color: isAntiSniperFee ? "var(--warn)" : "var(--text-dim)" }}>
            {isAntiSniperFee ? "Vault + Anti-Sniper" : "Vault Tax"}
          </span>
          <span className="mono num" style={{ color: isAntiSniperFee ? "var(--warn)" : "var(--text-secondary)", fontWeight: isAntiSniperFee ? 700 : 400 }}>
            {vaultTaxPct}% {isAntiSniperFee ? "· Live" : market.feeLocked ? "· Locked" : "· Lower-Only"}
          </span>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <span style={{ color: "var(--text-dim)" }}>Protocol Fee</span>
          <span className="mono" style={{ color: "var(--text-secondary)" }}>
            {protocolFeePct}% → 50% $SENT Burn
          </span>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <span style={{ color: "var(--text-dim)" }}>Route</span>
          <span className="mono" style={{ color: "var(--up)", fontWeight: 600 }}>
            Uniswap V4 Direct Pool
          </span>
        </div>
      </div>

      {!quoting && quoteError && parsedRawIn > 0n && (
        <div
          style={{
            color: "var(--warn)",
            fontSize: "12px",
            background: "var(--warn-dim)",
            border: "1px solid rgba(251, 191, 36, 0.35)",
            borderRadius: "8px",
            padding: "9px 12px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "10px",
          }}
        >
          <span>Quote unavailable — check pool liquidity or retry</span>
          <button
            type="button"
            onClick={() => setQuoteAttempt((n) => n + 1)}
            className="btn-subtle mono"
            style={{ padding: "4px 9px", fontSize: "11px", color: "var(--warn)", borderColor: "rgba(251, 191, 36, 0.45)", flexShrink: 0 }}
          >
            Retry
          </button>
        </div>
      )}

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

      <style>{`
        .btn-sell-v4 {
          width: 100%;
          padding: 14px 18px;
          border-radius: var(--radius);
          background: linear-gradient(180deg, #fb7185 0%, #e11d48 100%);
          color: #ffffff;
          font-weight: 800;
          font-size: 14.5px;
          letter-spacing: -0.01em;
          border: 1px solid rgba(251, 113, 133, 0.55);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.3), 0 8px 24px rgba(225, 29, 72, 0.25);
          transition: transform var(--dur-fast) var(--ease-out), filter var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
        }
        .btn-sell-v4:hover:not(:disabled) {
          transform: translateY(-1px);
          filter: brightness(1.06);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.4), 0 12px 28px rgba(225, 29, 72, 0.38);
        }
        .btn-sell-v4:active:not(:disabled) {
          transform: translateY(0);
        }
        .btn-sell-v4:disabled {
          opacity: 0.45;
          cursor: not-allowed;
          box-shadow: none;
        }
      `}</style>

      {insufficientGas && (
        <div
          style={{
            color: "var(--warn)",
            fontSize: "12px",
            background: "var(--warn-dim)",
            border: "1px solid rgba(251, 191, 36, 0.35)",
            borderRadius: "8px",
            padding: "9px 12px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "10px",
          }}
        >
          <span>0 HYPE for gas on Elysium</span>
          <a
            href={RELAY_BRIDGE_URL}
            target="_blank"
            rel="noreferrer"
            className="mono"
            style={{ color: "var(--volt)", fontWeight: 700, fontSize: "11px", whiteSpace: "nowrap" }}
          >
            Bridge HYPE ↗
          </a>
        </div>
      )}

      {instantStatus && (
        <div
          className="mono"
          style={{
            fontSize: "11.5px",
            padding: "8px 12px",
            borderRadius: "8px",
            border:
              instantStatus.state === "confirmed"
                ? "1px solid rgba(52, 211, 153, 0.4)"
                : instantStatus.state === "reverted"
                  ? "1px solid rgba(251, 113, 133, 0.4)"
                  : instantStatus.state === "timeout"
                    ? "1px solid rgba(251, 191, 36, 0.4)"
                    : "1px solid var(--volt-border)",
            background:
              instantStatus.state === "confirmed"
                ? "rgba(52, 211, 153, 0.08)"
                : instantStatus.state === "reverted"
                  ? "var(--down-dim)"
                  : instantStatus.state === "timeout"
                    ? "rgba(251, 191, 36, 0.08)"
                    : "var(--volt-dim)",
            color:
              instantStatus.state === "confirmed"
                ? "var(--up)"
                : instantStatus.state === "reverted"
                  ? "var(--down)"
                  : instantStatus.state === "timeout"
                    ? "var(--warn)"
                    : "var(--volt)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <span>
            {instantStatus.state === "signing"
              ? "Confirm in wallet…"
              : instantStatus.state === "pending"
                ? "Confirming on Elysium…"
                : instantStatus.state === "confirmed"
                  ? "✓ Confirmed on Elysium"
                  : instantStatus.state === "timeout"
                    ? "Submitted — check Explorer for final status"
                    : "Transaction reverted"}
          </span>
          {"hash" in instantStatus && (
            <a
              href={`https://elysium.kinetiq.xyz/explorer/tx/${instantStatus.hash}`}
              target="_blank"
              rel="noreferrer"
              style={{ textDecoration: "underline", fontWeight: 700 }}
            >
              View Tx ↗
            </a>
          )}
        </div>
      )}

      {/* Action Buttons */}
      <div style={{ display: "grid", gap: "8px" }}>
        {!isNativeIn && needsApproval && (
          <button
            type="button"
            disabled={instantBusy || insufficientGas || insufficientBalance}
            onClick={() => handleAction("APPROVE")}
            className="btn-ghost"
            style={{ width: "100%", borderColor: "var(--volt-border)", color: "var(--volt)" }}
          >
            1. Approve {inSymbol} for V4 Router
          </button>
        )}

        {alreadyApproved && (
          <div
            className="mono"
            style={{
              fontSize: "11px",
              color: "var(--up)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "6px",
            }}
          >
            <span>✓ {inSymbol} Approved for V4 Router</span>
          </div>
        )}

        {isBuy ? (
          <button
            type="button"
            disabled={!canSwap}
            onClick={() => handleAction("SWAP")}
            className="btn-volt"
            style={{ width: "100%", padding: "14px 18px", fontSize: "14.5px" }}
          >
            {instantBusy
              ? "Submitting…"
              : quoting
                ? "Quoting…"
                : insufficientGas
                  ? "Need HYPE for Gas"
                  : insufficientBalance
                    ? `Insufficient ${inSymbol} Balance`
                    : Boolean(wallet.address) && needsApproval
                      ? `Approve ${inSymbol} First`
                      : isNativeIn || alreadyApproved
                        ? `Buy $${market.symbol} with ${inSymbol}`
                        : `2. Swap ${inSymbol} → $${market.symbol}`}
          </button>
        ) : (
          <button
            type="button"
            disabled={!canSwap}
            onClick={() => handleAction("SWAP")}
            className="btn-sell-v4"
          >
            {instantBusy
              ? "Submitting…"
              : quoting
                ? "Quoting…"
                : insufficientGas
                  ? "Need HYPE for Gas"
                  : insufficientBalance
                    ? `Insufficient $${market.symbol} Balance`
                    : Boolean(wallet.address) && needsApproval
                      ? `Approve $${market.symbol} First`
                      : alreadyApproved
                        ? `Sell $${market.symbol} → ${outSymbol}`
                        : `2. Sell $${market.symbol} → ${outSymbol}`}
          </button>
        )}
      </div>

      <ReviewCalldataModal
        intent={intent}
        onClose={() => setIntent(null)}
        onSuccess={() => {
          setBalanceTick((n) => n + 1);
          setQuoteAttempt((n) => n + 1);
        }}
      />
    </section>
  );
}
