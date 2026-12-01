"use client";

import { useEffect, useState } from "react";
import type { JSX } from "react";
import { useRouter } from "next/navigation";
import { erc20Abi, formatUnits } from "viem";
import { findCuratedAsset } from "@sent/config";
import {
  sentFactoryAbi,
  sentHookAbi,
  sentRouterAbi,
  sentVaultAbi,
} from "@sent/contracts";
import {
  buildClaimCreatorFeesIntent,
  buildClaimDividendsIntent,
  buildFlushVaultIntent,
  buildLockFeeIntent,
  buildLowerFeeIntent,
  type TransactionIntent,
} from "@sent/sdk";
import type { AppConfig, MarketView } from "../lib/api.ts";
import { getElysiumPublicClient } from "../lib/rpc.ts";
import { formatWalletError, useWallet } from "../lib/wallet.ts";
import { ReviewCalldataModal } from "./ReviewCalldataModal.tsx";

interface Props {
  readonly market: MarketView;
  readonly config: AppConfig;
}

const VAULT_MAGNITUDE = 10n ** 30n; // Matches SentVault.MAGNITUDE (1e30)
const FLUSH_SLIPPAGE_BPS = 300n; // 3% MEV slippage protection

function applySlippageGuard(quotedOut: bigint): bigint {
  if (quotedOut <= 0n) return 0n;
  const guarded = (quotedOut * (10_000n - FLUSH_SLIPPAGE_BPS)) / 10_000n;
  return guarded > 0n ? guarded : 1n;
}

/** Pure BigInt string-slicing formatter: preserves full precision and never renders non-zero dust as 0.000000. */
function formatPreciseBalance(amount: bigint, decimals: number, symbol: string, fracDigits = 6): string {
  const zeroFrac = "0".repeat(fracDigits);
  if (amount === 0n) return `0.${zeroFrac} ${symbol}`;
  const raw = formatUnits(amount, decimals);
  const [whole = "0", frac = ""] = raw.split(".");
  const slicedFrac = frac.padEnd(fracDigits, "0").slice(0, fracDigits);
  if (whole === "0" && slicedFrac === zeroFrac) {
    return `< 0.${"0".repeat(Math.max(0, fracDigits - 1))}1 ${symbol}`;
  }
  const groupedWhole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${groupedWhole}.${slicedFrac} ${symbol}`;
}

function formatCountdown(seconds: number): string {
  if (seconds <= 0) return "0m 00s";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

export function DividendClaimCard({ market, config }: Props): JSX.Element | null {
  const wallet = useWallet();
  const [pendingDiv, setPendingDiv] = useState<bigint>(0n);
  const [divSnapshotMs, setDivSnapshotMs] = useState<number>(0);
  const [holderBalance, setHolderBalance] = useState<bigint>(0n);
  const [claimableCreator, setClaimableCreator] = useState<bigint>(0n);

  const [pendingHookFees, setPendingHookFees] = useState<bigint>(0n);
  const [pendingBuffer, setPendingBuffer] = useState<bigint>(0n);
  const [periodFinish, setPeriodFinish] = useState<number>(0);
  const [rewardRateScaled, setRewardRateScaled] = useState<bigint>(0n);
  const [eligibleSupply, setEligibleSupply] = useState<bigint>(0n);
  const [unallocatedDividends, setUnallocatedDividends] = useState<bigint>(0n);
  const [nowSec, setNowSec] = useState<number>(() => Math.floor(Date.now() / 1000));

  const router = useRouter();
  const [intent, setIntent] = useState<TransactionIntent | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [quotingFlush, setQuotingFlush] = useState(false);
  const [flushError, setFlushError] = useState<string | null>(null);

  const currentTaxPct = market.creatorFeePips / 10_000;
  const [lowerTaxInput, setLowerTaxInput] = useState<string>(() =>
    Math.max(0, Number((currentTaxPct - 1).toFixed(2))).toString(),
  );
  const [lowerTaxError, setLowerTaxError] = useState<string | null>(null);

  const rewardMeta = findCuratedAsset(market.rewardToken);
  const rewardDec = rewardMeta?.decimals ?? market.quoteDecimals;

  const client = getElysiumPublicClient(config.chainId);

  // 1-second UI tick for active 1h stream countdown & live interpolated holder accrual
  useEffect(() => {
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1_000);
    return () => clearInterval(id);
  }, []);

  // Poll on-chain vault telemetry (always) + connected wallet claims (when connected)
  useEffect(() => {
    if (!market.vault) {
      setPendingDiv(0n);
      setClaimableCreator(0n);
      setHolderBalance(0n);
      return;
    }
    const vaultAddress = market.vault;
    const hookAddress = config.contracts.hook;
    const account = wallet.address;
    let alive = true;

    const refresh = async () => {
      try {
        const [hookFees, buf, pFinish, rateScaled, eligSupply, unalloc] = await Promise.all([
          hookAddress
            ? client.readContract({
                address: hookAddress,
                abi: sentHookAbi,
                functionName: "pendingVaultFees",
                args: [market.poolId],
              })
            : Promise.resolve(0n),
          client.readContract({
            address: vaultAddress,
            abi: sentVaultAbi,
            functionName: "pendingQuoteBuffer",
          }),
          client.readContract({
            address: vaultAddress,
            abi: sentVaultAbi,
            functionName: "periodFinish",
          }),
          client.readContract({
            address: vaultAddress,
            abi: sentVaultAbi,
            functionName: "rewardRateScaled",
          }),
          client.readContract({
            address: vaultAddress,
            abi: sentVaultAbi,
            functionName: "eligibleSupply",
          }),
          client.readContract({
            address: vaultAddress,
            abi: sentVaultAbi,
            functionName: "unallocatedDividends",
          }),
        ]);

        if (!alive) return;
        setPendingHookFees(hookFees);
        setPendingBuffer(buf);
        setPeriodFinish(Number(pFinish));
        setRewardRateScaled(rateScaled);
        setEligibleSupply(eligSupply);
        setUnallocatedDividends(unalloc);

        if (account) {
          const [div, creatorAmt, bal] = await Promise.all([
            client.readContract({
              address: vaultAddress,
              abi: sentVaultAbi,
              functionName: "pendingDividends",
              args: [account],
            }),
            client.readContract({
              address: vaultAddress,
              abi: sentVaultAbi,
              functionName: "claimableCreator",
              args: [account],
            }),
            client.readContract({
              address: market.token,
              abi: erc20Abi,
              functionName: "balanceOf",
              args: [account],
            }),
          ]);
          if (alive) {
            setPendingDiv(div);
            setDivSnapshotMs(Date.now());
            setClaimableCreator(creatorAmt);
            setHolderBalance(bal);
          }
        } else {
          setPendingDiv(0n);
          setClaimableCreator(0n);
          setHolderBalance(0n);
        }
      } catch {
        // Ignore transient RPC read errors
      }
    };

    void refresh();
    const timer = setInterval(() => void refresh(), 15_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [market.vault, market.poolId, market.token, wallet.address, config.contracts.hook, client, refreshNonce]);

  if (!market.vault) return null;

  const vaultAddress = market.vault;
  const isCreator = wallet.address?.toLowerCase() === market.creator.toLowerCase();
  const needsSwap =
    market.buybackBurnBps > 0 ||
    (market.holderBps > 0 && market.rewardToken.toLowerCase() !== market.quote.toLowerCase());
  const canFlush = isCreator || !needsSwap;
  const canLowerTax =
    isCreator && Boolean(config.contracts.hook) && !market.feeLocked && market.creatorFeePips > 0;

  const pendingTotal = pendingHookFees + pendingBuffer;
  const canActivateUnalloc = unallocatedDividends > 0n && eligibleSupply > 0n;
  const flushable = pendingTotal > 0n || canActivateUnalloc;

  // Live per-second holder dividend interpolation matching SentVault.rewardPerToken()
  const streamRemainingSec = Math.max(0, periodFinish - nowSec);
  const livePendingDiv = (() => {
    if (
      !wallet.address ||
      holderBalance === 0n ||
      eligibleSupply === 0n ||
      rewardRateScaled === 0n ||
      divSnapshotMs === 0 ||
      periodFinish === 0
    ) {
      return pendingDiv;
    }
    const snapSec = Math.floor(divSnapshotMs / 1000);
    const effectiveNow = Math.min(nowSec, periodFinish);
    if (effectiveNow <= snapSec) return pendingDiv;
    const dt = BigInt(effectiveNow - snapSec);
    const deltaRpt = (dt * rewardRateScaled) / eligibleSupply;
    return pendingDiv + (holderBalance * deltaRpt) / VAULT_MAGNITUDE;
  })();

  const streamHourlyReward =
    streamRemainingSec > 0 && rewardRateScaled > 0n
      ? (rewardRateScaled * 3600n) / VAULT_MAGNITUDE
      : 0n;

  const divFormatted = formatPreciseBalance(livePendingDiv, rewardDec, market.rewardSymbol);
  const creatorFormatted = formatPreciseBalance(
    claimableCreator,
    market.quoteDecimals,
    market.quoteSymbol,
  );
  const pendingVaultFormatted = formatPreciseBalance(
    pendingTotal,
    market.quoteDecimals,
    market.quoteSymbol,
    4,
  );

  const creatorPct = market.creatorBps / 100;
  const burnPct = market.buybackBurnBps / 100;
  const holderPct = market.holderBps / 100;

  const handleFlush = async () => {
    setFlushError(null);
    if (!flushable) return;

    // Pure pass-through vault (no AMM swap): no slippage quote needed
    if (!needsSwap) {
      setIntent(
        buildFlushVaultIntent({
          chainId: config.chainId,
          vault: vaultAddress,
          minBuybackOut: 0n,
          minRewardOut: 0n,
        }),
      );
      return;
    }

    if (!config.contracts.router || !config.contracts.hook || !config.contracts.factory) {
      setFlushError("Router or factory address unavailable for MEV slippage quote.");
      return;
    }

    setQuotingFlush(true);
    try {
      const [freshHookFees, freshBuf, maxChunk] = await Promise.all([
        client.readContract({
          address: config.contracts.hook,
          abi: sentHookAbi,
          functionName: "pendingVaultFees",
          args: [market.poolId],
        }),
        client.readContract({
          address: vaultAddress,
          abi: sentVaultAbi,
          functionName: "pendingQuoteBuffer",
        }),
        client.readContract({
          address: config.contracts.factory,
          abi: sentFactoryAbi,
          functionName: "maxSwapChunk",
          args: [market.quote],
        }),
      ]);

      const available = freshHookFees + freshBuf;
      const pulled = maxChunk > 0n && available > maxChunk ? maxChunk : available;

      const creatorAlloc = (pulled * BigInt(market.creatorBps)) / 10_000n;
      let buybackQuote = (pulled * BigInt(market.buybackBurnBps)) / 10_000n;
      let holderQuote = pulled - creatorAlloc - buybackQuote;
      if (market.holderBps === 0 && holderQuote > 0n) {
        if (market.buybackBurnBps > 0) buybackQuote += holderQuote;
        holderQuote = 0n;
      }

      let minBuybackOut = 0n;
      let minRewardOut = 0n;

      if (buybackQuote > 0n) {
        const poolKey = await client.readContract({
          address: config.contracts.hook,
          abi: sentHookAbi,
          functionName: "getPoolKey",
          args: [market.poolId],
        });
        const sim = await client.simulateContract({
          address: config.contracts.router,
          abi: sentRouterAbi,
          functionName: "quoteExactIn",
          args: [poolKey, !market.tokenIs0, buybackQuote],
        });
        minBuybackOut = applySlippageGuard(sim.result[0]);
      }

      if (holderQuote > 0n && market.rewardToken.toLowerCase() !== market.quote.toLowerCase()) {
        const route = await client.readContract({
          address: config.contracts.factory,
          abi: sentFactoryAbi,
          functionName: "getRewardRoute",
          args: [market.quote, market.rewardToken],
        });
        if (!route.enabled) {
          setFlushError(
            `Reward swap route ${market.quoteSymbol} → ${market.rewardSymbol} is not enabled on SentFactory yet.`,
          );
          return;
        }
        const zfo1 = route.hop1.currency0.toLowerCase() === market.quote.toLowerCase();
        const sim1 = await client.simulateContract({
          address: config.contracts.router,
          abi: sentRouterAbi,
          functionName: "quoteExactIn",
          args: [route.hop1, zfo1, holderQuote],
        });
        let quotedReward = sim1.result[0];
        if (route.hasHop2 && quotedReward > 0n) {
          const mid = zfo1 ? route.hop1.currency1 : route.hop1.currency0;
          const zfo2 = route.hop2.currency0.toLowerCase() === mid.toLowerCase();
          const sim2 = await client.simulateContract({
            address: config.contracts.router,
            abi: sentRouterAbi,
            functionName: "quoteExactIn",
            args: [route.hop2, zfo2, quotedReward],
          });
          quotedReward = sim2.result[0];
        }
        minRewardOut = applySlippageGuard(quotedReward);
      }

      setIntent(
        buildFlushVaultIntent({
          chainId: config.chainId,
          vault: vaultAddress,
          minBuybackOut,
          minRewardOut,
          tokenSymbol: market.symbol,
          rewardSymbol: market.rewardSymbol,
          rewardDecimals: rewardDec,
        }),
      );
    } catch (err: unknown) {
      setFlushError(formatWalletError(err, "Failed to quote MEV-protected flush output."));
    } finally {
      setQuotingFlush(false);
    }
  };

  const handleLowerTax = () => {
    setLowerTaxError(null);
    if (!config.contracts.hook) return;
    const trimmed = lowerTaxInput.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
      setLowerTaxError("Enter a valid percentage (max 2 decimals).");
      return;
    }
    const nextPct = Number(trimmed);
    const newFeePips = Math.round(nextPct * 10_000);
    if (newFeePips < 0 || newFeePips >= market.creatorFeePips) {
      setLowerTaxError(`Must be below current ${currentTaxPct.toFixed(2)}% tax.`);
      return;
    }
    setIntent(
      buildLowerFeeIntent({
        chainId: config.chainId,
        hook: config.contracts.hook,
        poolId: market.poolId,
        newFeePips,
      }),
    );
  };

  return (
    <section
      className="glass-card-volt"
      style={{
        padding: "20px",
        display: "grid",
        gap: "16px",
      }}
    >
      {/* Pulsing Live Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <span className="live-dot" />
          <span className="eyebrow">100% ON-CHAIN VAULT · 1H LINEAR STREAM</span>
        </div>
        {market.holderBps > 0 && (
          <span className="pill-stock" style={{ padding: "2px 8px", fontSize: "10.5px" }}>
            {market.rewardSymbol}
          </span>
        )}
      </div>

      {/* Live On-Chain Vault Telemetry (Pending Fees + Active 1H Stream Countdown) */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
        <div style={telemetryTileStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
            <span className="mono" style={{ fontSize: "10px", color: "var(--text-dim)", letterSpacing: "0.06em" }}>
              PENDING VAULT FEES
            </span>
            {pendingTotal > 0n && (
              <span
                className="mono"
                style={{
                  fontSize: "9.5px",
                  fontWeight: 700,
                  color: "var(--volt)",
                  background: "rgba(198,246,0,0.12)",
                  padding: "1px 6px",
                  borderRadius: "999px",
                }}
              >
                READY
              </span>
            )}
          </div>
          <span className="kpi-value" style={{ fontSize: "13.5px", color: pendingTotal > 0n ? "var(--text)" : "var(--text-dim)" }}>
            {pendingVaultFormatted}
          </span>
        </div>

        <div style={telemetryTileStyle}>
          <span className="mono" style={{ fontSize: "10px", color: "var(--text-dim)", letterSpacing: "0.06em" }}>
            1H DIVIDEND STREAM
          </span>
          {streamRemainingSec > 0 && streamHourlyReward > 0n ? (
            <span className="kpi-value" style={{ fontSize: "13.5px", color: "var(--up)" }}>
              {formatCountdown(streamRemainingSec)} ·{" "}
              {formatPreciseBalance(streamHourlyReward, rewardDec, market.rewardSymbol, 4)}/h
            </span>
          ) : (
            <span className="kpi-value" style={{ fontSize: "13.5px", color: "var(--text-dim)" }}>
              {pendingTotal > 0n ? "Awaiting Flush" : "Idle"}
            </span>
          )}
        </div>
      </div>

      {/* Proportional 3-Color Allocation Bar */}
      <div style={{ display: "grid", gap: "10px" }}>
        <div
          style={{
            display: "flex",
            width: "100%",
            height: "8px",
            borderRadius: "999px",
            overflow: "hidden",
            background: "rgba(255, 255, 255, 0.06)",
            gap: "2px",
          }}
          aria-label={`Vault split: Creator ${creatorPct}%, Buyback and Burn ${burnPct}%, Holders ${holderPct}%`}
        >
          {creatorPct > 0 && (
            <div style={{ width: `${creatorPct}%`, background: "#34d399", height: "100%" }} />
          )}
          {burnPct > 0 && (
            <div style={{ width: `${burnPct}%`, background: "#fbbf24", height: "100%" }} />
          )}
          {holderPct > 0 && (
            <div style={{ width: `${holderPct}%`, background: "#c6f600", height: "100%" }} />
          )}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px" }}>
          <div style={splitTileStyle}>
            <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "11px", color: "var(--text-dim)" }}>
              <span style={{ width: "6px", height: "6px", borderRadius: "999px", background: "#34d399" }} />
              Creator
            </div>
            <div className="kpi-value" style={{ fontSize: "15px", color: "#34d399" }}>
              {creatorPct}%
            </div>
          </div>

          <div style={splitTileStyle}>
            <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "11px", color: "var(--text-dim)" }}>
              <span style={{ width: "6px", height: "6px", borderRadius: "999px", background: "#fbbf24" }} />
              Burn
            </div>
            <div className="kpi-value" style={{ fontSize: "15px", color: "#fbbf24" }}>
              {burnPct}%
            </div>
          </div>

          <div style={splitTileStyle}>
            <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "11px", color: "var(--text-dim)" }}>
              <span style={{ width: "6px", height: "6px", borderRadius: "999px", background: "#c6f600" }} />
              {market.rewardSymbol}
            </div>
            <div className="kpi-value" style={{ fontSize: "15px", color: "var(--volt)" }}>
              {holderPct}%
            </div>
          </div>
        </div>
      </div>

      {/* Holder Claimable Dividends */}
      {market.holderBps > 0 && (
        <div
          style={{
            background: "rgba(5, 6, 7, 0.65)",
            border: "1px solid var(--border)",
            borderRadius: "12px",
            padding: "14px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "grid", gap: "2px" }}>
            <span style={{ fontSize: "11px", color: "var(--text-dim)", fontWeight: 600 }}>
              Your Claimable {market.rewardSymbol} Dividends
            </span>
            <span className="kpi-value" style={{ fontSize: "19px", color: "var(--volt)" }}>
              {wallet.address ? divFormatted : "Connect wallet"}
            </span>
          </div>
          <button
            type="button"
            disabled={!wallet.address || livePendingDiv === 0n}
            onClick={() =>
              setIntent(
                buildClaimDividendsIntent({
                  chainId: config.chainId,
                  vault: vaultAddress,
                  rewardSymbol: market.rewardSymbol,
                  pendingAmountDisplay: divFormatted,
                }),
              )
            }
            className="btn-volt"
            style={{ padding: "10px 16px", fontSize: "13px" }}
          >
            Claim {market.rewardSymbol}
          </button>
        </div>
      )}

      {/* Unlocked Creator Fees */}
      {claimableCreator > 0n && (
        <div
          style={{
            background: "rgba(52, 211, 153, 0.06)",
            border: "1px solid rgba(52, 211, 153, 0.25)",
            borderRadius: "12px",
            padding: "12px 14px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "grid", gap: "2px" }}>
            <span style={{ fontSize: "11px", color: "var(--up)", fontWeight: 600 }}>
              Unlocked Creator Fees · Block 1 Ready
            </span>
            <span className="kpi-value" style={{ fontSize: "16px", color: "var(--text)" }}>
              {creatorFormatted}
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              setIntent(
                buildClaimCreatorFeesIntent({
                  chainId: config.chainId,
                  vault: vaultAddress,
                  quoteSymbol: market.quoteSymbol,
                  claimableDisplay: creatorFormatted,
                }),
              )
            }
            className="btn-ghost"
            style={{
              padding: "9px 14px",
              fontSize: "12.5px",
              borderColor: "rgba(52, 211, 153, 0.45)",
              color: "var(--up)",
            }}
          >
            Claim Creator Fees
          </button>
        </div>
      )}

      {/* Creator & Permissionless Vault Operations Footer */}
      {(canFlush || (isCreator && config.contracts.hook)) && (
        <div
          style={{
            display: "grid",
            gap: "10px",
            borderTop: "1px solid var(--border)",
            paddingTop: "12px",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
            <span className="mono" style={{ fontSize: "10.5px", color: "var(--text-dim)", letterSpacing: "0.08em" }}>
              {isCreator ? "CREATOR OPERATIONS" : "VAULT OPERATIONS · PERMISSIONLESS"}
            </span>
            {market.feeLocked && (
              <span className="pill-up" style={{ padding: "2px 8px", fontSize: "10px" }}>
                TAX LOCKED FOREVER
              </span>
            )}
          </div>

          {canLowerTax && (
            <div style={{ display: "grid", gap: "6px" }}>
              <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                <div style={{ position: "relative", flex: 1 }}>
                  <input
                    aria-label="New lower tax percentage"
                    value={lowerTaxInput}
                    onChange={(e) => {
                      setLowerTaxInput(e.target.value);
                      setLowerTaxError(null);
                    }}
                    inputMode="decimal"
                    placeholder="0"
                    className="input-luxury mono num"
                    style={{ padding: "8px 28px 8px 10px", fontSize: "12.5px" }}
                  />
                  <span
                    className="mono"
                    style={{
                      position: "absolute",
                      right: "10px",
                      top: "50%",
                      transform: "translateY(-50%)",
                      fontSize: "11.5px",
                      color: "var(--text-dim)",
                      pointerEvents: "none",
                    }}
                  >
                    %
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLowerTax}
                  className="btn-subtle"
                  style={{
                    padding: "8px 12px",
                    borderColor: "var(--volt-border)",
                    color: "var(--volt)",
                    whiteSpace: "nowrap",
                  }}
                >
                  Lower Tax
                </button>
              </div>
              {lowerTaxError && (
                <span style={{ fontSize: "11.5px", color: "var(--down)" }}>{lowerTaxError}</span>
              )}
            </div>
          )}

          {flushError && (
            <span style={{ fontSize: "11.5px", color: "var(--down)", lineHeight: 1.4 }}>{flushError}</span>
          )}

          <div style={{ display: "flex", gap: "8px" }}>
            {canFlush && (
              <button
                type="button"
                disabled={!flushable || quotingFlush}
                onClick={() => void handleFlush()}
                className="btn-subtle"
                style={{
                  flex: 1,
                  padding: "9px 12px",
                  opacity: !flushable || quotingFlush ? 0.55 : 1,
                }}
              >
                {quotingFlush
                  ? "Quoting MEV Guard..."
                  : flushable
                    ? "Flush Vault Now"
                    : "No Pending Fees"}
              </button>
            )}
            {isCreator && config.contracts.hook && !market.feeLocked && (
              <button
                type="button"
                onClick={() =>
                  setIntent(
                    buildLockFeeIntent({
                      chainId: config.chainId,
                      hook: config.contracts.hook!,
                      poolId: market.poolId,
                    }),
                  )
                }
                className="btn-subtle"
                style={{
                  flex: 1,
                  padding: "9px 12px",
                  borderColor: "rgba(251, 191, 36, 0.35)",
                  color: "var(--warn)",
                }}
              >
                Lock Tax Forever
              </button>
            )}
          </div>
        </div>
      )}

      <ReviewCalldataModal
        intent={intent}
        onClose={() => setIntent(null)}
        onSuccess={() => {
          const kind = intent?.kind;
          if (kind === "CLAIM_DIVIDENDS") {
            setPendingDiv(0n);
            setDivSnapshotMs(Date.now());
          } else if (kind === "CLAIM_CREATOR_FEES") {
            setClaimableCreator(0n);
          } else if (kind === "FLUSH_VAULT") {
            setPendingHookFees(0n);
            setPendingBuffer(0n);
          }
          setRefreshNonce((n) => n + 1);
          if (kind === "LOWER_FEE" || kind === "LOCK_FEE" || kind === "FLUSH_VAULT") {
            router.refresh();
          }
        }}
      />
    </section>
  );
}

const telemetryTileStyle = {
  background: "rgba(5, 6, 7, 0.72)",
  border: "1px solid var(--border)",
  borderRadius: "10px",
  padding: "9px 11px",
  display: "grid",
  gap: "3px",
} as const;

const splitTileStyle = {
  background: "rgba(5, 6, 7, 0.6)",
  border: "1px solid var(--border)",
  borderRadius: "10px",
  padding: "9px 10px",
  display: "grid",
  gap: "3px",
} as const;
