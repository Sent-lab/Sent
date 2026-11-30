"use client";

import { useEffect, useState } from "react";
import type { JSX } from "react";
import { createPublicClient, formatUnits, http } from "viem";
import {
  ELYSIUM_MAINNET_RPC,
  ELYSIUM_TESTNET_CHAIN_ID,
  ELYSIUM_TESTNET_RPC,
  findCuratedAsset,
} from "@sent/config";
import { sentVaultAbi } from "@sent/contracts";
import {
  buildClaimCreatorFeesIntent,
  buildClaimDividendsIntent,
  buildFlushVaultIntent,
  buildLockFeeIntent,
  type TransactionIntent,
} from "@sent/sdk";
import type { AppConfig, MarketView } from "../lib/api.ts";
import { useWallet } from "../lib/wallet.ts";
import { ReviewCalldataModal } from "./ReviewCalldataModal.tsx";

interface Props {
  readonly market: MarketView;
  readonly config: AppConfig;
}

export function DividendClaimCard({ market, config }: Props): JSX.Element | null {
  const wallet = useWallet();
  const [pendingDiv, setPendingDiv] = useState<bigint>(0n);
  const [claimableCreator, setClaimableCreator] = useState<bigint>(0n);
  const [intent, setIntent] = useState<TransactionIntent | null>(null);

  const rewardMeta = findCuratedAsset(market.rewardToken);
  const rewardDec = rewardMeta?.decimals ?? market.quoteDecimals;

  useEffect(() => {
    if (!market.vault || !wallet.address) {
      setPendingDiv(0n);
      setClaimableCreator(0n);
      return;
    }
    const rpcUrl = config.chainId === ELYSIUM_TESTNET_CHAIN_ID ? ELYSIUM_TESTNET_RPC : ELYSIUM_MAINNET_RPC;
    const client = createPublicClient({ transport: http(rpcUrl) });
    const vaultAddress = market.vault;
    const account = wallet.address;
    let alive = true;

    const refresh = async () => {
      try {
        const [div, creatorAmt] = await Promise.all([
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
        ]);
        if (alive) {
          setPendingDiv(div);
          setClaimableCreator(creatorAmt);
        }
      } catch {
        // Ignore transient RPC read errors
      }
    };

    void refresh();
    const timer = setInterval(() => void refresh(), 5_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [market.vault, wallet.address, config.chainId]);

  if (!market.vault) return null;

  const vaultAddress = market.vault;
  const isCreator = wallet.address?.toLowerCase() === market.creator.toLowerCase();
  const divFormatted = `${Number(formatUnits(pendingDiv, rewardDec)).toFixed(6)} ${market.rewardSymbol}`;
  const creatorFormatted = `${Number(formatUnits(claimableCreator, market.quoteDecimals)).toFixed(6)} ${market.quoteSymbol}`;

  const creatorPct = market.creatorBps / 100;
  const burnPct = market.buybackBurnBps / 100;
  const holderPct = market.holderBps / 100;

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
            disabled={!wallet.address || pendingDiv === 0n}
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

      {/* Creator Operations Footer */}
      {isCreator && config.contracts.hook && (
        <div
          style={{
            display: "grid",
            gap: "8px",
            borderTop: "1px solid var(--border)",
            paddingTop: "12px",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span className="mono" style={{ fontSize: "10.5px", color: "var(--text-dim)", letterSpacing: "0.08em" }}>
              CREATOR OPERATIONS
            </span>
            {market.feeLocked && (
              <span className="pill-up" style={{ padding: "2px 8px", fontSize: "10px" }}>
                TAX LOCKED FOREVER
              </span>
            )}
          </div>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              onClick={() =>
                setIntent(
                  buildFlushVaultIntent({
                    chainId: config.chainId,
                    vault: vaultAddress,
                    minBuybackOut: market.buybackBurnBps > 0 ? 1n : 0n,
                    minRewardOut:
                      market.holderBps > 0 && market.rewardToken.toLowerCase() !== market.quote.toLowerCase()
                        ? 1n
                        : 0n,
                  }),
                )
              }
              className="btn-subtle"
              style={{ flex: 1, padding: "9px 12px" }}
            >
              Flush Vault Now
            </button>
            {!market.feeLocked && (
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

      <ReviewCalldataModal intent={intent} onClose={() => setIntent(null)} />
    </section>
  );
}

const splitTileStyle = {
  background: "rgba(5, 6, 7, 0.6)",
  border: "1px solid var(--border)",
  borderRadius: "10px",
  padding: "9px 10px",
  display: "grid",
  gap: "3px",
} as const;
