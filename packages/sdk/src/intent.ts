/**
 * SENT v2 — canonical TransactionIntent builder (Review === Calldata).
 *
 * Every financial transaction on Elysium (99901 / 99801) is built in one place
 * directly from compiler-exported `@sent/contracts` ABIs. The frontend renders
 * `intent.review` and passes `intent.tx` straight to the wallet without mutating
 * a single byte.
 */

import { encodeFunctionData, erc20Abi, formatUnits, type Hex } from "viem";
import {
  protocolFeeVaultAbi,
  sentFactoryAbi,
  sentHookAbi,
  sentRouterAbi,
  sentVaultAbi,
} from "@sent/contracts";
import { findCuratedAsset, NATIVE_HYPE_ADDRESS } from "@sent/config";

function formatHuman(amount: bigint, decimals: number): string {
  const num = Number(formatUnits(amount, decimals));
  if (!Number.isFinite(num)) return formatUnits(amount, decimals);
  if (num === 0) return "0";
  if (num >= 1_000) return num.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (num >= 1) return num.toLocaleString("en-US", { maximumFractionDigits: 4 });
  if (num >= 0.0001) return num.toLocaleString("en-US", { maximumFractionDigits: 6 });
  return "<0.0001";
}

export type IntentKind =
  | "LAUNCH"
  | "BUY"
  | "SELL"
  | "APPROVE"
  | "CLAIM_DIVIDENDS"
  | "CLAIM_CREATOR_FEES"
  | "FLUSH_VAULT"
  | "LOWER_FEE"
  | "LOCK_FEE"
  | "EXECUTE_SENT_BUYBACK";

export interface IntentRow {
  readonly label: string;
  readonly value: string;
  readonly emphasis?: "normal" | "accent" | "warning";
}

export interface IntentReview {
  readonly kind: IntentKind;
  readonly summary: string;
  readonly rows: readonly IntentRow[];
  readonly minimumReceived?: bigint;
}

export interface TransactionRequest {
  readonly chainId: number;
  readonly to: `0x${string}`;
  readonly data: Hex;
  readonly value: bigint;
}

export interface TransactionIntent {
  readonly kind: IntentKind;
  readonly tx: TransactionRequest;
  readonly review: IntentReview;
}

export interface V4PoolKey {
  readonly currency0: `0x${string}`;
  readonly currency1: `0x${string}`;
  readonly fee: number;
  readonly tickSpacing: number;
  readonly hooks: `0x${string}`;
}

export interface LaunchIntentInput {
  readonly chainId: number;
  readonly factory: `0x${string}`;
  readonly name: string;
  readonly symbol: string;
  readonly metadataUri: string;
  readonly quote: `0x${string}`;
  readonly quoteSymbol: string;
  readonly salt: Hex;
  readonly creatorFeePips: number;
  readonly earlyBuyFeeStartPips: number;
  readonly earlyBuyFeeWindow: number;
  readonly creatorRecipients: readonly `0x${string}`[];
  readonly creatorSharesBps: readonly number[];
  readonly buybackBurnBps: number;
  readonly holderBps: number;
  readonly rewardToken: `0x${string}`;
  readonly rewardSymbol: string;
  readonly devBuyQuoteAmount: bigint;
  readonly devBuyMinTokensOut: bigint;
}

export function buildLaunchIntent(input: LaunchIntentInput): TransactionIntent {
  const isNative = input.quote.toLowerCase() === NATIVE_HYPE_ADDRESS;
  const creatorSum = input.creatorSharesBps.reduce((a, b) => a + b, 0);

  const data = encodeFunctionData({
    abi: sentFactoryAbi,
    functionName: "launch",
    args: [
      {
        name: input.name,
        symbol: input.symbol,
        metadataUri: input.metadataUri,
        quote: input.quote,
        salt: input.salt,
        creatorFeePips: input.creatorFeePips,
        earlyBuyFeeStartPips: input.earlyBuyFeeStartPips,
        earlyBuyFeeWindow: input.earlyBuyFeeWindow,
        creatorRecipients: [...input.creatorRecipients],
        creatorSharesBps: [...input.creatorSharesBps],
        buybackBurnBps: input.buybackBurnBps,
        holderBps: input.holderBps,
        rewardToken: input.rewardToken,
        devBuyQuoteAmount: input.devBuyQuoteAmount,
        devBuyMinTokensOut: input.devBuyMinTokensOut,
      },
    ],
  });

  const rows: IntentRow[] = [
    { label: "Token", value: `${input.name} ($${input.symbol})`, emphasis: "accent" },
    { label: "Quote Pair", value: input.quoteSymbol },
    { label: "Launch Fee", value: "0 HYPE (gas only)" },
    { label: "Swap Tax", value: `${(input.creatorFeePips / 10_000).toFixed(2)}% creator + 0.40% protocol` },
    {
      label: "Anti-Sniper",
      value:
        input.earlyBuyFeeWindow > 0
          ? `${(input.earlyBuyFeeStartPips / 10_000).toFixed(1)}% decaying over ${Math.round(input.earlyBuyFeeWindow / 60)}m`
          : "Disabled",
    },
    {
      label: "Vault Split",
      value: `Creator ${creatorSum / 100}% · Burn ${input.buybackBurnBps / 100}% · Holders ${input.holderBps / 100}% (${input.rewardSymbol})`,
    },
    { label: "LP Policy", value: "100% seeded on Uniswap V4, permanently locked" },
  ];

  if (input.devBuyQuoteAmount > 0n) {
    const qDecimals = findCuratedAsset(input.quote)?.decimals ?? 18;
    rows.push({
      label: "Atomic Dev Buy",
      value: `${formatHuman(input.devBuyQuoteAmount, qDecimals)} ${input.quoteSymbol} (0.40% protocol fee only)`,
      emphasis: "accent",
    });
  }

  return {
    kind: "LAUNCH",
    tx: {
      chainId: input.chainId,
      to: input.factory,
      data,
      value: isNative ? input.devBuyQuoteAmount : 0n,
    },
    review: {
      kind: "LAUNCH",
      summary: `Launch $${input.symbol} on Elysium Uniswap V4`,
      rows,
      ...(input.devBuyMinTokensOut > 0n ? { minimumReceived: input.devBuyMinTokensOut } : {}),
    },
  };
}

export interface SwapIntentInput {
  readonly chainId: number;
  readonly router: `0x${string}`;
  readonly poolKey: V4PoolKey;
  readonly zeroForOne: boolean;
  readonly isBuy: boolean;
  readonly amountIn: bigint;
  readonly minAmountOut: bigint;
  readonly deadline: bigint;
  readonly inputSymbol: string;
  readonly outputSymbol: string;
  readonly feeLabel: string;
}

export function buildSwapIntent(input: SwapIntentInput): TransactionIntent {
  const tokenIn = input.zeroForOne ? input.poolKey.currency0 : input.poolKey.currency1;
  const tokenOut = input.zeroForOne ? input.poolKey.currency1 : input.poolKey.currency0;
  const isNativeIn = tokenIn.toLowerCase() === NATIVE_HYPE_ADDRESS;
  const inDecimals = findCuratedAsset(tokenIn)?.decimals ?? 18;
  const outDecimals = findCuratedAsset(tokenOut)?.decimals ?? 18;

  const data = encodeFunctionData({
    abi: sentRouterAbi,
    functionName: "swapExactIn",
    args: [input.poolKey, input.zeroForOne, input.amountIn, input.minAmountOut, input.deadline],
  });

  const kind: IntentKind = input.isBuy ? "BUY" : "SELL";
  return {
    kind,
    tx: {
      chainId: input.chainId,
      to: input.router,
      data,
      value: isNativeIn ? input.amountIn : 0n,
    },
    review: {
      kind,
      summary: `${input.isBuy ? "Buy" : "Sell"} ${input.isBuy ? input.outputSymbol : input.inputSymbol}`,
      rows: [
        { label: "Pay", value: `${formatHuman(input.amountIn, inDecimals)} ${input.inputSymbol}` },
        { label: "Min Receive", value: `${formatHuman(input.minAmountOut, outDecimals)} ${input.outputSymbol}`, emphasis: "accent" },
        { label: "Swap Fee", value: input.feeLabel },
      ],
      minimumReceived: input.minAmountOut,
    },
  };
}

export function buildApproveIntent(input: {
  readonly chainId: number;
  readonly token: `0x${string}`;
  readonly tokenSymbol: string;
  readonly spender: `0x${string}`;
  readonly amount: bigint;
}): TransactionIntent {
  const data = encodeFunctionData({
    abi: erc20Abi,
    functionName: "approve",
    args: [input.spender, input.amount],
  });

  const tokenDecimals = findCuratedAsset(input.token)?.decimals ?? 18;
  return {
    kind: "APPROVE",
    tx: { chainId: input.chainId, to: input.token, data, value: 0n },
    review: {
      kind: "APPROVE",
      summary: `Approve ${input.tokenSymbol}`,
      rows: [
        { label: "Token", value: input.tokenSymbol },
        { label: "Spender", value: input.spender },
        { label: "Allowance", value: `${formatHuman(input.amount, tokenDecimals)} ${input.tokenSymbol}` },
      ],
    },
  };
}

export function buildClaimDividendsIntent(input: {
  readonly chainId: number;
  readonly vault: `0x${string}`;
  readonly rewardSymbol: string;
  readonly pendingAmountDisplay: string;
}): TransactionIntent {
  const data = encodeFunctionData({
    abi: sentVaultAbi,
    functionName: "claimDividends",
    args: [],
  });

  return {
    kind: "CLAIM_DIVIDENDS",
    tx: { chainId: input.chainId, to: input.vault, data, value: 0n },
    review: {
      kind: "CLAIM_DIVIDENDS",
      summary: `Claim ${input.rewardSymbol} Dividends`,
      rows: [
        { label: "Reward Asset", value: input.rewardSymbol, emphasis: "accent" },
        { label: "Claimable Now", value: input.pendingAmountDisplay },
        { label: "Vault", value: input.vault },
      ],
    },
  };
}

export function buildClaimCreatorFeesIntent(input: {
  readonly chainId: number;
  readonly vault: `0x${string}`;
  readonly quoteSymbol: string;
  readonly claimableDisplay: string;
}): TransactionIntent {
  const data = encodeFunctionData({
    abi: sentVaultAbi,
    functionName: "claimCreatorFees",
    args: [],
  });

  return {
    kind: "CLAIM_CREATOR_FEES",
    tx: { chainId: input.chainId, to: input.vault, data, value: 0n },
    review: {
      kind: "CLAIM_CREATOR_FEES",
      summary: `Claim Creator Fees (${input.quoteSymbol})`,
      rows: [
        { label: "Asset", value: input.quoteSymbol, emphasis: "accent" },
        { label: "Claimable", value: input.claimableDisplay },
        { label: "Vault", value: input.vault },
      ],
    },
  };
}

export function buildFlushVaultIntent(input: {
  readonly chainId: number;
  readonly vault: `0x${string}`;
  readonly minBuybackOut: bigint;
  readonly minRewardOut: bigint;
  readonly tokenSymbol?: string;
  readonly rewardSymbol?: string;
  readonly rewardDecimals?: number;
}): TransactionIntent {
  const data = encodeFunctionData({
    abi: sentVaultAbi,
    functionName: "flush",
    args: [input.minBuybackOut, input.minRewardOut],
  });

  const buybackDisplay =
    input.minBuybackOut > 0n
      ? `${formatUnits(input.minBuybackOut, 18)}${input.tokenSymbol ? ` $${input.tokenSymbol}` : ""}`
      : "0";
  const rewardDecimals = input.rewardDecimals ?? 18;
  const rewardDisplay =
    input.minRewardOut > 0n
      ? `${formatUnits(input.minRewardOut, rewardDecimals)}${input.rewardSymbol ? ` ${input.rewardSymbol}` : ""}`
      : "0";

  return {
    kind: "FLUSH_VAULT",
    tx: { chainId: input.chainId, to: input.vault, data, value: 0n },
    review: {
      kind: "FLUSH_VAULT",
      summary: "Flush Vault Fees (Split / Burn / Stream Dividends)",
      rows: [
        { label: "Vault", value: input.vault },
        { label: "Min Buyback Out", value: buybackDisplay },
        { label: "Min Reward Out", value: rewardDisplay },
      ],
    },
  };
}

export function buildLowerFeeIntent(input: {
  readonly chainId: number;
  readonly hook: `0x${string}`;
  readonly poolId: Hex;
  readonly newFeePips: number;
}): TransactionIntent {
  const data = encodeFunctionData({
    abi: sentHookAbi,
    functionName: "lowerCreatorFee",
    args: [input.poolId, input.newFeePips],
  });

  return {
    kind: "LOWER_FEE",
    tx: { chainId: input.chainId, to: input.hook, data, value: 0n },
    review: {
      kind: "LOWER_FEE",
      summary: `Lower Creator Tax to ${(input.newFeePips / 10_000).toFixed(2)}%`,
      rows: [
        { label: "New Creator Tax", value: `${(input.newFeePips / 10_000).toFixed(2)}%`, emphasis: "accent" },
        { label: "Notice", value: "Creator tax can only decrease, never increase", emphasis: "warning" },
      ],
    },
  };
}

export function buildLockFeeIntent(input: {
  readonly chainId: number;
  readonly hook: `0x${string}`;
  readonly poolId: Hex;
}): TransactionIntent {
  const data = encodeFunctionData({
    abi: sentHookAbi,
    functionName: "lockCreatorFee",
    args: [input.poolId],
  });

  return {
    kind: "LOCK_FEE",
    tx: { chainId: input.chainId, to: input.hook, data, value: 0n },
    review: {
      kind: "LOCK_FEE",
      summary: "Permanently Lock Creator Tax",
      rows: [
        { label: "Pool", value: input.poolId },
        { label: "Action", value: "Irreversibly freezes creator tax rate on-chain", emphasis: "warning" },
      ],
    },
  };
}

export function buildExecuteSentBuybackIntent(input: {
  readonly chainId: number;
  readonly protocolFeeVault: `0x${string}`;
  readonly quote: `0x${string}`;
  readonly amountIn: bigint;
  readonly minSentOut: bigint;
}): TransactionIntent {
  const data = encodeFunctionData({
    abi: protocolFeeVaultAbi,
    functionName: "executeSentBuyback",
    args: [input.quote, input.amountIn, input.minSentOut],
  });
  const quoteMeta = findCuratedAsset(input.quote);
  const quoteDecimals = quoteMeta?.decimals ?? 18;
  const quoteSymbol = quoteMeta?.symbol ?? "QUOTE";

  return {
    kind: "EXECUTE_SENT_BUYBACK",
    tx: { chainId: input.chainId, to: input.protocolFeeVault, data, value: 0n },
    review: {
      kind: "EXECUTE_SENT_BUYBACK",
      summary: "Execute $SENT Protocol Buyback & Burn",
      rows: [
        { label: "Spend Quote", value: `${formatUnits(input.amountIn, quoteDecimals)} ${quoteSymbol}` },
        { label: "Min $SENT Burned", value: `${formatUnits(input.minSentOut, 18)} $SENT`, emphasis: "accent" },
      ],
    },
  };
}
