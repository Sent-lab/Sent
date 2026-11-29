/**
 * SENT v2 — canonical fee, anti-sniper decay, Vault split, and 50/30/20 Protocol Fee math.
 *
 * Exact BigInt parity with `SentHook.sol`, `SentVault.sol`, and `ProtocolFeeVault.sol`.
 */

export const FEE_DENOMINATOR = 1_000_000n;
export const BPS_DENOMINATOR = 10_000n;
export const DEFAULT_PROTOCOL_FEE_PIPS = 4_000; // 0.40%
export const MAX_CREATOR_FEE_PIPS = 100_000; // 10.00%
export const MAX_EARLY_BUY_FEE_PIPS = 950_000; // 95.00%
export const MAX_EARLY_BUY_WINDOW_SEC = 1_800;

export interface EffectiveFeePips {
  readonly protocolPips: number;
  readonly creatorPips: number;
  readonly sniperPips: number;
  readonly totalPips: number;
}

export interface SwapFeeBreakdown {
  readonly grossQuote: bigint;
  readonly protocolFee: bigint;
  readonly vaultFee: bigint;
  readonly totalFee: bigint;
  readonly netQuote: bigint;
  readonly pips: EffectiveFeePips;
}

export interface ProtocolSplit {
  readonly total: bigint;
  readonly buybackSent: bigint;
  readonly marketing: bigint;
  readonly treasury: bigint;
}

export interface VaultSplit {
  readonly total: bigint;
  readonly creatorShares: readonly bigint[];
  readonly creatorTotal: bigint;
  readonly buybackBurn: bigint;
  readonly holderDividends: bigint;
}

/** Exact integer parity with `SentHook.previewFeePips`. */
export function computeEffectiveFeePips(params: {
  readonly protocolFeePips: number;
  readonly creatorFeePips: number;
  readonly earlyBuyFeeStartPips: number;
  readonly launchedAtSec: number;
  readonly earlyBuyFeeUntilSec: number;
  readonly nowSec: number;
  readonly isBuy: boolean;
}): EffectiveFeePips {
  const { protocolFeePips, creatorFeePips, earlyBuyFeeStartPips, launchedAtSec, earlyBuyFeeUntilSec, nowSec, isBuy } =
    params;

  let sniperPips = 0;
  const baseTotal = protocolFeePips + creatorFeePips;
  if (isBuy && earlyBuyFeeUntilSec > nowSec && earlyBuyFeeStartPips > baseTotal) {
    const maxExtra = BigInt(earlyBuyFeeStartPips - baseTotal);
    const window = BigInt(earlyBuyFeeUntilSec - launchedAtSec);
    const remaining = BigInt(earlyBuyFeeUntilSec - nowSec);
    if (window > 0n) {
      sniperPips = Number((maxExtra * remaining) / window);
    }
  }

  return {
    protocolPips: protocolFeePips,
    creatorPips: creatorFeePips,
    sniperPips,
    totalPips: protocolFeePips + creatorFeePips + sniperPips,
  };
}

export function computeSwapFees(grossQuote: bigint, pips: EffectiveFeePips): SwapFeeBreakdown {
  const protocolFee = (grossQuote * BigInt(pips.protocolPips)) / FEE_DENOMINATOR;
  const vaultFee = (grossQuote * BigInt(pips.creatorPips + pips.sniperPips)) / FEE_DENOMINATOR;
  const totalFee = protocolFee + vaultFee;
  return {
    grossQuote,
    protocolFee,
    vaultFee,
    totalFee,
    netQuote: grossQuote > totalFee ? grossQuote - totalFee : 0n,
    pips,
  };
}

/** Exact integer parity with `ProtocolFeeVault.collectAndAllocate` (dust favors $SENT buyback). */
export function computeProtocolSplit(
  collected: bigint,
  buybackBps = 5000,
  marketingBps = 3000,
  treasuryBps = 2000,
): ProtocolSplit {
  if (buybackBps + marketingBps + treasuryBps !== 10_000) {
    throw new RangeError("Protocol split BPS must sum to 10,000");
  }
  const marketing = (collected * BigInt(marketingBps)) / BPS_DENOMINATOR;
  const treasury = (collected * BigInt(treasuryBps)) / BPS_DENOMINATOR;
  const buybackSent = collected - marketing - treasury;
  return { total: collected, buybackSent, marketing, treasury };
}

/** Exact integer parity with `SentVault.flush`. */
export function computeVaultSplit(
  pulled: bigint,
  creatorSharesBps: readonly number[],
  buybackBurnBps: number,
  holderBps: number,
): VaultSplit {
  const creatorSum = creatorSharesBps.reduce((a, b) => a + b, 0);
  if (creatorSum + buybackBurnBps + holderBps !== 10_000) {
    throw new RangeError("Vault split BPS must sum to 10,000");
  }
  const creatorShares = creatorSharesBps.map((bps) => (pulled * BigInt(bps)) / BPS_DENOMINATOR);
  let creatorTotal = creatorShares.reduce((a, b) => a + b, 0n);
  let buybackBurn = (pulled * BigInt(buybackBurnBps)) / BPS_DENOMINATOR;
  let holderDividends = pulled - creatorTotal - buybackBurn;

  if (holderBps === 0 && holderDividends > 0n) {
    if (buybackBurnBps > 0) {
      buybackBurn += holderDividends;
    } else if (creatorShares.length > 0) {
      creatorShares[0] = (creatorShares[0] ?? 0n) + holderDividends;
      creatorTotal += holderDividends;
    }
    holderDividends = 0n;
  }

  return { total: pulled, creatorShares, creatorTotal, buybackBurn, holderDividends };
}
