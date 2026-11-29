# SENT v2 on Kinetiq Elysium (`99901`) — Design Specification

**Date:** 2026-11-30  
**Status:** Ready for User Approval (Builder Check Completed)  
**Target Chain:** Kinetiq Elysium Mainnet (`chainId: 99901`) & Testnet (`chainId: 99801`)  
**Selected Approach:** Approach 1 — Uniswap V4 Direct-to-Pool Hook (`PoolKey.fee = 0`, Permanently Locked LP) + Unified EIP-1167 `SentVault` Clone (100% On-Chain 1-Hour Streaming Dividends) + Role-Gated MEV-Safe Auto-Swaps + `$SENT` 50/30/20 Flywheel

---

## 1. Intent & Why

SENT is pivoting **100% off HyperEVM (`999`)** onto **Kinetiq Elysium (`99901`)** (Arbitrum Orbit/Nitro L2 using native `HYPE` gas, `~108 ms` blocks, full Cancun EVM, zero 3M/30M dual-block lane limits). Everything tied to HyperEVM `999` (`sWHYPE`, `WrappedXStock`, Pyth/Chainlink shims, `big-blocks.py`, off-chain Merkle finalizer, legacy HyperEVM deploy artifacts) is to be **completely removed**.

### Competitive Position on Elysium
Live REA & on-chain analysis of Elysium's two incumbents (**Montra**: `$184.5M` volume / `$3.1M` fees in 3 weeks; **Ascend V5**: `5.1K` launches) revealed two decisive facts:
1. **98.1% of Elysium launchpad volume trades in native `HYPE` (78%) and `KNTQ` (20%)**, while pure stock-quoted pairs (`wNVDAx`, `wSPYx`, `EQSPCX`, `EQTSLA`) represent `<0.3%` of volume because traders hold `HYPE`, not idle equities.
2. **100% of Elysium's active DEX liquidity lives in Uniswap V4 `PoolManager` (`0xE2e1...23F1`)**, including verified live 1-hop vanilla pools (`fee=3000, ts=60, hooks=0x0`) for `HYPE/USDC`, `HYPE/KNTQ`, `HYPE/wNVDAx`, `HYPE/wSPYx`, and `HYPE/EQTSLA`.

**SENT v2's Wedge (Flap-Style Composable Tax & Stocks Vaults on V4):**
- Match Montra's zero-friction UX (**native `HYPE` `0x0`**, **`0 HYPE` launch fee**, **Uniswap V4 direct-to-pool from block 1**, **unlocked creator fees**, **creator-configurable anti-sniper decay**, **atomic Dev Buy**, **0% → 100% Graduation milestone**).
- Beat both Montra & Ascend with **Flap-style composable tokenomics in 1 unified on-chain Vault**: every creator chooses `0%` (vanilla) or `1%–10%` tax and freely allocates 100% of it across **Creator/Split Wallets**, **Buyback & Burn**, and **100% On-Chain Holder Dividends** — including paying holders real tokenized stocks (**`wNVDAx`, `wSPYx`, `EQTSLA`**) auto-swapped directly via Elysium's live Uniswap V4 pools even when the token trades against `HYPE`!
- Align the whole platform with an official **`$SENT`** token: **50% of all protocol fees** across the entire launchpad (+ **100% of `$SENT`'s own creator/vault fee**) buy back and burn `$SENT` permanently, while **30%** funds Marketing and **20%** funds Treasury.

**Timeline constraint:** The user wants SENT v2 **shippable and deployable today** — every design choice optimizes for minimum moving parts, clean security invariants, and zero unnecessary infrastructure.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Clean-slate Elysium (`99901` / `99801`) codebase:** Delete all dead HyperEVM `999`, `sWHYPE`, `WrappedXStock`, Pyth/Chainlink oracle shim, `big-blocks.py`, and off-chain Merkle finalizer (`services/finalizer`, `services/stockback`, `packages/stockback`) code.
- **Uniswap V4 Direct-to-Pool Launchpad:** 100% token supply seeded into a single-sided V4 pool on block 1 with zero migration failure risk, vanity CREATE2 address support, atomic Dev Buy, and `0% → 100%` Graduation tick milestone.
- **Creator Control & Unlocked Fees:** Creator fees claimable from block 1 (never locked by escrow); optional creator-configured anti-sniper decaying buy fee at launch; creator can lower or permanently lock their tax rate (never raise it).
- **Flap-Style Composable `SentVault` (100% On-Chain):** Any combination summing to `10,000 bps` across Creator/Split wallets (up to 5 recipients), Buyback & Burn (`0xdead`), and 100% On-Chain Holder Dividends (`accRewardPerShare`, 1-click claim) denominated in quote (`HYPE`, `USDC`, `KNTQ`) OR verified Elysium stocks (`wNVDAx`, `wSPYx`, `EQTSLA`).
- **`$SENT` Official Flywheel:** `$SENT` launches through `SentFactory` with `buybackBurnBps = 10_000` (100% Buyback & Burn). `ProtocolFeeVault` splits protocol fees `50% Buyback & Burn $SENT / 30% Marketing / 20% Treasury` (adjustable via Safe multisig).
- **Preserve Core Repo Quality Rules:** Retain **One Canonical Source** (`packages/config`, `packages/economics`, `packages/sdk`) and **Review ≡ Calldata** verification in the frontend, plus Foundry unit/fuzz/invariant + Elysium mainnet fork tests.

### Non-Goals (Explicitly Out of Scope for v2 Launch Today)
- Classic separate bonding-curve contract + Uniswap V3 migration (we use V4 Direct-to-Pool + Graduation milestone).
- Open third-party permissionless `IVaultFactory` marketplace UI on day 1 (we reserve the `ISentVault` interface on `SentHook` so external factories can be plugged in later without redeploying the Hook).
- Off-chain TWAB/Merkle snapshot rewards or minimum-hold-duration rules (replaced by 100% on-chain real-time `accRewardPerShare` dividends).
- Custom `FeeMarket` Dutch auction / external filler bot network.
- On-chain Chainlink/Pyth/Plumb launch oracles (use zero-oracle per-quote `startTick` presets + HyperCore off-chain display USD prices).
- HyperCore spot orderbook listing custody (`ListingDesk`).

### Anti-Goals (Failure Modes to Prevent)
- **Broken ERC-20 transfers:** Tokens MUST NOT implement transfer-tax deductions; all swap fees are taken cleanly inside `SentHook`.
- **LP / Burned tokens stealing holder dividends:** `PoolManager`, `SentHook`, `SentVault`, `SentRouter`, and `0xdead` MUST be permanently excluded from dividend shares so 100% of holder dividends go to real circulating holders.
- **Swap griefing / sandwich drain inside Vault:** Auto-swaps in `SentVault.flush()` and `ProtocolFeeVault.executeSentBuyback()` MUST NOT execute inside `afterSwap` and MUST NOT be callable with arbitrary `minOut = 0` by untrusted callers; v2.0 gates swap execution to authorized Keeper (`services/worker`) / Token Creator / Safe with V4 `Quoter`-derived `minOut` + `maxSwapChunk` caps (keeping all user claims 100% permissionless, with a Safe-governed `setPermissionlessSwapper(address)` upgrade path reserved for v2.1).
- **Atomic flash-buy dividend sniping:** `SentVault` MUST NOT jump `accRewardPerShare` instantaneously in a single block on `flush()`; each flushed dividend batch streams linearly over `3600` seconds (1 hour) via Synthetix-style O(1) `rewardRate` so atomic flash-buy → claim → sell cannot capture a batch.
- **Unrecoverable funds before `$SENT` exists:** `ProtocolFeeVault` must deploy cleanly *before* `$SENT` is launched, buffering the 50% buyback share until `setSentTokenAndPool(...)` is configured by the owner/Safe.

---

## 3. Verified Elysium (`99901`) Environment & Canonical Addresses

| Parameter | Mainnet (`99901`) | Testnet (`99801`) |
|---|---|---|
| RPC URL | `https://rpc.elysium.kinetiq.xyz` (use keyed RPC in prod) | `https://testnet-rpc.elysium.kinetiq.xyz` |
| Native Gas Token | `HYPE` (`0x0000000000000000000000000000000000000000`, 18d, `~0.5 gwei`) | `HYPE` (18d) |
| Block Time / EVM | `~108 ms` (`~800K` blocks/day), Arbitrum Nitro (`ArbOS 116`), Cancun EVM | Arbitrum Nitro, Cancun EVM |
| Uniswap V4 `PoolManager` | `0xE2e105D3F7209A9DA11f83cCf3E7398a753823F1` | Verify via script at deploy |
| Uniswap V4 `StateView` | `0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE` | Verify via script at deploy |
| Uniswap V4 `Quoter` | `0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5` | Verify via script at deploy |
| Uniswap V4 `PositionManager` | `0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518` | Verify via script at deploy |
| Uniswap V4 `UniversalRouter` | `0x1B341FDD55d56F8E08409A2C25DDFad93Eb03C1a` | Verify via script at deploy |
| `Permit2` | `0x000000000022D473030F116dDEE9F6B43aC78BA3` | Same |
| `Multicall3` / CREATE2 | `0xcA11bde05977b3631167028862bE2a173976CA11` / `0x4e59b44847b379578588920cA78FbF26c0B4956C` | Same |

### Curated Quote & Stock Reward Assets (`99901` Verified Non-Rebasing)

| Symbol | Address (`99901`) | Decimals | Launch Quote? | Stock Dividend Reward? | Verified Live V4 1-Hop Route (`hooks=0x0, fee=3000, ts=60`) | HyperCore Display Market |
|---|---|---:|:---:|:---:|---|---|
| **`HYPE`** (Native) | `0x0000000000000000000000000000000000000000` | 18 | **Yes (Default)** | **Yes** | Native | `@107` (`HYPE/USDC`) |
| **`USDC`** | `0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65` | 6 | **Yes** | **Yes** | `HYPE/USDC` (`liq 3.38e16`) | Par (`$1`) |
| **`KNTQ`** | `0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0` | 18 | **Yes** | **Yes** | `HYPE/KNTQ` (`liq 2.77e23`) | `@334` (`KNTQ/USDC`) |
| **`wNVDAx`** | `0x11265018bF2d5a99fb71EFaE73aD670203C1dF44` | 18 | **Yes** | **Yes (Flagship)** | `HYPE/wNVDAx` (`liq 5.65e21`) | `@702` (`NVDAX/USDC`) |
| **`wSPYx`** | `0x437c847644ff22Cbcf0eA56896aA25504Aad93b4` | 18 | **Yes** | **Yes (Flagship)** | `HYPE/wSPYx` (`liq 1.28e21`) | `@703` (`SPYX/USDC`) |
| **`EQTSLA`** | `0x7559191f12413d122493fe43de6d0b4544c6579f` | 8 | **Yes** | **Yes (Flagship)** | `HYPE/EQTSLA` (`liq 4.89e15`) | `@1156` (`EQTSLA/USDC`) |
| **`wQQQx`** | `0x9039Ebd84eE2a0e198EB265E692390762995872C` | 18 | **Yes** | *Route-ready (enable when V4 liq > 0)* | Pool exists, `liq=0` currently | `@704` (`QQQX/USDC`) |
| **`EQSPCX`** | `0x8264c91cedfe6cc078116083d5a3e198c16b1898` | 8 | **Yes** | *Route-ready (enable when V4 liq > 0)* | Pool exists, `liq=0` currently | `@1163` (`EQSPCX/USDC`) |

*(Note: `WHYPE` `0xbA876237B0F021A6c6D852d6c26E107997cC5E81` is not needed as a separate launch quote since Uniswap V4 `PoolManager` supports native `HYPE` `address(0)` directly!)*

---

## 4. Approaches Considered & Selection

| Approach | Summary | Trade-offs | Decision |
|---|---|---|---|
| **1. Unified `SentVault` Clone + V4 Hook** | 6 clean core contracts (`SentHook`, `SentFactory`, `SentToken`, `SentVault` EIP-1167 clone, `ProtocolFeeVault`, `SentRouter`). Single clone handles any BPS split across Creator, Buyback+Burn, and On-Chain Stocks Dividends via direct V4 `PoolManager` swaps. Reserves `ISentVault` interface for future external factories. | Smallest audit surface, lowest launch gas, zero external keeper/filler dependency, shippable today. Open 3rd-party factory UI deferred to V2.1. | **SELECTED by user** |
| **2. Open Multi-`IVaultFactory` from Day 1** | Separate `VaultRegistry` + 4 vault factory contracts (`Split`, `Buyback`, `Dividend`, `Combo`) with gas-capped module dispatch. | ~2× contracts, tests, and audit surface; delays launch beyond today's target. | Rejected |
| **3. Hook + `FeeMarket` Filler Auction** | Fees auctioned to external MEV/filler bots to source stocks & `$SENT`. | Requires 24/7 active filler bots or dividends/buybacks stall. | Rejected |

---

## 5. Detailed Architecture

```mermaid
flowchart TB
    Creator["Creator / User"] -->|"launch(params) + optional Dev Buy (0 HYPE fee)"| Factory["SentFactory"]
    Factory -->|"CREATE2 vanity"| Token["SentToken (ERC-20 + optional O(1) Dividend Hook)"]
    Factory -->|"EIP-1167 clone"| Vault["SentVault (ISentVault)"]
    Factory -->|"Initialize & seed 100% single-sided LP"| PM["Uniswap V4 PoolManager (0xE2e1...)"]

    Trader["Trader"] -->|"swapExactIn (native HYPE or ERC-20)"| Router["SentRouter"]
    Router -->|"unlock + swap"| PM
    PM <-->|"beforeSwap / afterSwap fee extraction + Graduated check"| Hook["SentHook"]

    Hook -->|"Protocol Fee (0.40%)"| PFV["ProtocolFeeVault"]
    Hook -->|"Creator Tax (0%–10% + Anti-Sniper)"| Vault

    PFV -->|"50%"| SentBB["Buyback & Burn $SENT -> 0xdead"]
    PFV -->|"30%"| Mkt["Marketing Wallet / Safe"]
    PFV -->|"20%"| Trs["Treasury Wallet / Safe"]

    Vault -->|"creatorBps (unlocked block 1!)"| CW["Creator / Split Wallets (1–5)"]
    Vault -->|"buybackBurnBps (100% on $SENT)"| TBB["Buyback & Burn Token -> 0xdead"]
    Vault -->|"holderBps (1-hop V4 swap if Stock)"| Div["On-Chain accRewardPerShare -> 1-Click Claim (HYPE / wNVDAx / wSPYx / EQTSLA)"]
```

### 5.1 Smart Contracts (`contracts/src/`)

Keep all Uniswap V4 interfaces minimal and canonical in `contracts/src/interfaces/IUniswapV4.sol` (matching Elysium's live `PoolManager` ABI: `PoolKey`, `Currency`, `BalanceDelta`, `BeforeSwapDelta`, `IPoolManager`, `IUnlockCallback`, `IHooks`), avoiding bloated external git submodules. `SentHook` address MUST be mined via CREATE2 (`HookMiner`) so its lowest 14 bits match the exact enabled hook flags:
- `BEFORE_INITIALIZE_FLAG` (only `SentFactory` can initialize pools using `SentHook`, and enforces `PoolKey.fee == 0`)
- `BEFORE_ADD_LIQUIDITY_FLAG` (only `SentFactory` can seed initial single-sided LP — permanently blocks third-party LP before and after Graduation)
- `BEFORE_REMOVE_LIQUIDITY_FLAG` (permanently reverts — seeded launch LP can never be withdrawn or rugged)
- `BEFORE_SWAP_FLAG` + `BEFORE_SWAP_RETURNS_DELTA_FLAG` (exact-in buy fee taken cleanly in quote currency)
- `AFTER_SWAP_FLAG` + `AFTER_SWAP_RETURNS_DELTA_FLAG` (sell fee taken cleanly in quote currency — **every single fee is collected in the quote currency, e.g. `HYPE`**, never dumping the meme token on sells! Plus graduation tick check!)

> **LP & Graduation Policy (Locked by User):** Every launched pool uses **`PoolKey.fee = 0`** with permanently locked initial LP (zero third-party `addLiquidity`, zero `removeLiquidity`, zero trapped LP fees in `PoolManager`). Crossing `graduationTick` emits `Graduated(poolId, tick, timestamp)` as a pure milestone/badge/spotlight without altering LP lock or pool fees.

> **Key V4 Design Call (Builder-Verified Advantage):** Taking BOTH buy fees (in `beforeSwap` via `BeforeSwapDelta`) AND sell fees (in `afterSwap` via `afterSwapReturnDelta`) strictly in the **quote currency** (e.g., `HYPE`) means:
> 1. Zero sell-pressure dumps of the meme token to pay fees,
> 2. `SentVault` and `ProtocolFeeVault` ONLY ever receive clean quote currency (`HYPE`/`USDC`/`KNTQ`/stock), making splitting, buying back, and swapping into `wNVDAx`/`wSPYx`/`EQTSLA` dramatically simpler and cheaper!

#### Contract 1: `SentFactory.sol`
- **Owner:** Deployer initially, transferable (2-step `Ownable2Step`) to Safe multisig on `99901`.
- **Quote Configuration (`QuoteConfig`):**
  ```solidity
  struct QuoteConfig {
      bool enabled;
      int24 tickSpacing;       // e.g. 200
      int24 startTick;         // Opening tick for ~1B supply (~$2.7k-$3k opening MC)
      int24 maxTick;           // Curve upper bound (e.g. startTick + 200_000, or symmetric when tokenIs0)
      uint24 graduationTicks;  // e.g. 28_200 (~16.8x price -> ~$45k-$50k MC)
      uint8 quoteDecimals;
  }
  ```
  - **Currency ordering invariant:** Because Uniswap V4 requires `currency0 < currency1`, `SentFactory` handles BOTH `token < quote` (`tokenIs0 = true`, single-sided range `[startTick, maxTick]` or mirrored negative ticks) AND `quote < token` (`tokenIs0 = false`, e.g., when `quote == address(0)` native `HYPE`, `quote` is ALWAYS `currency0` and `token` is ALWAYS `currency1`!).
  - For `quote == address(0)` (`HYPE`), `currency0 = HYPE`, `currency1 = token`. Buying token = `zeroForOne = true` (HYPE in, token out), price (`token/HYPE`) moves DOWN (tick decreases) as token gets more expensive in HYPE. **Exact tick math and sign conventions MUST be shared canonically with `packages/economics` and verified with differential tests & Elysium V4 mainnet fork tests!**
- **Reward Route Registry (`RouteConfig`):**
  ```solidity
  struct RouteConfig {
      bool enabled;
      PoolKey hop1;       // e.g. HYPE/wNVDAx (fee=3000, ts=60, hooks=0x0)
      bool hasHop2;       // false for 1-hop; true for 2-hop via USDC/HYPE
      PoolKey hop2;
  }
  ```
  Mapping `rewardRoutes[quote][rewardToken]` lets the Safe add/update V4 swap routes anytime (enabling `wQQQx` / `EQSPCX` later without upgrading contracts).
- **Launch Parameters (`LaunchParams`):**
  - `name`, `symbol`, `metadataUri` (emitted in `TokenLaunched` event — zero heavy string storage on-chain).
  - `quote` (must be enabled in `quoteConfigs`), `salt` (creator-bound `keccak256(abi.encode(msg.sender, salt))` for anti-front-run vanity CREATE2 mining!).
  - `creatorFeePips` (`0` to `100_000`, i.e., `0%`–`10%`; protocol fee is added on top or bounded so `protocolFeePips + creatorFeePips <= 104_000` — specifically: **Proposal: Protocol Fee = `4_000 pips` (`0.40%`) flat + Creator Tax = `0` to `100_000 pips` (`0%`–`10%`)**, matching Montra's exact competitive rate!).
  - `earlyBuyFeeStartPips` (`0` = disabled, or `creatorFeePips + protocolFeePips` up to `950_000` = `95%`), `earlyBuyFeeWindow` (`0` to `1800` seconds). Linearly decays from `earlyBuyFeeStartPips` down to `baseTotalFeePips` over `earlyBuyFeeWindow` on **buys only** (anti-sniper).
  - `VaultConfig`:
    - `creatorRecipients[]` (max 5 addresses) & `creatorSharesBps[]` (sum = `creatorTotalBps`),
    - `buybackBurnBps`,
    - `holderBps`,
    - `rewardToken` (must equal `quote` OR have an enabled `rewardRoutes[quote][rewardToken]` when `holderBps > 0`),
    - Constraint: `creatorTotalBps + buybackBurnBps + holderBps == 10_000` (when `creatorFeePips > 0`).
  - `devBuyQuoteAmount` + `devBuyMinTokensOut` (atomic Dev Buy in the same transaction via `msg.value` for native `HYPE` or `transferFrom` for ERC-20 quotes!).
- **Launch Fee:** `0` (`launchFee = 0`).

#### Contract 2: `SentHook.sol`
- Stores compact `PoolState` per `PoolId`:
  - `token`, `quote`, `creator`, `vault` (`ISentVault`), `tokenIs0`, `graduated`, `feeLocked`,
  - `creatorFeePips`, `protocolFeePips`, `earlyBuyFeeStartPips`, `earlyBuyFeeUntil`, `launchedAt`, `graduationTick`.
- **Swap Fee Extraction, Anti-Sniper Routing & Exemptions (Builder-Check Locked):**
  - Computes effective total fee = `protocolFeePips` (`4_000` = `0.40%`) + `creatorFeePips` (`0`–`100_000` = `0%`–`10%`) + decaying anti-sniper buy surcharge if `isBuy && block.timestamp < earlyBuyFeeUntil`.
  - **Anti-Sniper Routing (Author Call):** 100% of the decaying anti-sniper buy surcharge routes into the pool's `SentVault` (following its exact Creator / Buyback+Burn / Holder BPS split). If a creator sets `creatorFeePips == 0` while enabling anti-sniper, `SentFactory` still clones a `SentVault` using the creator's chosen split (defaulting to `buybackBurnBps = 10_000` if none provided).
  - **Explicit Fee Exemptions (Author Call):**
    1. **Atomic Dev Buy (`msg.sender == SentFactory` during `launch()`):** Exempt from anti-sniper surcharge and circular creator tax; pays only the base `0.40%` protocol fee.
    2. **Vault & Protocol Buyback+Burn Swaps (`sender == state.vault` or `sender == protocolFeeVault`):** Exempt from creator tax, anti-sniper surcharge, and protocol fee (eliminates recursive self-taxing on `$SENT`'s 100% Buyback+Burn and double-taxing protocol buybacks).
  - Extracts quote fee directly from `PoolManager` via V4 return delta (`beforeSwapReturnDelta` on buys when exact-in quote, `afterSwapReturnDelta` on sells when quote is output).
  - Splits fee on-the-fly:
    - Accrues `protocolFee` in `pendingProtocolFees[quote]`, pulled by `ProtocolFeeVault` via `collectProtocol(quote)`.
    - Accrues `creatorFee` (+ anti-sniper surcharge) in `pendingVaultFees[poolId]`, settled cleanly to `vault` via `SentVault.flush()` calling `hook.claimVaultFees(poolId)` — **zero external calls inside `beforeSwap`/`afterSwap`, making swaps 100% immune to vault reentrancy or revert DoS!**
- **Graduation Check (`afterSwap`):**
  - If `!state.graduated` and current pool tick crosses `state.graduationTick`, sets `state.graduated = true` and emits `Graduated(poolId, tick, block.timestamp)`.
- **Creator Controls (Non-Rug Guaranteed):**
  - `lowerCreatorFee(poolId, newFeePips)`: creator can ONLY decrease `creatorFeePips` (never increase).
  - `lockCreatorFee(poolId)`: permanently freezes `creatorFeePips`.
  - `transferPoolCreator(poolId, newCreator)`: 2-step creator handoff.
- **No Unbounded Loops / Zero Swap Revert Risk:** Hook never calls unknown external contracts during swaps.

#### Contract 3: `SentToken.sol`
- Standard OpenZeppelin `ERC20` + `ERC20Permit` (fixed `1_000_000_000 * 1e18` supply minted at launch directly to `SentFactory` → seeded into `PoolManager`).
- `address public immutable dividendVault;` (`address(0)` when `holderBps == 0`).
- In `_update(from, to, value)`:
  - If `dividendVault != address(0)`, calls `ISentDividendTracker(dividendVault).onTokenTransfer(from, to, value)`.
  - Zero transfer tax — receiver ALWAYS gets exact `value`.

#### Contract 4: `SentVault.sol` (EIP-1167 Minimal Clone — Unified Flap Vault)
Each launched token gets its own lightweight clone initialized with its immutable `VaultConfig`:
1. **MEV-Safe Fee Pull & Split (`flush(uint256 minBuybackOut, uint256 minRewardOut)`):**
   - **Access Control (Locked by User — Option 1A + Roadmap Hook):**
     - If the vault performs **no swaps** (e.g., `buybackBurnBps == 0` AND (`holderBps == 0 || rewardToken == quote`)), `flush(0, 0)` is **100% permissionless**!
     - If the vault performs **swaps** (`buybackBurnBps > 0` OR `rewardToken != quote`), `flush(minBuybackOut, minRewardOut)` is callable by: **(a)** the Safe-authorized Keeper (`factory.keeper()` run by `services/worker`), **(b)** the pool's `creator`, **(c)** the Safe `owner`, OR **(d)** a future Safe-enabled `permissionlessSwapper` contract (v2.1 roadmap upgrade with zero vault redeployment!).
     - All swaps enforce caller-provided `minOut` (computed off-chain from Elysium V4 `Quoter` by `services/worker` or UI) plus a `maxSwapChunk` cap per call.
   - Pulls accrued quote from `SentHook.claimVaultFees(poolId)`.
   - Splits net quote strictly by BPS:
     - **Creator / Split Share (`creatorTotalBps`):** Immediately credited to `claimableCreator[recipient]` (pull-pattern so a reverting recipient can never block `flush()`!) — **100% unlocked from block 1!** Recipients call `claimCreatorFees()` anytime (**100% permissionless**).
     - **Buyback & Burn Share (`buybackBurnBps`):** Executes a bounded Uniswap V4 swap (`quote → token` in the token's own pool, exempt from hook fees) and transfers bought tokens to `0x000000000000000000000000000000000000dEaD`, emitting `BuybackBurned(poolId, quoteSpent, tokensBurned)`.
     - **Holder Dividend Share (`holderBps`):**
       - If `rewardToken == quote`: directly feeds amount into the 1-hour on-chain dividend stream.
       - If `rewardToken != quote` (e.g., `HYPE → wNVDAx` / `wSPYx` / `EQTSLA`): executes direct V4 `PoolManager` swap via `factory.getRewardRoute(quote, rewardToken)` guarded by `minRewardOut`, then feeds `rewardReceived` into the 1-hour on-chain dividend stream.
2. **100% On-Chain O(1) Streaming Dividend Accounting (Author Call — Anti-Flash-Snipe):**
   - Uses Synthetix-style O(1) linear streaming with `STREAM_DURATION = 3600` seconds (1 hour) and `MAGNITUDE = 1e30` (`rewardRate`, `periodFinish`, `lastUpdateTime`, `rewardPerTokenStored`):
     - When a new reward batch `R` arrives via `flush()`: if `block.timestamp >= periodFinish`, `rewardRate = R / 3600`; else `leftover = (periodFinish - block.timestamp) * rewardRate`, `rewardRate = (R + leftover) / 3600`; `periodFinish = block.timestamp + 3600`.
     - Kills atomic flash-buy → flush → claim → sell sniping completely while remaining **100% on-chain** with zero snapshots, zero hold locks, and real-time per-second accrual in the UI!
   - Excluded addresses (permanently ineligible, `eligibleSupply` excludes their balances): `PoolManager`, `SentHook`, `SentVault`, `SentRouter`, `SentFactory`, `address(0)`, `0x0000...dEaD`.
   - `onTokenTransfer(from, to, value)` (callable ONLY by `token`) settles `earned[from]` and `earned[to]` in O(1) using `userRewardPerTokenPaid`, updating `eligibleSupply` whenever tokens enter/leave an excluded address.
   - Edge case: if `eligibleSupply == 0` when `notifyReward` runs, rewards sit in `unallocatedDividends` and automatically seed the stream once `eligibleSupply > 0` (zero lost funds!).
   - **`claimDividends()`:** **100% permissionless** — any holder claims their accrued `wNVDAx` / `wSPYx` / `EQTSLA` / `HYPE` in 1 transaction; `pendingDividends(address)` view powers real-time live UI counter!

#### Contract 5: `ProtocolFeeVault.sol`
- Receives all protocol fees pulled from `SentHook.collectProtocol(quote)` (pulling/accounting is permissionless).
- Configurable BPS split (owner = Safe multisig, invariant `buybackBps + marketingBps + treasuryBps == 10_000`):
  - **Default:** `buybackBps = 5000` (**50%**), `marketingBps = 3000` (**30%**), `treasuryBps = 2000` (**20%**).
- Tracks `buybackBuffer[quote]`, `marketingBalance[quote]`, `treasuryBalance[quote]`.
- **`setSentTokenAndPool(address sentToken, PoolKey sentPoolKey)`:** Called once right after launching `$SENT` official through `SentFactory`. Before this is set, the 50% share safely accumulates in `buybackBuffer[quote]`.
- **`executeSentBuyback(address quote, uint256 amountIn, uint256 minSentOut)`:** Role-gated in v2.0 to authorized Keeper (`services/worker`) / Safe owner (plus Safe-upgradeable `permissionlessSwapper` slot for v2.1 roadmap), with `minSentOut` from V4 `Quoter` + `maxSwapChunk` cap; swaps `quote → HYPE` (if needed via `factory.getRewardRoute`) then `HYPE → $SENT` on `$SENT`'s V4 pool (exempt from hook fees) and burns `$SENT` permanently to `0x0000...dEaD`, emitting `ProtocolSentBurned(quote, quoteSpent, sentBurned)`.
- **`withdrawMarketing(quote, to, amount)`** & **`withdrawTreasury(quote, to, amount)`:** Role/Safe-gated withdrawals.

#### Contract 6: `SentRouter.sol`
- Clean user-facing swap & launch entry point wrapping Uniswap V4 `PoolManager.unlock`:
  - `swapExactIn(PoolKey key, bool zeroForOne, uint256 amountIn, uint256 minAmountOut, uint256 deadline)` — accepts native `HYPE` via `msg.value` or ERC-20 via `transferFrom` / Permit2.
  - `quoteExactIn(...)` (or uses Uniswap V4 `Quoter 0x379F...14f5` + `SentHook.previewFee(...)`) so `packages/sdk` gives exact **Review ≡ Calldata** output!

---

### 5.2 Complete Repository Pruning Plan

| Action | Exact Paths | Reason |
|---|---|---|
| **DELETE** | `contracts/src/WHYPEQuoteWrapper.sol`, `WrappedXStock.sol`, `WrappedXStockFactory.sol`, `ReferencePriceAdapter.sol`, `ChainlinkTokenizedAssetAggregatorShim.sol`, `PythAggregatorShim.sol`, `XStockAssetAdapter.sol`, `XStockRegistry.sol`, `LaunchMarket.sol`, `LaunchToken.sol`, `LaunchpadFactory.sol`, `FeeVault.sol`, `HolderRewardVault.sol`, `GraduationRouter.sol`, `PermanentLiquidityLock.sol` | Replaced cleanly by the 6 Elysium V4 contracts (`SentHook`, `SentFactory`, `SentToken`, `SentVault`, `ProtocolFeeVault`, `SentRouter`). |
| **DELETE** | `contracts/broadcast/DeployMainnet.s.sol/999/`, old `contracts/test/*` & `contracts/invariants/*` for HyperEVM curve/xStock wrapping, `infra/deployment/big-blocks.py`, old HyperEVM `999` Safe batches | Dead HyperEVM `999` artifacts; no dual-block lane on Elysium. |
| **DELETE** | `packages/stockback/`, `services/finalizer/`, `services/stockback/`, `services/keeper/` (or keep minimal optional flush script inside `services/worker`) | Replaced 100% by on-chain `SentVault` `accRewardPerShare` dividends — zero off-chain Merkle finalizer or signer custody! |
| **DELETE** | `docs/SENT_MASTERPLAN_V19.md` (28K lines of HyperEVM `999` spec) & obsolete HyperEVM runbooks | Superseded by this Elysium v2 spec & clean runbook. |
| **REFACTOR** | `contracts/foundry.toml` (remove HyperEVM 3M/30M comments & `optimizer_runs=400` constraint, set Elysium fork RPCs), `packages/config` (chain `99901` & `99801` + curated quotes/stocks), `packages/economics` (V4 tick/price/fee/graduation math), `packages/sdk` (`Review ≡ Calldata` for `SentFactory`, `SentRouter`, `SentVault`), `packages/database` (clean schema for V4 pools, swaps, vaults, burns, dividends) | Preserve canonical architecture & single source of truth on Elysium. |
| **REFACTOR** | `services/indexer`, `services/api`, `services/realtime`, `services/worker` | Recalibrate for `108 ms` Elysium blocks (`~800K/day`, 10k-log RPC chunking + rate-limit backoff); fix legacy `chainId: 999` hardcodes & `ingest.ts` timestamp bug; add lightweight MEV-safe auto-flush & `$SENT` buyback keeper loop to `services/worker` (using V4 `Quoter` for tight `minOut` slippage bounds); index `TokenLaunched`, `HookSwap`, `Graduated`, `BuybackBurned`, `DividendsStreamed`, `DividendsClaimed`, `ProtocolSentBurned`. |
| **REFACTOR** | `apps/web` (delete `WrapPanel` & `/operator/graduation`; fix `useWallet()` global store, EIP-6963 polling, prod WS URL) | Keep Volt Lime `#C6F600` + dark Sora terminal design; build: (1) **Flap Launch Studio** (Quote picker, Tax 0–10%, Anti-Sniper toggle/timer, 3-way Vault split slider + Stock reward picker, Vanity suffix, Atomic Dev Buy), (2) **Trading Terminal** (Live V4 swap, 0–100% Graduation bar, Burn tracker, **1-Click Stock Dividend Claim**), (3) **`$SENT` Flywheel Dashboard** (`50/30/20` live stats & burn ticker), (4) **Bridge link** (`relay.link` / Elysium bridge). |

---

### 5.3 Testing, Security & Same-Day Deployment Flow

1. **Smart Contract Verification (Foundry):**
   - Unit + Fuzz tests for `SentFactory`, `SentHook` (exact fee accounting on buys & sells, anti-sniper linear decay, `Graduated` event, creator `lowerFee`/`lockFee`), `SentToken` + `SentVault` (O(1) `accRewardPerShare` invariant: `sum(claimable) <= vaultRewardBalance` across arbitrary sequences of buys, sells, wallet transfers, burns, and stock flushes!), and `ProtocolFeeVault` (`50/30/20` exact math + pre-`$SENT` buffer + post-`$SENT` buyback & burn).
   - **Elysium Mainnet Fork Test (`--fork-url https://rpc.elysium.kinetiq.xyz`):** End-to-end launch on live Uniswap V4 `PoolManager` (`0xE2e1...23F1`), native `HYPE` buy/sell swaps, graduation trigger, AND live `SentVault.flush()` swapping real `HYPE → wNVDAx` via the live Elysium V4 pool (`fee=3000, ts=60`) and claiming real `wNVDAx`!
2. **Testnet (`99801`) Dry-Run → Mainnet (`99901`) Deploy:**
   - Mine `SentHook` CREATE2 salt matching exact V4 permission bits.
   - Deploy `ProtocolFeeVault`, `SentHook`, `SentVault` (implementation), `SentFactory`, `SentRouter`.
   - Seed Quote Configs (`HYPE`, `USDC`, `KNTQ`, `wNVDAx`, `wSPYx`, `EQTSLA`, `wQQQx`, `EQSPCX`) & V4 Reward Routes (`HYPE → wNVDAx`, `HYPE → wSPYx`, `HYPE → EQTSLA`, `HYPE → USDC`, `HYPE → KNTQ`).
   - Launch official **`$SENT`** via `SentFactory` (`buybackBurnBps = 10_000`) and call `ProtocolFeeVault.setSentTokenAndPool(...)`.
   - Update `packages/config` with deployed addresses, run DB migration, start `indexer`, `api`, `realtime`, `web`.

---

## 6. Explicitly Left to the Builder & Roadmap Notes

### Left to the Builder
The builder may settle the following implementation details without blocking:
- Exact Solidity error names, event field ordering, and internal helper decomposition.
- Exact `minFlushThreshold` defaults per quote (e.g., `0.01 HYPE`, `0.5 USDC`, etc.) and `maxSwapChunk` per call.
- Exact `startTick` & `maxTick` constants per quote derived cleanly from current HyperCore prices to target `~$2.7k–$3k` opening MC and `~$45k–$50k` graduation MC (`graduationTicks = 28_200`).
- Exact Postgres table & Drizzle/SQL migration file structure for the simplified V4 schema.
- Exact UI component layout within the existing Volt Lime `#C6F600` Sora design system.

### Author Calls Recorded (Check While Reviewing)
1. **1-Hour Linear On-Chain Dividend Streaming (`STREAM_DURATION = 3600s`):** Synthetix-style O(1) streaming inside `SentVault` to eliminate atomic flash-buy dividend sniping while keeping 100% on-chain real-time claims.
2. **Fee Exemptions:** Creator's atomic Dev Buy pays only `0.40%` protocol fee (exempt from anti-sniper & circular creator tax); `SentVault` & `ProtocolFeeVault` Buyback+Burn swaps are exempt from all hook fees.
3. **Anti-Sniper Surcharge Routing:** 100% routes into `SentVault` following the token's BPS split (defaults to `buybackBurnBps = 10_000` if `creatorFeePips == 0` with anti-sniper enabled).

### Roadmap (Post-v2.0 Launch)
- **v2.1 Permissionless MEV-Safe Swaps:** Plug a permissionless oracle/auction swapper into the reserved `setPermissionlessSwapper(address)` slot on `SentVault` and `ProtocolFeeVault` without redeploying any pools or vaults.
- **v2.2 Open `IVaultFactory` Marketplace:** Allow third-party Elysium builders to register custom `ISentVault` factories on `SentFactory`.
