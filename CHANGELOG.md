# SENT Changelog

What shipped on **SENT** ([sentmarkets.xyz](https://sentmarkets.xyz)).  
Live web view: [sentmarkets.xyz/changelog](https://sentmarkets.xyz/changelog#changelog)

---

## 2026-11-30 — Live at `sentmarkets.xyz` & Genesis Launch

- **Production:** Deployed the full 5-service Elysium Mainnet stack (`Postgres`, combined `indexer + worker`, `api`, `realtime`, `web`) with verified TLS certificates on `sentmarkets.xyz`, `api.sentmarkets.xyz`, and `wss://ws.sentmarkets.xyz` (`lagBlocks: 0`).
- **Genesis Launch:** First mainnet token `$SENTIT` (`FULL SENT`) launched directly into a permanently locked Uniswap V4 pool (`KNTQ` pair), auto-indexed within seconds with live on-chain swaps and candles.
- **Candle Engine:** Fixed `bucketWindow` argument ordering in `services/worker` so all 6 timeframes (`1m`, `5m`, `15m`, `1h`, `4h`, `1d`) aggregate and backfill deterministically.
- **Terminal & Modal:** Rebuilt the token header into a compact `3×2` Bento KPI grid, compacted the 8-column `Trades` table for zero clipping, and replaced the post-confirmation modal CTA with a clean `Done` action.

## 2026-11-30 — Pro Launch Studio, Terminal v2 & Multicall3 Portfolio

- **Launch Studio (`/create`):** Added exact V4 single-sided Dev Initial Buy curve calculator (`~tokens`, `% of 1B supply`, live `$USD` cost, Opening → Post-Buy MCAP, price impact, and `>10%` Dev Hold warning), dual interactive SVG donut charts (Fee Allocation + Supply Split), wallet `%` presets (`25% / 50% / 75% / MAX`), drag-and-drop token photo compression, and up to 5-wallet Creator Splits.
- **Terminal (`/t/[address]`):** Added live HyperCore `$USD` conversion (`/v1/prices`), connected wallet balances, `25% / 50% / 75% / 100%` Sell presets, color-coded Price Impact, `★ Watchlist` & `Share 𝕏`, plus 3 tabbed ledgers (`Trades`, `Vault & Burn Ledger`, and on-chain `Supply & Distribution` donut).
- **Portfolio & Discovery:** Shipped `/portfolio` powered by single-call `Multicall3` (`0xcA11...CA11`) for one-click Stock Dividend & Creator Fee claims, plus `About to Graduate (≥70%)`, `Favorites ★`, and `Quote Pair` filters on `/explore`.

## 2026-11-29 — Kinetiq Elysium Mainnet (`99901`) Contract Deployment

- **Contracts:** Deployed and verified the full SENT v2 suite on Elysium Mainnet (`chainId: 99901`, blocks `13,307,707 – 13,307,849`): `SentFactory`, `SentHook (0x2ACC)`, `SentRouter`, `ProtocolFeeVault` (`50/30/20` split), and `SentVault` EIP-1167 implementation.
- **Liquidity & Vaults:** Activated permanent LP locking (`beforeRemoveLiquidity` reverts), curated Elysium quote configs (`HYPE`, `KNTQ`, `USDC`, `wNVDAx`, `wSPYx`, `EQTSLA`, `wQQQx`, `EQSPCX`), and bidirectional V4 dividend/buyback routes.
- **Verification:** Passed full Foundry unit, fuzz, and live Elysium `99901` fork E2E suites plus 17 off-chain economic, reorg, freshness, and transaction-integrity simulation gates.
