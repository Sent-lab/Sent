"use client";

import { useEffect, useState } from "react";
import { createPublicClient, formatUnits, http } from "viem";
import { ELYSIUM_MAINNET_RPC, findCuratedAsset } from "@sent/config";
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
import type { JSX } from "react";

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
    if (!market.vault || !wallet.address) return;
    const client = createPublicClient({ transport: http(ELYSIUM_MAINNET_RPC) });
    let alive = true;

    const refresh = async () => {
      try {
        const [div, creatorAmt] = await Promise.all([
          client.readContract({
            address: market.vault!,
            abi: sentVaultAbi,
            functionName: "pendingDividends",
            args: [wallet.address!],
          }),
          client.readContract({
            address: market.vault!,
            abi: sentVaultAbi,
            functionName: "claimableCreator",
            args: [wallet.address!],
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
  }, [market.vault, wallet.address]);

  if (!market.vault) return null;

  const isCreator = wallet.address?.toLowerCase() === market.creator.toLowerCase();
  const divFormatted = `${Number(formatUnits(pendingDiv, rewardDec)).toFixed(6)} ${market.rewardSymbol}`;
  const creatorFormatted = `${Number(formatUnits(claimableCreator, market.quoteDecimals)).toFixed(6)} ${market.quoteSymbol}`;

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
      <div style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.08em", color: "var(--volt)" }}>
        100% ON-CHAIN VAULT · LIVE STREAMING DIVIDENDS
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px", fontSize: "12px" }}>
        <div style={pillStyle}>
          <div style={{ color: "var(--text-dim)" }}>Creator</div>
          <div style={{ fontWeight: 700 }}>{market.creatorBps / 100}%</div>
        </div>
        <div style={pillStyle}>
          <div style={{ color: "var(--text-dim)" }}>Buyback+Burn</div>
          <div style={{ fontWeight: 700 }}>{market.buybackBurnBps / 100}%</div>
        </div>
        <div style={pillStyle}>
          <div style={{ color: "var(--text-dim)" }}>Holders ({market.rewardSymbol})</div>
          <div style={{ fontWeight: 700, color: "var(--volt)" }}>{market.holderBps / 100}%</div>
        </div>
      </div>

      {market.holderBps > 0 && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
          <div>
            <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>Your Claimable {market.rewardSymbol}</div>
            <div style={{ fontSize: "18px", fontWeight: 700, color: "var(--volt)", fontVariantNumeric: "tabular-nums" }}>
              {wallet.address ? divFormatted : "Connect wallet"}
            </div>
          </div>
          <button
            type="button"
            disabled={!wallet.address || pendingDiv === 0n}
            onClick={() =>
              setIntent(
                buildClaimDividendsIntent({
                  chainId: config.chainId,
                  vault: market.vault!,
                  rewardSymbol: market.rewardSymbol,
                  pendingAmountDisplay: divFormatted,
                }),
              )
            }
            style={{
              padding: "10px 16px",
              borderRadius: "8px",
              border: "none",
              background: pendingDiv > 0n ? "var(--volt)" : "var(--border-strong)",
              color: pendingDiv > 0n ? "#050607" : "var(--text-dim)",
              fontWeight: 700,
              cursor: pendingDiv > 0n ? "pointer" : "not-allowed",
            }}
          >
            Claim {market.rewardSymbol}
          </button>
        </div>
      )}

      {claimableCreator > 0n && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid var(--border)", paddingTop: "10px" }}>
          <div>
            <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>Unlocked Creator Fees</div>
            <div style={{ fontSize: "15px", fontWeight: 700 }}>{creatorFormatted}</div>
          </div>
          <button
            type="button"
            onClick={() =>
              setIntent(
                buildClaimCreatorFeesIntent({
                  chainId: config.chainId,
                  vault: market.vault!,
                  quoteSymbol: market.quoteSymbol,
                  claimableDisplay: creatorFormatted,
                }),
              )
            }
            style={{
              padding: "8px 14px",
              borderRadius: "8px",
              border: "1px solid var(--volt)",
              background: "transparent",
              color: "var(--volt)",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Claim Creator Fees
          </button>
        </div>
      )}

      {isCreator && config.contracts.hook && (
        <div style={{ display: "flex", gap: "8px", borderTop: "1px solid var(--border)", paddingTop: "10px" }}>
          <button
            type="button"
            onClick={() =>
              setIntent(
                buildFlushVaultIntent({
                  chainId: config.chainId,
                  vault: market.vault!,
                  minBuybackOut: market.buybackBurnBps > 0 ? 1n : 0n,
                  minRewardOut:
                    market.holderBps > 0 && market.rewardToken.toLowerCase() !== market.quote.toLowerCase() ? 1n : 0n,
                }),
              )
            }
            style={secondaryBtnStyle}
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
              style={secondaryBtnStyle}
            >
              Lock Tax Forever
            </button>
          )}
        </div>
      )}

      <ReviewCalldataModal intent={intent} onClose={() => setIntent(null)} />
    </div>
  );
}

const pillStyle = {
  background: "var(--bg)",
  border: "1px solid var(--border)",
  borderRadius: "8px",
  padding: "8px 10px",
} as const;

const secondaryBtnStyle = {
  flex: 1,
  padding: "8px 10px",
  borderRadius: "8px",
  border: "1px solid var(--border-strong)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: "12px",
  fontWeight: 600,
  cursor: "pointer",
} as const;
