<p align="center">
  <a href="https://sentmarkets.xyz">
    <img src=".github/assets/sent-hero.svg" alt="SENT — Zero-Fee Uniswap V4 Launchpad on Kinetiq Elysium" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://sentmarkets.xyz"><img src="https://img.shields.io/badge/LIVE_APP-sentmarkets.xyz-C6F600?style=for-the-badge&labelColor=0D1216" alt="Live App" /></a>
  <a href="https://github.com/Sent-lab/Sent/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Sent-lab/Sent/ci.yml?branch=main&style=for-the-badge&label=CI&labelColor=0D1216" alt="CI Status" /></a>
  <a href="https://elysium.kinetiq.xyz/explorer/address/0xDceAAdD0783Fd9f2528b45F74f0F525ada41D8b7"><img src="https://img.shields.io/badge/ELYSIUM_MAINNET-CHAIN_99901-34D399?style=for-the-badge&labelColor=0D1216" alt="Elysium Mainnet 99901" /></a>
  <a href="https://x.com/sentmarkets"><img src="https://img.shields.io/badge/X-@sentmarkets-FFFFFF?style=for-the-badge&logo=x&logoColor=FFFFFF&labelColor=0D1216" alt="X @sentmarkets" /></a>
</p>

<p align="center">
  <strong>Launch tokens directly into permanently locked Uniswap V4 pools on Kinetiq Elysium.</strong><br/>
  Zero launch fee · Composable Buyback &amp; Burn · 100% On-Chain Streaming Stock Dividends · 50/30/20 <code>$SENT</code> Flywheel
</p>

<p align="center">
  <a href="https://sentmarkets.xyz">Launchpad App</a> ·
  <a href="https://sentmarkets.xyz/create">Launch Studio</a> ·
  <a href="https://sentmarkets.xyz/explore">Explore Markets</a> ·
  <a href="https://sentmarkets.xyz/portfolio">Portfolio</a> ·
  <a href="https://sentmarkets.xyz/changelog">Roadmap &amp; Changelog</a> ·
  <a href="https://api.sentmarkets.xyz/health">Live API</a> ·
  <a href="https://x.com/sentmarkets">X (@sentmarkets)</a>
</p>

---

## On-Chain Architecture & Flywheel

<p align="center">
  <img src=".github/assets/sent-flywheel.svg" alt="SENT On-Chain Fee Routing & $SENT Buyback Flywheel" width="100%" />
</p>

### Why SENT

| Capability | Design |
| :--- | :--- |
| **Direct-to-Pool Uniswap V4** | Every launch seeds 100% of its `1,000,000,000` fixed-supply ERC-20 into a single-sided Uniswap V4 pool (`PoolKey.fee = 0`) from block 1 — zero bonding-curve migration gap. |
| **Permanent LP Lock** | Enforced at the hook level (`SentHook 0x2ACC`): `beforeRemoveLiquidity` permanently reverts and `beforeAddLiquidity` allows `SentFactory` initial seeding only. |
| **Zero Launch Fee** | `0 HYPE` protocol creation fee (gas only). Quotes use deterministic per-asset `startTick` presets with no fragile launch-time oracle dependency. |
| **Composable `SentVault`** | Each token deploys an EIP-1167 minimal clone vault with lower-only swap tax (`0%` vanilla or `1%–10%`), optional decaying anti-sniper protection (exempting atomic Dev Buy), and flexible fee allocation across up to **5 Creator wallets**, **Token Buyback & Burn (`0xdead`)**, and **1-Hour Linear Streaming Dividends**. |
| **On-Chain Stock Dividends** | Synthetix-style O(1) 1-hour linear stream immune to flash-buy sniping — auto-routes fees via Elysium's live Uniswap V4 pools into tokenized stocks (`wNVDAx`, `wSPYx`, `EQTSLA`) or native quotes (`HYPE`, `KNTQ`, `USDC`). |
| **50 / 30 / 20 `$SENT` Flywheel** | Every swap pays a flat `0.40%` protocol fee to `ProtocolFeeVault`: **50%** buys back & permanently burns `$SENT` to `0xdead`, **30%** funds Marketing, and **20%** funds Treasury. |
| **Review === Calldata** | Contract ABIs flow directly from Foundry (`pnpm abis`), V4 curve math lives canonically in `packages/economics`, and every user signature is built and verified deterministically via `packages/sdk`. |

---

## Live Mainnet Contracts — Kinetiq Elysium (`99901`)

Deployed at blocks `13,307,707 – 13,307,849` on **Elysium Mainnet**:

| Contract | Role | Verified Mainnet Address |
| :--- | :--- | :--- |
| **`SentFactory`** | Permissionless V4 token + pool + vault deployer | [`0xDceAAdD0783Fd9f2528b45F74f0F525ada41D8b7`](https://elysium.kinetiq.xyz/explorer/address/0xDceAAdD0783Fd9f2528b45F74f0F525ada41D8b7) |
| **`SentHook` (`0x2ACC`)** | Permanent LP lock, anti-sniper & exact fee settlement | [`0x2709627671f0E3E791e1296738b54f7e06046acc`](https://elysium.kinetiq.xyz/explorer/address/0x2709627671f0E3E791e1296738b54f7e06046acc) |
| **`SentRouter`** | Slippage-guarded single-hop V4 swap execution | [`0x68cB326A82eEaf9C2bB0d17F8Bb44110A906CD7D`](https://elysium.kinetiq.xyz/explorer/address/0x68cB326A82eEaf9C2bB0d17F8Bb44110A906CD7D) |
| **`ProtocolFeeVault`** | 50% `$SENT` Buyback & Burn / 30% Mkt / 20% Treasury | [`0x0B2cDEE782bBea1e812c50a23567C430F9067246`](https://elysium.kinetiq.xyz/explorer/address/0x0B2cDEE782bBea1e812c50a23567C430F9067246) |
| **`SentVault` (Impl)** | EIP-1167 clone implementation for per-token vaults | [`0xf6347859cC23ccdc8cDB5761E0CEC25A05B2102D`](https://elysium.kinetiq.xyz/explorer/address/0xf6347859cC23ccdc8cDB5761E0CEC25A05B2102D) |

### Supported Launch Quotes & Dividend Assets

| Category | Curated Elysium `99901` Assets |
| :--- | :--- |
| **Native & Ecosystem Pairs** | `HYPE` (Native), `KNTQ`, `USDC` |
| **Tokenized Stocks / RWA** | `wNVDAx`, `wSPYx`, `EQTSLA`, `wQQQx`, `EQSPCX` |

---

## Repository Layout

```text
contracts/          Solidity 0.8.28 (Cancun) V4 Hook, Factory, Token, Vault, ProtocolFeeVault, Router + fork tests
packages/
  config/           Canonical Elysium 99901 / 99801 addresses, curated quotes/stocks & strict env validation
  contracts/        Compiler-exported ABIs (`pnpm abis`)
  economics/        Canonical Uniswap V4 tick, dev-buy curve, graduation, anti-sniper & 50/30/20 split math
  sdk/              Deterministic TransactionIntent builders (Review === Calldata)
  database/         PostgreSQL schema, migrations & typed query layer
  realtime/         WebSocket channel protocol & chain freshness envelopes
  observability/    Structured JSON logging & Prometheus metrics
services/
  indexer/          Elysium ~108ms block/event ingestion, adaptive chunking, reorg safety & combined background mode
  api/              Fastify REST API (`/v1/config`, `/v1/markets`, `/v1/prices`, `/v1/markets/:id/events`, `/v1/flywheel`)
  realtime/         WebSocket fan-out gateway backed by transactional Postgres `LISTEN/NOTIFY`
  worker/           Multi-timeframe OHLCV candle aggregator (`1m`–`1d`) + MEV-safe vault flush & `$SENT` buyback keeper
apps/
  web/              Next.js 15 Trading Terminal, Launch Studio (Live Dual Donuts), Portfolio (Multicall3) & Flywheel UI
infra/
  docker/           Multi-service backend & Next.js standalone Dockerfiles + local/public Compose & Caddy SSL configs
  deployment/       Production env templates & Elysium 99901 recovery runbook
docs/
  API.md            REST & WebSocket API reference (`api.sentmarkets.xyz` / `ws.sentmarkets.xyz`)
ROADMAP.md          Public product roadmap (mirrored live at `sentmarkets.xyz/changelog`)
CHANGELOG.md        Shipped release log (mirrored live at `sentmarkets.xyz/changelog`)
```

---

## Quickstart & Verification

```bash
# 1. Install workspace dependencies (Node >= 22, pnpm 10)
pnpm install

# 2. Run Solidity unit, fuzz & live Elysium 99901 fork E2E tests
forge test --root contracts --fork-url https://rpc.elysium.kinetiq.xyz -vv

# 3. Verify exported ABIs, TypeScript types, all 17 simulation suites & Next.js build
pnpm abis
pnpm typecheck
pnpm sim:all
pnpm --filter @sent/web build

# 4. Run full 6-service local stack against live Elysium Mainnet (99901)
docker compose -f infra/docker/docker-compose.yml up -d --build
```
