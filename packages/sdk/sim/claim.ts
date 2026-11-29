import assert from "node:assert/strict";
import { ELYSIUM_MAINNET_CHAIN_ID, NATIVE_HYPE_ADDRESS } from "@sent/config";
import {
  buildClaimCreatorFeesIntent,
  buildClaimDividendsIntent,
  buildLaunchIntent,
  buildSwapIntent,
} from "../src/intent.ts";

const divIntent = buildClaimDividendsIntent({
  chainId: ELYSIUM_MAINNET_CHAIN_ID,
  vault: "0x84eA74d481Ee0A5332c457a4d796187F6Ba67fEB",
  rewardSymbol: "wNVDAx",
  pendingAmountDisplay: "0.42 wNVDAx",
});
assert.equal(divIntent.kind, "CLAIM_DIVIDENDS");
assert.equal(divIntent.tx.value, 0n);
assert.ok(divIntent.tx.data.length === 10);

const creatorIntent = buildClaimCreatorFeesIntent({
  chainId: ELYSIUM_MAINNET_CHAIN_ID,
  vault: "0x84eA74d481Ee0A5332c457a4d796187F6Ba67fEB",
  quoteSymbol: "HYPE",
  claimableDisplay: "1.5 HYPE",
});
assert.equal(creatorIntent.kind, "CLAIM_CREATOR_FEES");

const launchIntent = buildLaunchIntent({
  chainId: ELYSIUM_MAINNET_CHAIN_ID,
  factory: "0x1613beB3B2C4f22Ee086B2b38C1476A3cE7f78E8",
  name: "NVDA Ape",
  symbol: "NVDAAPE",
  metadataUri: "ipfs://nvdaape",
  quote: NATIVE_HYPE_ADDRESS,
  quoteSymbol: "HYPE",
  salt: ("0x" + "01".padStart(64, "0")) as `0x${string}`,
  creatorFeePips: 50_000,
  earlyBuyFeeStartPips: 500_000,
  earlyBuyFeeWindow: 600,
  creatorRecipients: ["0x000000000000000000000000000000000000cafe"],
  creatorSharesBps: [2000],
  buybackBurnBps: 3000,
  holderBps: 5000,
  rewardToken: "0x11265018bF2d5a99fb71EFaE73aD670203C1dF44",
  rewardSymbol: "wNVDAx",
  devBuyQuoteAmount: 10n ** 18n,
  devBuyMinTokensOut: 1n,
});
assert.equal(launchIntent.tx.value, 10n ** 18n);

const swapIntent = buildSwapIntent({
  chainId: ELYSIUM_MAINNET_CHAIN_ID,
  router: "0xa82fF9aFd8f496c3d6ac40E2a0F282E47488CFc9",
  poolKey: {
    currency0: NATIVE_HYPE_ADDRESS,
    currency1: "0x11265018bF2d5a99fb71EFaE73aD670203C1dF44",
    fee: 0,
    tickSpacing: 200,
    hooks: "0xFE852cd75B3529ca0278989869462d5254C3AacC",
  },
  zeroForOne: true,
  isBuy: true,
  amountIn: 2n * 10n ** 18n,
  minAmountOut: 100n,
  deadline: 1_900_000_000n,
  inputSymbol: "HYPE",
  outputSymbol: "NVDAAPE",
  feeLabel: "5.40%",
});
assert.equal(swapIntent.tx.value, 2n * 10n ** 18n);

console.log("sim:claim PASS (SDK intents verified)");
