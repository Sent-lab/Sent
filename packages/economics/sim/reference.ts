import assert from "node:assert/strict";
import {
  computeEffectiveFeePips,
  computeProtocolSplit,
  computeSwapFees,
  computeVaultSplit,
  estimateDevBuyOnV4,
  graduationProgressBps,
  isGraduatedTick,
  tickToMarketCapQuote,
} from "../src/index.ts";

// 1. Opening MC for HYPE startTick=169800 (~42.3 HYPE)
const openingMcHype = tickToMarketCapQuote(169800, 18, false);
assert.ok(openingMcHype > 40 && openingMcHype < 45, `unexpected opening MC: ${openingMcHype}`);

// 2. Graduation progress works for BOTH currency orders (tokenIs0=false and tokenIs0=true)
assert.equal(graduationProgressBps(169800, 169800, 141600, false), 0);
assert.equal(graduationProgressBps(155700, 169800, 141600, false), 5000);
assert.equal(graduationProgressBps(141600, 169800, 141600, false), 10000);
assert.equal(isGraduatedTick(141600, 141600, false), true);

assert.equal(graduationProgressBps(-169800, -169800, -141600, true), 0);
assert.equal(graduationProgressBps(-155700, -169800, -141600, true), 5000);
assert.equal(graduationProgressBps(-141600, -169800, -141600, true), 10000);
assert.equal(isGraduatedTick(-141600, -141600, true), true);

// 3. Anti-sniper linear decay matches SentHook.previewFeePips exactly
const atLaunch = computeEffectiveFeePips({
  protocolFeePips: 4_000,
  creatorFeePips: 50_000,
  earlyBuyFeeStartPips: 500_000,
  launchedAtSec: 1000,
  earlyBuyFeeUntilSec: 1600,
  nowSec: 1000,
  isBuy: true,
});
assert.equal(atLaunch.totalPips, 500_000);

const halfway = computeEffectiveFeePips({
  protocolFeePips: 4_000,
  creatorFeePips: 50_000,
  earlyBuyFeeStartPips: 500_000,
  launchedAtSec: 1000,
  earlyBuyFeeUntilSec: 1600,
  nowSec: 1300,
  isBuy: true,
});
assert.equal(halfway.sniperPips, 223_000);
assert.equal(halfway.totalPips, 277_000);

const onSell = computeEffectiveFeePips({
  protocolFeePips: 4_000,
  creatorFeePips: 50_000,
  earlyBuyFeeStartPips: 500_000,
  launchedAtSec: 1000,
  earlyBuyFeeUntilSec: 1600,
  nowSec: 1000,
  isBuy: false,
});
assert.equal(onSell.sniperPips, 0);
assert.equal(onSell.totalPips, 54_000);

// 4. Swap fee & 50/30/20 protocol split exact conservation
const fee = computeSwapFees(10n ** 18n, onSell);
assert.equal(fee.protocolFee + fee.vaultFee + fee.netQuote, 10n ** 18n);

const proto = computeProtocolSplit(10n ** 18n + 1n); // odd wei favors $SENT buyback
assert.equal(proto.buybackSent + proto.marketing + proto.treasury, 10n ** 18n + 1n);
assert.equal(proto.marketing, 300_000_000_000_000_000n);
assert.equal(proto.treasury, 200_000_000_000_000_000n);
assert.equal(proto.buybackSent, 500_000_000_000_000_001n);

const vault = computeVaultSplit(10n ** 18n, [2000], 3000, 5000);
assert.equal(vault.creatorTotal + vault.buybackBurn + vault.holderDividends, 10n ** 18n);

// 5. Dev Buy single-sided V4 constant-liquidity curve estimate parity
const dev50 = estimateDevBuyOnV4({
  quoteIs0StartTick: 169800,
  curveSpan: 200000,
  graduationTicks: 28200,
  quoteDecimals: 18,
  devBuyQuote: 50,
});
assert.ok(dev50.supplyPct > 53 && dev50.supplyPct < 55, `unexpected 50 HYPE supplyPct: ${dev50.supplyPct}`);
assert.equal(dev50.devHoldWarning, true);
assert.ok(dev50.postBuyMcapQuote > dev50.openingMcapQuote * 4);

const dev0 = estimateDevBuyOnV4({
  quoteIs0StartTick: 169800,
  curveSpan: 200000,
  graduationTicks: 28200,
  quoteDecimals: 18,
  devBuyQuote: 0,
});
assert.equal(dev0.tokensOut, 0);
assert.equal(dev0.devHoldWarning, false);

console.log("sim:economics PASS (Elysium V4 parity verified)");
