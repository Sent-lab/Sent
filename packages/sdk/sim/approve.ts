import assert from "node:assert/strict";
import { ELYSIUM_MAINNET_CHAIN_ID } from "@sent/config";
import { buildApproveIntent } from "../src/intent.ts";

const intent = buildApproveIntent({
  chainId: ELYSIUM_MAINNET_CHAIN_ID,
  token: "0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65",
  tokenSymbol: "USDC",
  spender: "0xa82fF9aFd8f496c3d6ac40E2a0F282E47488CFc9",
  amount: 1_000_000n,
});
assert.equal(intent.kind, "APPROVE");
assert.equal(intent.tx.chainId, 99901);
assert.equal(intent.tx.value, 0n);
assert.ok(intent.tx.data.startsWith("0x095ea7b3"));
console.log("sim:approve PASS");
