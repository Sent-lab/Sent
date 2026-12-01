import assert from "node:assert/strict";
import { ELYSIUM_MAINNET_CHAIN_ID, NATIVE_HYPE_ADDRESS } from "@sent/config";
import { buildConfigResponse, formatFlywheelView, toMarketView } from "../src/handlers.ts";

const cfg = buildConfigResponse({
  chainId: ELYSIUM_MAINNET_CHAIN_ID,
  factory: "0x1613beB3B2C4f22Ee086B2b38C1476A3cE7f78E8",
  hook: "0xFE852cd75B3529ca0278989869462d5254C3AacC",
  router: "0xa82fF9aFd8f496c3d6ac40E2a0F282E47488CFc9",
  protocolFeeVault: "0xc3e53F4d16Ae77Db1c982e75a937B9f60FE63690",
});
assert.equal(cfg.chainId, 99901);
assert.equal(cfg.protocol.protocolFeePips, 4000);
assert.equal(cfg.protocol.flywheelSplitBps.buybackBurnSent, 5000);
assert.equal(cfg.protocol.flywheelSplitBps.marketing, 3000);
assert.equal(cfg.protocol.flywheelSplitBps.treasury, 2000);
assert.ok(cfg.stockRewards.some((r) => r.symbol === "wNVDAx"));

const view = toMarketView({
  poolId: ("0x" + "11".repeat(32)) as `0x${string}`,
  token: "0x000000000000000000000000000000000000beef",
  vault: "0x000000000000000000000000000000000000cafe",
  creator: "0x000000000000000000000000000000000000aaaa",
  quote: NATIVE_HYPE_ADDRESS,
  quoteDecimals: 18,
  rewardToken: "0x11265018bF2d5a99fb71EFaE73aD670203C1dF44",
  tokenIs0: false,
  name: "NVDA Ape",
  symbol: "NVDAAPE",
  metadataUri: "ipfs://nvdaape",
  creatorFeePips: 50_000,
  protocolFeePips: 4_000,
  earlyBuyFeeStartPips: 500_000,
  earlyBuyFeeWindow: 600,
  feeLocked: false,
  creatorBps: 2000,
  buybackBurnBps: 3000,
  holderBps: 5000,
  startTick: 169800,
  graduationTick: 141600,
  currentTick: 155700,
  graduated: false,
  graduatedAt: null,
  volumeQuote: 100n * 10n ** 18n,
  totalBurned: 1_000n * 10n ** 18n,
  totalDividends: 5n * 10n ** 18n,
  swapCount: 42,
  launchedAt: 1_796_000_000,
  launchedAtBlock: 13_200_000n,
  lastBlock: 13_200_100n,
});
assert.equal(view.quoteSymbol, "HYPE");
assert.equal(view.rewardSymbol, "wNVDAx");
assert.equal(view.graduationProgressBps, 5000);

const fw = formatFlywheelView({
  totalSentBurned: 500_000n * 10n ** 18n,
  totalBuybackQuote: 50n * 10n ** 18n,
  totalMarketingQuote: 30n * 10n ** 18n,
  totalTreasuryQuote: 20n * 10n ** 18n,
  burnEvents: 12,
  byQuote: [
    {
      quote: "0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65",
      buybackQuote: 500_000_000n,
      marketingQuote: 300_000_000n,
      treasuryQuote: 200_000_000n,
    },
  ],
});
assert.equal(fw.burnEvents, 12);
assert.equal(fw.byQuote.length, 1);
assert.equal(fw.byQuote[0]?.symbol, "USDC");
assert.equal(fw.byQuote[0]?.decimals, 6);

console.log("sim:api PASS (Elysium 99901 handlers verified)");
