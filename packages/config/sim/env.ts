import assert from "node:assert/strict";
import { ELYSIUM_MAINNET_CHAIN_ID, CURATED_QUOTES_99901, STOCK_REWARDS_99901 } from "../src/chain.ts";
import { apiEnv, chainEnv, keeperEnv, realtimeEnv, ConfigError } from "../src/env.ts";

// Defaults to Elysium 99901
const cfg = chainEnv({
  RPC_URL: "https://rpc.elysium.kinetiq.xyz",
  FACTORY_ADDRESS: "0x1613beB3B2C4f22Ee086B2b38C1476A3cE7f78E8",
  HOOK_ADDRESS: "0xFE852cd75B3529ca0278989869462d5254C3AacC",
  PROTOCOL_FEE_VAULT_ADDRESS: "0xc3e53F4d16Ae77Db1c982e75a937B9f60FE63690",
});
assert.equal(cfg.chainId, ELYSIUM_MAINNET_CHAIN_ID);
assert.equal(cfg.confirmations, 4);

// Curated quotes include HYPE + stock rewards (wNVDAx, wSPYx, EQTSLA)
assert.equal(CURATED_QUOTES_99901[0]?.symbol, "HYPE");
assert.ok(STOCK_REWARDS_99901.some((a) => a.symbol === "wNVDAx"));
assert.ok(STOCK_REWARDS_99901.some((a) => a.symbol === "wSPYx"));
assert.ok(STOCK_REWARDS_99901.some((a) => a.symbol === "EQTSLA"));

// Keeper rejects malformed key without echoing it
assert.throws(
  () => keeperEnv({ KEEPER_PRIVATE_KEY: "not-a-key" }),
  (err: unknown) => err instanceof ConfigError && !err.message.includes("not-a-key"),
);

const dryKeeper = keeperEnv({});
assert.equal(dryKeeper.privateKey, null);
assert.equal(dryKeeper.maxSlippageBps, 150);
assert.equal(dryKeeper.minFlushUsd, 5);
assert.equal(keeperEnv({ KEEPER_MIN_FLUSH_USD: "12.5" }).minFlushUsd, 12.5);
assert.throws(() => keeperEnv({ KEEPER_MIN_FLUSH_USD: "-1" }), ConfigError);

// PaaS PORT fallback (Railway) while explicit API_PORT/REALTIME_PORT still wins
assert.equal(apiEnv({ PORT: "4000" }).port, 4000);
assert.equal(apiEnv({ PORT: "4000", API_PORT: "8080" }).port, 8080);
assert.equal(realtimeEnv({ PORT: "4001" }).port, 4001);
assert.equal(realtimeEnv({ PORT: "4001", REALTIME_PORT: "8081" }).port, 8081);

console.log("sim:config PASS (Elysium 99901)");
