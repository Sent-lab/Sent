# SENT

**Launch memes in HYPE. Pay holders real Stocks.**

SENT v2 is a zero-fee **Uniswap V4 direct-to-pool launchpad** built natively for **Kinetiq Elysium (`chainId: 99901`)**, combining Flap-style composable on-chain vaults (Creator Split, Buyback & Burn, and 100% On-Chain 1-Hour Streaming Stock Dividends in `wNVDAx`, `wSPYx`, `EQTSLA`, or `HYPE`) with the **50 / 30 / 20 official `$SENT` Buyback & Burn flywheel**.

---

## Core Architecture

- **Uniswap V4 Direct-to-Pool (`PoolKey.fee = 0`, Permanent LP Lock):** Every launch seeds 100% of its `1,000,000,000` fixed-supply ERC-20 into a single-sided Uniswap V4 pool from block 1 (`beforeRemoveLiquidity` reverts permanently; `beforeAddLiquidity` allows `SentFactory` initial seed only). No bonding-curve migration gap.
- **Zero Launch Fee & Zero On-Chain Launch Oracle:** `0 HYPE` launch fee (gas only). Quotes (`HYPE`, `USDC`, `KNTQ`, `wNVDAx`, `wSPYx`, `EQTSLA`, `wQQQx`, `EQSPCX`) use curated per-quote `startTick` presets.
- **Composable On-Chain `SentVault` (EIP-1167 Minimal Clone):** Creators pick `0%` (vanilla) or `1%–10%` swap tax (can only lower or permanently lock after launch), optional decaying anti-sniper buy protection (`5m / 15m / 30m`, exempting atomic Dev Buy), and freely allocate 100% of vault fees across:
  - **Creator / Split Wallets** (up to 5 recipients, unlocked from block 1, pull-claim),
  - **Buyback & Burn** (auto-buys token on V4 and burns to `0xdead`),
  - **100% On-Chain Streaming Holder Dividends** (Synthetix-style O(1) 1-hour linear stream immune to flash-buy sniping; auto-swaps `HYPE` directly via Elysium's live Uniswap V4 pools into `wNVDAx`, `wSPYx`, `EQTSLA`, `USDC`, `KNTQ`, or `HYPE`).
- **Official `$SENT` 50 / 30 / 20 Flywheel (`ProtocolFeeVault`):** Every swap collects a flat `0.40%` protocol fee in quote currency: **50%** buys back & permanently burns `$SENT` to `0xdead`, **30%** funds Marketing, and **20%** funds Treasury. Official `$SENT` itself launches with `100%` Buyback & Burn.
- **One Canonical Source & Review ≡ Calldata:** Contract ABIs flow directly from Foundry (`pnpm abis` → `packages/contracts`), V4 tick & fee math lives in `packages/economics`, and every wallet transaction is constructed by `packages/sdk` and verified in `ReviewCalldataModal`.

---

## Repository Layout

```text
contracts/          Solidity 0.8.28 (Cancun) V4 Hook, Factory, Token, Vault, ProtocolFeeVault, Router + fork tests
packages/
  config/           Canonical Elysium 99901 / 99801 addresses, curated quotes/stocks, env validation
  contracts/        Compiler-exported ABIs (`pnpm abis`)
  economics/        Canonical Uniswap V4 tick, graduation, anti-sniper, and 50/30/20 split math
  sdk/              Canonical TransactionIntent builders (Review === Calldata)
  database/         PostgreSQL schema & query layer (`0001_elysium_v2.sql`)
  realtime/         WebSocket protocol & freshness envelopes
  observability/    Structured logging & Prometheus metrics
services/
  indexer/          Elysium 108ms block & event ingestion with adaptive chunking & reorg tracking
  api/              Fastify REST API (`/v1/config`, `/v1/markets`, `/v1/flywheel`)
  realtime/         WebSocket fan-out server
  worker/           Candle aggregator + MEV-safe V4 Quoter vault flush & $SENT buyback keeper
apps/
  web/              Next.js 15 Volt Lime (#C6F600) Flap Launch Studio, V4 Terminal & Flywheel UI
docs/
  specs/            SENT v2 Elysium architecture specification
  plans/            Implementation plan
```

---

## Quickstart

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Run Solidity unit, fuzz & live Elysium mainnet fork E2E tests
forge test --root contracts --fork-url https://rpc.elysium.kinetiq.xyz -vv

# 3. Export canonical ABIs & verify all TypeScript packages, sims & Next.js build
pnpm abis
pnpm typecheck
pnpm sim:all
pnpm --filter @sent/web build

# 4. Dry-run deployment on live Elysium mainnet fork (~0.019 HYPE total gas)
cd contracts
forge script script/DeployElysium.s.sol:DeployElysium --fork-url https://rpc.elysium.kinetiq.xyz -vv
```
