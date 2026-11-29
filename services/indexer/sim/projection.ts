import assert from "node:assert/strict";
import { applyEvent, createProjectionState, deriveMarketMetrics } from "../src/projection.ts";

const state = createProjectionState();
const pid = ("0x" + "ab".repeat(32)) as `0x${string}`;

applyEvent(state, {
  kind: "TokenLaunched",
  poolId: pid,
  token: "0x000000000000000000000000000000000000beef",
  vault: "0x000000000000000000000000000000000000cafe",
  creator: "0x0000000000000000000000000000000000001111",
  quote: "0x0000000000000000000000000000000000000000",
  quoteDecimals: 18,
  rewardToken: "0x11265018bF2d5a99fb71EFaE73aD670203C1dF44",
  tokenIs0: false,
  name: "NVDA Ape",
  symbol: "NVDAAPE",
  creatorFeePips: 50_000,
  creatorBps: 2000,
  buybackBurnBps: 3000,
  holderBps: 5000,
  startTick: 169800,
  graduationTick: 141600,
});

applyEvent(state, { kind: "HookSwap", poolId: pid, quoteAmount: 10n ** 19n, tickAfter: 155700 });
const mid = deriveMarketMetrics(state.markets.get(pid)!);
assert.equal(mid.graduationBps, 5000);

applyEvent(state, { kind: "Graduated", poolId: pid, tick: 141600 });
applyEvent(state, { kind: "BuybackBurned", poolId: pid, tokensBurned: 5_000n * 10n ** 18n });
applyEvent(state, { kind: "DividendsStreamed", poolId: pid, amount: 2n * 10n ** 18n });
applyEvent(state, { kind: "ProtocolSentBurned", sentBurned: 1_000_000n * 10n ** 18n });

const m = state.markets.get(pid)!;
assert.equal(m.graduated, true);
assert.equal(deriveMarketMetrics(m).graduationBps, 10_000);
assert.equal(m.totalBurned, 5_000n * 10n ** 18n);
assert.equal(m.totalDividends, 2n * 10n ** 18n);
assert.equal(state.totalSentBurned, 1_000_000n * 10n ** 18n);

console.log("sim:projection PASS (Elysium V4 projection verified)");
