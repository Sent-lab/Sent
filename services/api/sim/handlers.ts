import assert from "node:assert/strict";
import { ELYSIUM_MAINNET_CHAIN_ID, NATIVE_HYPE_ADDRESS } from "@sent/config";
import {
  buildConfigResponse,
  buildMarketMetadataJson,
  buildTokenList,
  decodeMarketImage,
  formatDexScreenerAsset,
  formatDexScreenerPair,
  formatDexScreenerSwapEvent,
  formatFlywheelView,
  toMarketView,
} from "../src/handlers.ts";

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

// Image decoder handles base64 JSON data URLs, IPFS redirects, and rejects SVG XSS
const tinyPng = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const decoded = decodeMarketImage(JSON.stringify({ image: `data:image/png;base64,${tinyPng}`, twitter: "https://x.com/sentmarkets" }));
assert.equal(decoded?.kind, "buffer");
if (decoded?.kind === "buffer") {
  assert.equal(decoded.contentType, "image/png");
  assert.ok(decoded.body.length > 0);
}
assert.equal(decodeMarketImage(JSON.stringify({ image: "data:image/svg+xml;base64,PHN2Zz4=" })), null);
const ipfsDecoded = decodeMarketImage("ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi");
assert.equal(ipfsDecoded?.kind, "redirect");

// Metadata JSON, TokenList, and DexScreener adapters
const sampleMarketRow = {
  poolId: ("0x" + "11".repeat(32)) as `0x${string}`,
  token: "0x000000000000000000000000000000000000beef" as `0x${string}`,
  vault: "0x000000000000000000000000000000000000cafe" as `0x${string}`,
  creator: "0x000000000000000000000000000000000000aaaa" as `0x${string}`,
  quote: NATIVE_HYPE_ADDRESS,
  quoteDecimals: 18,
  rewardToken: "0x11265018bF2d5a99fb71EFaE73aD670203C1dF44" as `0x${string}`,
  tokenIs0: false,
  name: "NVDA Ape",
  symbol: "NVDAAPE",
  metadataUri: JSON.stringify({ image: `data:image/png;base64,${tinyPng}`, description: "NVDA yield meme" }),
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
};
const metaJson = buildMarketMetadataJson(sampleMarketRow, 99901, "https://api.sentmarkets.com");
assert.equal(metaJson.image, "https://api.sentmarkets.com/v1/markets/0x000000000000000000000000000000000000beef/image");
const tokenList = buildTokenList([sampleMarketRow], 99901, "https://api.sentmarkets.com");
assert.equal(tokenList.tokens.length, 1);
assert.equal(tokenList.tokens[0]?.logoURI, metaJson.image);
const dexPair = formatDexScreenerPair(sampleMarketRow, "0xDceAAdD0783Fd9f2528b45F74f0F525ada41D8b7");
assert.equal(dexPair.pair.dexKey, "sent-v4");
assert.equal(dexPair.pair.asset0Id, NATIVE_HYPE_ADDRESS);
assert.equal(dexPair.pair.asset1Id, sampleMarketRow.token);
const dexEv = formatDexScreenerSwapEvent({
  blockNumber: 13_200_010n,
  logIndex: 3,
  txHash: ("0x" + "22".repeat(32)) as `0x${string}`,
  poolId: sampleMarketRow.poolId,
  token: sampleMarketRow.token,
  quote: NATIVE_HYPE_ADDRESS,
  quoteDecimals: 18,
  tokenIs0: false,
  sender: sampleMarketRow.creator,
  isBuy: true,
  quoteAmount: 2n * 10n ** 18n,
  tokenAmount: 100_000n * 10n ** 18n,
  priceWad: 2n * 10n ** 13n,
  timestamp: 1_796_000_100,
});
assert.equal(dexEv.asset0In, "2");
assert.equal(dexEv.asset1Out, "100000");

// Malformed URLs & path traversal in metadataUri are rejected cleanly without 500s
assert.equal(decodeMarketImage(JSON.stringify({ image: "https://evil.test/foo\r\nSet-Cookie: x=1" })), null);
assert.equal(decodeMarketImage("ipfs://../secret"), null);
assert.equal(decodeMarketImage("ipfs://QmValidCid123")?.kind, "redirect");
// Circulating supply subtracts burned tokens (1B - 1000 = 999999000)
const dexAsset = formatDexScreenerAsset(sampleMarketRow.token, sampleMarketRow);
assert.equal(dexAsset?.asset.circulatingSupply, "999999000");

console.log("sim:api PASS (Elysium 99901 handlers verified)");
