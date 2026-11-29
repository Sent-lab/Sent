# SENT v2 on Kinetiq Elysium (`99901`) Implementation Plan

> **

**Goal:** Strip all obsolete HyperEVM `999` code from the SENT monorepo and build, test, and prepare deployment for **SENT v2** on Kinetiq Elysium (`99901` / `99801`) — a Uniswap V4 direct-to-pool launchpad with Flap-style composable on-chain vaults (Creator Split, Buyback & Burn, 100% On-Chain 1-Hour Streaming Stock Dividends in `wNVDAx`/`wSPYx`/`EQTSLA`/`HYPE`) and a `50/30/20` `$SENT` official buyback-and-burn flywheel.

**Architecture:** Six minimal Solidity `0.8.28` contracts (`SentHook`, `SentFactory`, `SentToken`, `SentVault` EIP-1167 clone, `ProtocolFeeVault`, `SentRouter`) integrate natively with Elysium's live Uniswap V4 `PoolManager` (`0xE2e1...23F1`) using `PoolKey.fee = 0`, permanently locked LP, quote-denominated swap fees (`0.40%` protocol + `0%–10%` creator + optional decaying anti-sniper), Synthetix-style O(1) 1-hour on-chain dividend streaming, and MEV-safe role-gated auto-swaps with a v2.1 `permissionlessSwapper` upgrade slot. Canonical shared packages (`config`, `economics`, `contracts`, `sdk`, `database`), backend services (`indexer`, `api`, `realtime`, `worker`), and the Next.js Volt Lime `#C6F600` terminal bind directly to compiled ABIs and preserve **One Canonical Source** and **Review ≡ Calldata**.

**Tech Stack:** Solidity `0.8.28` (Cancun EVM) + Foundry `1.8.1`, OpenZeppelin Contracts, TypeScript 5.7, `viem`, Node `v22`, `pnpm 10.33`, Turborepo, Fastify, PostgreSQL, WebSockets, Next.js App Router.

**Spec:** `docs/specs/elysium-v2-design.md`

---

## Global Constraints

- **Target Chains:** Kinetiq Elysium Mainnet (`chainId: 99901`, RPC `https://rpc.elysium.kinetiq.xyz`) and Testnet (`chainId: 99801`, RPC `https://testnet-rpc.elysium.kinetiq.xyz`). Zero remaining references to HyperEVM `999`, `sWHYPE`, `WrappedXStock`, Pyth/Chainlink shims, `big-blocks.py`, or off-chain Merkle `finalizer`/`stockback`.
- **Canonical Elysium V4 Addresses (`99901`):** `PoolManager = 0xE2e105D3F7209A9DA11f83cCf3E7398a753823F1`, `StateView = 0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE`, `Quoter = 0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5`, `PositionManager = 0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518`, `UniversalRouter = 0x1B341FDD55d56F8E08409A2C25DDFad93Eb03C1a`, `Permit2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3`.
- **Curated Quotes & Stocks (`99901`):** `HYPE` (`0x0`, 18d), `USDC` (`0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65`, 6d), `KNTQ` (`0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0`, 18d), `wNVDAx` (`0x11265018bF2d5a99fb71EFaE73aD670203C1dF44`, 18d), `wSPYx` (`0x437c847644ff22Cbcf0eA56896aA25504Aad93b4`, 18d), `EQTSLA` (`0x7559191f12413d122493fe43de6d0b4544c6579f`, 8d), `wQQQx` (`0x9039Ebd84eE2a0e198EB265E692390762995872C`, 18d), `EQSPCX` (`0x8264c91cedfe6cc078116083d5a3e198c16b1898`, 8d). Verified live 1-hop vanilla V4 routes (`fee=3000, ts=60, hooks=0x0`): `HYPE/USDC`, `HYPE/KNTQ`, `HYPE/wNVDAx`, `HYPE/wSPYx`, `HYPE/EQTSLA`.
- **Fee & Split Constants:** `launchFee = 0`; `PROTOCOL_FEE_PIPS = 4_000` (`0.40%`); `MAX_CREATOR_FEE_PIPS = 100_000` (`10%`); `MAX_EARLY_BUY_FEE_PIPS = 950_000` (`95%`); `MAX_EARLY_BUY_WINDOW = 1800`s; `STREAM_DURATION = 3600`s; `ProtocolFeeVault` default split = `5000 / 3000 / 2000` (`50%` Buyback+Burn `$SENT` / `30%` Marketing / `20%` Treasury); `PoolKey.fee = 0`; `graduationTicks = 28_200`; fixed supply `1_000_000_000 * 1e18`.
- **LP & Security Invariants:** `beforeRemoveLiquidity` permanently reverts; `beforeAddLiquidity` allows `SentFactory` initial seed only; zero external vault calls during `beforeSwap`/`afterSwap`; zero ERC-20 transfer tax; `SentHook` extracts fees strictly in quote currency.
- **Foundry invocation on Windows:** Prepend `$env:USERPROFILE\.foundry\bin` to `PATH` before calling `forge`.
- **One Canonical Source & Review ≡ Calldata:** ABIs come strictly from `pnpm abis` (`contracts/out` → `packages/contracts/src`); math lives in `packages/economics`; frontend transaction modal previews must match exact calldata built by `packages/sdk`.

## Review Focus

1. **Currency ordering reversal (`token < quote` vs `quote < token`)**: Native `HYPE` (`0x0`) is always `currency0`, whereas an ERC-20 quote like `wNVDAx` (`0x1126...`) or `USDC` (`0xb47c...`) can sort *above* or *below* a CREATE2 `SentToken` address — wrong tick sign or `zeroForOne` direction breaks seeding, fee extraction, and graduation. Pinned in Task 5 (`test_LaunchAndTrade_BothCurrencyOrders`).
2. **Zero circulating `eligibleSupply` when fees flush**: If `flush()` runs before any non-excluded holder holds tokens (e.g. only Dev Buy burned or vault flushed immediately), dividing by `eligibleSupply == 0` would revert or permanently trap rewards unless buffered in `unallocatedDividends` and rolled into the next active stream. Pinned in Task 3 (`test_FlushWithZeroEligibleSupply_BuffersAndDistributesLater`).
3. **Reverting creator recipient wallet (contract/blacklist) blocking `flush()`**: A malicious or reverting address in `creatorRecipients[]` must never brick `flush()`, buyback-burn, or holder dividends; creator payouts must strictly use pull-based `claimableCreator[recipient]`. Pinned in Task 3 (`test_RevertingCreatorRecipient_DoesNotBlockFlushOrClaims`).
4. **Native `HYPE` (`0x0`) vs ERC-20 settlement & leftover ETH in `PoolManager` / `SentRouter` / `SentVault`**: Native ETH/HYPE in V4 settles via `PM.settle{value: amount}()` whereas ERC-20 settles via `PM.sync(currency)` → `transfer(PM, amount)` → `PM.settle()`. Mismatching either causes silent reverts or stuck ETH. Pinned in Task 5 (`test_Fork_NativeHypeAndERC20QuoteSettlement`).
5. **Anti-sniper + `0%` base tax + Dev Buy / Buyback-Burn exemptions**: Launching with `creatorFeePips = 0` and `earlyBuyFeeStartPips = 900_000` must still clone `SentVault` (defaulting to `buybackBurnBps = 10_000`), exempt the creator's atomic Dev Buy from the 90% sniper tax (charging only `0.40%` protocol fee), and exempt `SentVault`/`ProtocolFeeVault` buybacks from all hook fees. Pinned in Task 5 (`test_ZeroTaxWithAntiSniper_AndExemptions`).

---

## File Structure Map

- **Delete:** Legacy HyperEVM `999` contracts (`contracts/src/*.sol` old set, `contracts/test/*`, `contracts/invariants/*`, `contracts/broadcast/DeployMainnet.s.sol/999`), `packages/stockback`, `services/{finalizer,stockback,keeper}`, `infra/deployment/big-blocks.py`, `docs/SENT_MASTERPLAN_V19.md`, `apps/web/src/app/operator/`.
- **Create (Contracts):**
  - `contracts/src/interfaces/IUniswapV4.sol`, `contracts/src/interfaces/ISentVault.sol`
  - `contracts/src/libraries/HookMiner.sol`, `contracts/src/libraries/TickMath.sol`
  - `contracts/src/SentToken.sol`, `contracts/src/SentVault.sol`, `contracts/src/ProtocolFeeVault.sol`
  - `contracts/src/SentHook.sol`, `contracts/src/SentFactory.sol`, `contracts/src/SentRouter.sol`
  - `contracts/script/DeployElysium.s.sol`, `contracts/script/LaunchSentOfficial.s.sol`
  - `contracts/test/{V4InterfaceFork.t.sol,SentVault.t.sol,ProtocolFeeVault.t.sol,SentLaunchpad.t.sol,SentForkE2E.t.sol}`
- **Modify (Shared Packages):** `packages/contracts/scripts/export-abis.ts`, `packages/config/src/{chain.ts,env.ts}`, `packages/economics/src/{index.ts,fees.ts,v4.ts}`, `packages/sdk/src/{index.ts,intent.ts,metadata.ts}`, `packages/database/migrations/0001_elysium_v2.sql`, `packages/types/src/index.ts`.
- **Modify (Services):** `services/indexer/src/{ingest.ts,projection.ts,main.ts}`, `services/api/src/{handlers.ts,server.ts}`, `services/realtime/src/server.ts`, `services/worker/src/{jobs.ts,keeper.ts,main.ts}`.
- **Modify (Web):** `apps/web/src/lib/{wallet.ts,transactions.ts,live.ts,api.ts}`, `apps/web/src/app/{page.tsx,create/page.tsx,t/[address]/page.tsx,flywheel/page.tsx,explore/page.tsx}` + modular Flap UI components.

---

### Task 1: Clean-Slate Pruning of HyperEVM `999` & Workspace Reset

**Files:**
- Delete: all old `contracts/src/*.sol`, `contracts/src/interfaces/*`, `contracts/src/lib/*`, `contracts/test/*`, `contracts/invariants/*`, `contracts/script/*`, `contracts/broadcast/DeployMainnet.s.sol/999`, `packages/stockback`, `services/finalizer`, `services/stockback`, `services/keeper`, `infra/deployment/big-blocks.py`, `docs/SENT_MASTERPLAN_V19.md`, `apps/web/src/app/operator`
- Modify: `contracts/foundry.toml`, `package.json`, `packages/contracts/scripts/export-abis.ts`

**Interfaces:**
- Produces: Clean monorepo with zero HyperEVM `999` files; `contracts/foundry.toml` configured for `solc 0.8.28`, `evm_version = "cancun"`, `optimizer_runs = 1000`, Elysium RPC aliases `[rpc_endpoints] elysium = ...` & `elysium_testnet = ...`.

- [ ] **Step 1: Delete obsolete HyperEVM `999` contracts, packages, services, docs, and infra scripts**

Remove every path listed in the Delete section above (keep `contracts/lib/forge-std` and `contracts/lib/openzeppelin-contracts`, keep `docs/superpowers/`).

- [ ] **Step 2: Clean `contracts/foundry.toml` for Elysium Cancun EVM**

Set `solc_version = "0.8.28"`, `evm_version = "cancun"`, `optimizer = true`, `optimizer_runs = 1000`, `via_ir = true`, `bytecode_hash = "none"`, `[rpc_endpoints]` for `elysium` (`https://rpc.elysium.kinetiq.xyz`) and `elysium_testnet` (`https://testnet-rpc.elysium.kinetiq.xyz`), and remove the old HyperEVM 3M/30M dual-block comments & profiles.

- [ ] **Step 3: Update `package.json` description & scripts, `packages/contracts/scripts/export-abis.ts`, and prune stale `finalizer`/`stockback`/`keeper` references in `infra/` & `tests/`**

Update root `package.json` description to `"SENT v2 - Flap-Style V4 Launchpad & Stocks Vaults on Kinetiq Elysium (99901)"`, remove dead `sim:stockback`, `sim:twab-edges`, `sim:finalizer`, `sim:determinism`, `fixtures:merkle`, `sim:v3`, `fixtures:v3` scripts. Update `EXPORTED` in `packages/contracts/scripts/export-abis.ts` to `["SentFactory", "SentHook", "SentToken", "SentVault", "ProtocolFeeVault", "SentRouter"] as const`. Remove obsolete `finalizer`/`stockback`/`keeper` entries in `infra/` and legacy HyperEVM `999` tests in `tests/` so `tsconfig.check.json` stays clean.

- [ ] **Step 4: Verify clean repo state & git diff**

Run: `git status --short` and verify `contracts/lib/openzeppelin-contracts` and `contracts/lib/forge-std` are intact and no HyperEVM `999` contract files remain.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "chore: prune legacy HyperEVM 999 contracts, stockback/finalizer, and obsolete docs"
```

---

### Task 2: Canonical Uniswap V4 Interfaces, `ISentVault`, `TickMath`, and `HookMiner`

**Files:**
- Create: `contracts/src/interfaces/IUniswapV4.sol`
- Create: `contracts/src/interfaces/ISentVault.sol`
- Create: `contracts/src/libraries/TickMath.sol`
- Create: `contracts/src/libraries/HookMiner.sol`
- Test: `contracts/test/V4InterfaceFork.t.sol`

**Interfaces:**
- Produces:
  - `IUniswapV4.sol`: `type Currency is address;`, `type PoolId is bytes32;`, `type BalanceDelta is int256;`, `type BeforeSwapDelta is int256;`, `struct PoolKey { Currency currency0; Currency currency1; uint24 fee; int24 tickSpacing; address hooks; }`, `struct ModifyLiquidityParams`, `struct SwapParams`, `IPoolManager` (`unlock`, `initialize`, `modifyLiquidity`, `swap`, `take`, `settle`, `sync`, `extsload`), `IUnlockCallback`, `IHooks`, `IStateView` (`getSlot0`, `getLiquidity`), `IV4Quoter` (`quoteExactInputSingle`), `Hooks` flag bit constants (`BEFORE_INITIALIZE_FLAG = 1 << 13`, `BEFORE_ADD_LIQUIDITY_FLAG = 1 << 11`, `BEFORE_REMOVE_LIQUIDITY_FLAG = 1 << 9`, `BEFORE_SWAP_FLAG = 1 << 7`, `AFTER_SWAP_FLAG = 1 << 6`, `BEFORE_SWAP_RETURNS_DELTA_FLAG = 1 << 3`, `AFTER_SWAP_RETURNS_DELTA_FLAG = 1 << 2`, `ALL_HOOK_MASK = (1 << 14) - 1`), and `BalanceDelta` / `BeforeSwapDelta` helper pack/unpack functions + `PoolIdLibrary.toId(PoolKey)`.
  - `ISentVault.sol`: `interface ISentVault { function onTokenTransfer(address from, address to, uint256 value) external; function poolId() external view returns (bytes32); function flush(uint256 minBuybackOut, uint256 minRewardOut) external; }`
  - `TickMath.sol`: `MIN_TICK = -887272`, `MAX_TICK = 887272`, `MIN_SQRT_PRICE`, `MAX_SQRT_PRICE`, `getSqrtPriceAtTick(int24)` and `getTickAtSqrtPrice(uint160)`.
  - `HookMiner.sol`: `find(address deployer, uint160 flags, bytes memory creationCode, bytes memory constructorArgs) internal pure returns (address hookAddress, bytes32 salt)`.

- [ ] **Step 1: Write the failing fork verification test `contracts/test/V4InterfaceFork.t.sol`**

```solidity
// Verifies our minimal IUniswapV4 ABI & PoolId hashing match live Elysium 99901 PoolManager & StateView
function test_Fork_LiveElysiumV4PoolState() external {
    // HYPE (0x0) / wNVDAx (0x1126...dF44), fee=3000, ts=60, hooks=0x0
    PoolKey memory key = PoolKey({
        currency0: Currency.wrap(address(0)),
        currency1: Currency.wrap(0x11265018bF2d5a99fb71EFaE73aD670203C1dF44),
        fee: 3000,
        tickSpacing: 60,
        hooks: address(0)
    });
    (uint160 sqrtPriceX96, int24 tick,,) = IStateView(0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE).getSlot0(PoolIdLibrary.toId(key));
    uint128 liq = IStateView(0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE).getLiquidity(PoolIdLibrary.toId(key));
    assertGt(sqrtPriceX96, 0);
    assertGt(liq, 0);
    assertEq(TickMath.getTickAtSqrtPrice(sqrtPriceX96), tick);
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `$env:PATH="$env:USERPROFILE\.foundry\bin;$env:PATH"; forge test --root contracts --match-contract V4InterfaceForkTest --fork-url https://rpc.elysium.kinetiq.xyz -vv`
Expected: FAIL (missing interface/library files).

- [ ] **Step 3: Implement `IUniswapV4.sol`, `ISentVault.sol`, `TickMath.sol`, and `HookMiner.sol`**

Implement canonical Uniswap v4-core bit layouts (`BalanceDelta` upper 128 bits = `amount0`, lower 128 bits = `amount1`; `BeforeSwapDelta` upper 128 bits = `specifiedDelta`, lower 128 bits = `unspecifiedDelta`; exact Uniswap v3/v4 `TickMath` bit-shift constants; deterministic CREATE2 salt loop in `HookMiner`).

- [ ] **Step 4: Run fork test to verify exact ABI & tick math parity against live Elysium `99901`**

Run: `$env:PATH="$env:USERPROFILE\.foundry\bin;$env:PATH"; forge test --root contracts --match-contract V4InterfaceForkTest --fork-url https://rpc.elysium.kinetiq.xyz -vv`
Expected: PASS (`sqrtPriceX96 > 0`, `liq > 0`, `TickMath.getTickAtSqrtPrice` matches live `StateView` tick exactly).

- [ ] **Step 5: Commit**

```bash
git add contracts/src/interfaces contracts/src/libraries contracts/test/V4InterfaceFork.t.sol
git commit -m "feat(contracts): add canonical Uniswap V4 interfaces, ISentVault, TickMath, and HookMiner"
```

---

### Task 3: `SentToken.sol` & `SentVault.sol` (100% On-Chain 1-Hour Streaming Dividends + Split + Buyback/Burn)

**Files:**
- Create: `contracts/src/SentToken.sol`
- Create: `contracts/src/SentVault.sol`
- Test: `contracts/test/SentVault.t.sol`

**Interfaces:**
- Consumes: `IUniswapV4.sol`, `ISentVault.sol`, OpenZeppelin `ERC20`, `ERC20Permit`, `SafeERC20`, `Clones`, `ReentrancyGuard`.
- Produces:
  - `SentToken`: `constructor(string name, string symbol, address initialHolder, address dividendVault_)` minting `1_000_000_000e18` to `initialHolder`; zero transfer tax; calls `ISentVault(dividendVault).onTokenTransfer(from, to, value)` in `_update` iff `dividendVault != address(0)`.
  - `SentVault`:
    - `struct VaultInitParams { address poolManager; address hook; address factory; address router; address token; address quote; address rewardToken; address creator; bytes32 poolId; PoolKey tokenPoolKey; bool tokenIs0; address[] creatorRecipients; uint16[] creatorSharesBps; uint16 buybackBurnBps; uint16 holderBps; }`
    - `initialize(VaultInitParams calldata params) external` (one-time init for EIP-1167 clone; enforces `sum(creatorSharesBps) + buybackBurnBps + holderBps == 10_000`, max 5 creator recipients, `creatorRecipients[i] != address(0)`).
    - `flush(uint256 minBuybackOut, uint256 minRewardOut) external` — permissionless if `buybackBurnBps == 0 && (holderBps == 0 || rewardToken == quote)`, otherwise gated to `factory.keeper() || creator || factory.owner() || factory.permissionlessSwapper()`; pulls accrued quote from `hook.claimVaultFees(poolId)` (capped by `maxSwapChunk` if needed or full pending); credits pull-based `claimableCreator[r]`; executes V4 buyback & burn to `DEAD`; swaps quote→`rewardToken` via `factory.getRewardRoute(quote, rewardToken)` if needed and starts/extends 1-hour linear Synthetix stream (`STREAM_DURATION = 3600`).
    - `claimCreatorFees() external` (100% permissionless pull-claim for any creator recipient).
    - `claimDividends() external` (100% permissionless pull-claim for any token holder).
    - `pendingDividends(address account) external view returns (uint256)`.
    - `onTokenTransfer(address from, address to, uint256 value) external` (callable ONLY by `token`; O(1) Synthetix `rewardPerToken()` update; excludes `PoolManager`, `hook`, `vault`, `router`, `factory`, `address(0)`, `DEAD`).

- [ ] **Step 1: Write failing unit & security tests in `contracts/test/SentVault.t.sol`**

Include tests covering:
- `test_SplitMath_CreatorBuybackDividends` (verifies exact BPS split, pull-based creator claim unlocked immediately)
- `test_StreamingDividends_KillsFlashBuySniping` (flushes `100e18` reward, attacker buys 90% of supply in same block and claims → gets `0`, after 1800s gets linear half, existing holder over full 3600s gets pro-rata share)
- `test_FlushWithZeroEligibleSupply_BuffersAndDistributesLater` *(Review Focus #2)* (flushes while `eligibleSupply == 0` → `unallocatedDividends == amount`, does not revert; once Alice holds tokens and next flush/sync occurs, full amount streams to Alice)
- `test_RevertingCreatorRecipient_DoesNotBlockFlushOrClaims` *(Review Focus #3)* (recipient 0 is a contract reverting on `receive()` → `flush()` succeeds, recipient 1 claims cleanly, holders claim dividends cleanly)
- `test_AccessControl_RoleGatedSwapsVsPermissionlessNoSwap` (unauthorized caller reverts on swap vault `flush`, succeeds on non-swap vault `flush`; `factory.permissionlessSwapper()` succeeds when set)
- `testFuzz_DividendConservation` (arbitrary sequence of buys/transfers/flushes/warps/claims → `sum(claimed + pending) <= totalNotifiedRewards`, zero overdraw)

- [ ] **Step 2: Run tests to verify they fail**

Run: `$env:PATH="$env:USERPROFILE\.foundry\bin;$env:PATH"; forge test --root contracts --match-contract SentVaultTest -vv`
Expected: FAIL (contracts not created yet).

- [ ] **Step 3: Implement `SentToken.sol` and `SentVault.sol`**

Use a clean mock `PoolManager` & `SentHook` inside `SentVault.t.sol` for fast deterministic unit/fuzz tests (live V4 fork tests run in Task 5). Keep `DEAD = 0x000000000000000000000000000000000000dEaD` and `MAGNITUDE = 1e30` for high precision on 6d/8d/18d tokens. Handle both native `HYPE` (`address(0)`) and ERC-20 payouts cleanly (`(bool ok,) = to.call{value: amt}("")` vs `SafeERC20.safeTransfer`).

- [ ] **Step 4: Run tests to verify all unit + fuzz tests pass**

Run: `$env:PATH="$env:USERPROFILE\.foundry\bin;$env:PATH"; forge test --root contracts --match-contract SentVaultTest -vv`
Expected: PASS (all unit & fuzz tests green).

- [ ] **Step 5: Commit**

```bash
git add contracts/src/SentToken.sol contracts/src/SentVault.sol contracts/test/SentVault.t.sol
git commit -m "feat(contracts): implement SentToken and EIP-1167 SentVault with 1h on-chain streaming dividends"
```

---

### Task 4: `ProtocolFeeVault.sol` (`50/30/20` Split + `$SENT` Buyback & Burn + Pre-`$SENT` Buffer)

**Files:**
- Create: `contracts/src/ProtocolFeeVault.sol`
- Test: `contracts/test/ProtocolFeeVault.t.sol`

**Interfaces:**
- Consumes: `IUniswapV4.sol`, `SentHook.collectProtocol(address quote)`, `SentFactory.getRewardRoute(address quote, address target)` (for non-HYPE quotes converted to HYPE before buying `$SENT`), OpenZeppelin `Ownable2Step`, `SafeERC20`, `ReentrancyGuard`.
- Produces:
  - `constructor(address poolManager_, address initialOwner)` initializing `buybackBps = 5000`, `marketingBps = 3000`, `treasuryBps = 2000`.
  - `setCoreAddresses(address hook_, address factory_, address keeper_)` (owner-only).
  - `setSplitBps(uint16 buybackBps_, uint16 marketingBps_, uint16 treasuryBps_)` (owner-only, enforces sum == `10_000`).
  - `setPermissionlessSwapper(address swapper_)` (owner-only, v2.1 roadmap slot).
  - `setSentTokenAndPool(address sentToken_, PoolKey calldata sentPoolKey_, bool sentIs0_)` (owner-only; configures official `$SENT` pool after launch).
  - `collectAndAllocate(address quote) external` (permissionless pull from `hook.collectProtocol(quote)`, splitting exact `50/30/20` into `buybackBuffer[quote]`, `marketingBalance[quote]`, `treasuryBalance[quote]`, sending rounding dust to `buybackBuffer[quote]`).
  - `executeSentBuyback(address quote, uint256 amountIn, uint256 minSentOut) external` (role-gated to `keeper || owner || permissionlessSwapper`; reverts cleanly if `sentToken == address(0)`; swaps `quote` → `$SENT` via V4 `PoolManager` and burns to `DEAD`; emits `ProtocolSentBurned(quote, amountIn, sentBurned)`).
  - `withdrawMarketing(address quote, address to, uint256 amount)` & `withdrawTreasury(address quote, address to, uint256 amount)` (owner-only).

- [ ] **Step 1: Write failing tests in `contracts/test/ProtocolFeeVault.t.sol`**

Test: `test_DefaultSplit_50_30_20`, `test_PreSentBuffer_AccumulatesAndExecutesAfterSetSentPool`, `test_ExecuteSentBuyback_RoleGatedAndBurnsToDead`, `test_SetSplitBps_RevertsIfSumNot10000`, `test_WithdrawMarketingAndTreasury_OnlyOwner`.

- [ ] **Step 2: Run test to verify it fails**

Run: `$env:PATH="$env:USERPROFILE\.foundry\bin;$env:PATH"; forge test --root contracts --match-contract ProtocolFeeVaultTest -vv`
Expected: FAIL.

- [ ] **Step 3: Implement `ProtocolFeeVault.sol`**

Support both native `HYPE` (`address(0)`) via `receive() external payable` and ERC-20 quotes cleanly. When `quote != sentQuote` (e.g. fees arrived in `USDC` or `KNTQ`, while `$SENT` trades against `HYPE`), swap `quote → HYPE` using `factory.getRewardRoute(quote, address(0))` then `HYPE → $SENT` inside one `PoolManager.unlock` callback!

- [ ] **Step 4: Run tests to verify pass**

Run: `$env:PATH="$env:USERPROFILE\.foundry\bin;$env:PATH"; forge test --root contracts --match-contract ProtocolFeeVaultTest -vv`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add contracts/src/ProtocolFeeVault.sol contracts/test/ProtocolFeeVault.t.sol
git commit -m "feat(contracts): implement ProtocolFeeVault with 50/30/20 split and $SENT buyback-burn"
```

---

### Task 5: `SentHook.sol`, `SentFactory.sol`, `SentRouter.sol` + Live Elysium Mainnet Fork E2E Test

**Files:**
- Create: `contracts/src/SentHook.sol`
- Create: `contracts/src/SentFactory.sol`
- Create: `contracts/src/SentRouter.sol`
- Test: `contracts/test/SentLaunchpad.t.sol`
- Test: `contracts/test/SentForkE2E.t.sol`

**Interfaces:**
- Consumes: `IUniswapV4.sol`, `ISentVault.sol`, `TickMath.sol`, `SentToken.sol`, `SentVault.sol`, `ProtocolFeeVault.sol`.
- Produces:
  - `SentHook`:
    - Hook flags: `BEFORE_INITIALIZE | BEFORE_ADD_LIQUIDITY | BEFORE_REMOVE_LIQUIDITY | BEFORE_SWAP | AFTER_SWAP | BEFORE_SWAP_RETURNS_DELTA | AFTER_SWAP_RETURNS_DELTA` (`0x2AC0 | 0x0C` = exact bitmask checked via `HookMiner`).
    - `registerPool(PoolId id, PoolState calldata state)` (factory-only).
    - `previewFeePips(PoolId id, bool isBuy) external view returns (uint24 protocolPips, uint24 creatorPips, uint24 sniperPips)` (canonical fee view for SDK & `Review ≡ Calldata`).
    - `claimVaultFees(PoolId id) external returns (uint256)` (vault-only pull).
    - `collectProtocol(address quote) external returns (uint256)` (protocolFeeVault-only pull).
    - `lowerCreatorFee(PoolId id, uint24 newFeePips)` & `lockCreatorFee(PoolId id)` & `transferPoolCreator(PoolId id, address newCreator)` / `acceptPoolCreator(PoolId id)`.
    - Events: `HookSwap(bytes32 indexed poolId, address indexed sender, bool isBuy, uint256 quoteAmount, uint256 tokenAmount, uint256 protocolFee, uint256 vaultFee, int24 tickAfter)`, `Graduated(bytes32 indexed poolId, int24 tick, uint256 timestamp)`, `CreatorFeeLowered(bytes32 indexed poolId, uint24 newFeePips)`, `CreatorFeeLocked(bytes32 indexed poolId)`.
  - `SentFactory`:
    - `setQuoteConfig(address quote, QuoteConfig calldata cfg)` & `setRewardRoute(address quote, address rewardToken, RouteConfig calldata route)` & `setKeeper(address)` & `setPermissionlessSwapper(address)`.
    - `predictTokenAddress(address creator, bytes32 salt, string calldata name, string calldata symbol, address dividendVault) external view returns (address)` (and `predictVaultAddress(address creator, bytes32 salt)` so vanity mining works deterministically with zero circular address dependency!).
    - `launch(LaunchParams calldata p) external payable returns (address token, address vault, bytes32 poolId)`:
      - Deploys `SentVault` EIP-1167 deterministic clone first (so `dividendVault` address is known before `SentToken` CREATE2!),
      - Deploys `SentToken` via creator-bound CREATE2 salt `keccak256(abi.encode(msg.sender, p.salt))`,
      - Initializes `SentVault` & registers pool on `SentHook`,
      - Unlocks `PoolManager`, initializes pool (`PoolKey.fee = 0`) at `startTick`, seeds 100% of `1_000_000_000e18` supply as single-sided LP in `[startTick, maxTick]` (handling BOTH `tokenIs0 == false` and `tokenIs0 == true` cleanly!),
      - If `p.devBuyQuoteAmount > 0`, executes atomic Dev Buy (exempt from anti-sniper & circular creator tax, paying only `0.40%` protocol fee) and sends bought tokens to `msg.sender` enforcing `tokensOut >= p.devBuyMinTokensOut`!
      - Emits `TokenLaunched(address indexed token, address indexed vault, bytes32 indexed poolId, address creator, address quote, address rewardToken, uint24 creatorFeePips, uint24 earlyBuyFeeStartPips, uint32 earlyBuyFeeWindow, uint16 creatorBps, uint16 buybackBurnBps, uint16 holderBps, int24 startTick, int24 graduationTick, string name, string symbol, string metadataUri)`.
  - `SentRouter`:
    - `swapExactIn(PoolKey calldata key, bool zeroForOne, uint256 amountIn, uint256 minAmountOut, uint256 deadline) external payable returns (uint256 amountOut)` (handles native `HYPE` + ERC-20 seamlessly, refunds unused ETH if any).
    - `quoteExactIn(PoolKey calldata key, bool zeroForOne, uint256 amountIn) external returns (uint256 amountOut, uint256 protocolFee, uint256 vaultFee)` (calls V4 `Quoter` + `SentHook.previewFeePips` so frontend `Review ≡ Calldata` is exact).

- [ ] **Step 1: Write failing fork & edge-case tests in `contracts/test/SentForkE2E.t.sol` and `contracts/test/SentLaunchpad.t.sol`**

Pin ALL 5 Review Focus cases explicitly:
- `test_Fork_FullLifecycle_HypeMemePaysWNVDAxStockDividends_AndBurnsSent`:
  1. Mines `SentHook` salt with `HookMiner`, deploys all 6 contracts against live Elysium `99901` fork (`PoolManager 0xE2e1...23F1`).
  2. Configures `HYPE`, `USDC`, `wNVDAx`, `wSPYx`, `EQTSLA` quotes & live V4 1-hop routes (`HYPE → wNVDAx`, `HYPE → wSPYx`, `HYPE → EQTSLA`).
  3. Launches official `$SENT` (`creatorFeePips = 10_000` = `1%`, `buybackBurnBps = 10_000`), calls `ProtocolFeeVault.setSentTokenAndPool(...)`.
  4. Launches meme token `$NVDAAPE` paired with native `HYPE` (`0x0`), `creatorFeePips = 50_000` (`5%`), `earlyBuyFeeStartPips = 500_000` (`50%`, `600s`), split `20% Creator / 30% Buyback+Burn / 50% Holder Dividends in wNVDAx`, with atomic Dev Buy of `1 HYPE`.
  5. Trader Alice buys with `20 HYPE` via `SentRouter`, Trader Bob buys with `30 HYPE` (crossing `graduationTick` → asserts `Graduated` emitted!), Trader Alice sells half back (asserts sell fee collected in `HYPE`, zero meme dump!).
  6. Keeper calls `SentVault.flush(minBuyback, minWNVDAx)` → asserts `$NVDAAPE` burned to `0xdead` > 0, real `wNVDAx` received from live Elysium V4 pool > 0, creator claims `HYPE` immediately (unlocked block 1!).
  7. Warps `3600s` → Alice & Bob call `claimDividends()` → asserts BOTH receive real `wNVDAx` balance > 0 and `PoolManager`/`DEAD` receive `0`!
  8. Keeper calls `ProtocolFeeVault.collectAndAllocate(address(0))` + `executeSentBuyback(address(0), ...)` → asserts real `$SENT` burned to `0xdead` > 0, Marketing = `30%`, Treasury = `20%`!
- `test_LaunchAndTrade_BothCurrencyOrders` *(Review Focus #1)*: launches with `quote = HYPE (0x0)` (`tokenIs0 = false`) AND `quote = wNVDAx` with a salt where `token < wNVDAx` (`tokenIs0 = true`), executes buy + sell + graduation check on BOTH!
- `test_ZeroTaxWithAntiSniper_AndExemptions` *(Review Focus #5)*: launches `creatorFeePips = 0`, `earlyBuyFeeStartPips = 900_000`, `window = 600s` with Dev Buy → asserts Dev Buy pays only `0.40%` protocol fee (NOT 90%), immediate sniper buy pays `~90%` routed to `SentVault` (`buybackBurnBps = 10_000`), and `SentVault` buyback swap pays `0%` hook fee!
- `test_PermanentLpLock_AddAndRemoveRevert`: asserts third-party `addLiquidity` and any `removeLiquidity` revert permanently before and after Graduation.
- `test_CreatorFee_CanOnlyLowerAndLock`: asserts `lowerCreatorFee` works, attempting to raise reverts, after `lockCreatorFee` lowering also reverts.
- `test_Fork_NativeHypeAndERC20QuoteSettlement` *(Review Focus #4)*: verifies zero leftover HYPE stuck in `SentRouter` or `SentHook` after native HYPE and ERC-20 (`USDC`) buys & sells.

- [ ] **Step 2: Run tests to verify they fail**

Run: `$env:PATH="$env:USERPROFILE\.foundry\bin;$env:PATH"; forge test --root contracts --match-contract "Sent(Launchpad|ForkE2E)Test" --fork-url https://rpc.elysium.kinetiq.xyz -vv`
Expected: FAIL (contracts not written yet).

- [ ] **Step 3: Implement `SentHook.sol`, `SentFactory.sol`, and `SentRouter.sol`**

Critical V4 implementation precision:
- When `isBuy` (quote in, token out) and exact-in (`params.amountSpecified < 0`), `beforeSwap` computes `totalFee = uint256(-params.amountSpecified) * effectivePips / 1_000_000`, calls `poolManager.take(quoteCurrency, address(this), totalFee)`, and returns `toBeforeSwapDelta(int128(int256(totalFee)), 0)` so the pool swaps `amountIn - totalFee` cleanly!
- When `!isBuy` (token in, quote out) and exact-in (`params.amountSpecified < 0`), `afterSwap` reads positive quote output `quoteOut` from `BalanceDelta`, computes `totalFee = quoteOut * effectivePips / 1_000_000`, calls `poolManager.take(quoteCurrency, address(this), totalFee)`, and returns `int128(int256(totalFee))` as the hook's unspecified return delta!
- For `SentFactory` single-sided LP seeding: calculate exact liquidity `L` from `TOTAL_SUPPLY = 1e27` across `[tickLower, tickUpper]` using `LiquidityAmounts` math (with 1-wei ceiling safety so `amountNeeded <= 1e27`, burning any <100-wei rounding dust to `DEAD`).
- Store a transient storage flag (`tstore`/`tload`, Cancun native!) inside `SentHook` or pass `sender` check via `SentFactory` / `SentVault` / `ProtocolFeeVault` during `swap` so Dev Buy & Buyback exemptions are tamper-proof!

- [ ] **Step 4: Run ALL Solidity tests (unit + fuzz + live Elysium mainnet fork E2E!)**

Run: `$env:PATH="$env:USERPROFILE\.foundry\bin;$env:PATH"; forge test --root contracts --fork-url https://rpc.elysium.kinetiq.xyz -vv`
Expected: **100% PASS** including full live Elysium V4 `HYPE → wNVDAx` stock dividend swap & `$SENT` buyback-burn!

- [ ] **Step 5: Commit**

```bash
git add contracts/src/SentHook.sol contracts/src/SentFactory.sol contracts/src/SentRouter.sol contracts/test/
git commit -m "feat(contracts): implement SentHook, SentFactory, SentRouter with live Elysium V4 fork E2E"
```

---

### Task 6: Deployment Scripts (`DeployElysium.s.sol` & `LaunchSentOfficial.s.sol`) + Export Canonical ABIs

**Files:**
- Create: `contracts/script/DeployElysium.s.sol`
- Create: `contracts/script/LaunchSentOfficial.s.sol`
- Modify: `packages/contracts/src/*.abi.ts` & `packages/contracts/src/index.ts` (generated by `pnpm abis`)

**Interfaces:**
- Produces: Deterministic Foundry deployment scripts reading `PRIVATE_KEY`, `SAFE_OWNER`, `KEEPER_ADDRESS`, `MARKETING_RECIPIENT`, `TREASURY_RECIPIENT` from env; outputs JSON deployment manifest to `contracts/deployments/99901.json` (or `99801.json`); exports exact ABIs to `packages/contracts/src/`.

- [ ] **Step 1: Write `contracts/script/DeployElysium.s.sol` and `contracts/script/LaunchSentOfficial.s.sol`**

`DeployElysium.s.sol`:
1. Computes exact `SentHook` permission flags and mines CREATE2 salt via `HookMiner.find(CREATE2_DEPLOYER, flags, ...)`.
2. Deploys `ProtocolFeeVault`, `SentVault` (implementation), `SentHook` (via `0x4e59b44847b379578588920cA78FbF26c0B4956C`), `SentFactory`, `SentRouter`.
3. Wires `ProtocolFeeVault.setCoreAddresses(hook, factory, keeper)` and `SentHook.setFactory(factory)`.
4. Registers all 8 Elysium `99901` quotes (`HYPE`, `USDC`, `KNTQ`, `wNVDAx`, `wSPYx`, `EQTSLA`, `wQQQx`, `EQSPCX`) with calibrated `startTick` (`~$2.7k–$3k` opening MC), `graduationTicks = 28_200`, `tickSpacing = 200`, AND all 5 live 1-hop V4 reward routes (`HYPE → wNVDAx`, `HYPE → wSPYx`, `HYPE → EQTSLA`, `HYPE → USDC`, `HYPE → KNTQ`) plus reverse routes (`USDC → HYPE`, `KNTQ → HYPE`).

`LaunchSentOfficial.s.sol`:
1. Calls `SentFactory.launch(...)` for official **`$SENT`** (`quote = HYPE`, `creatorFeePips = 10_000` [1%], `buybackBurnBps = 10_000` [100% Buyback & Burn], optional initial Dev Buy).
2. Calls `ProtocolFeeVault.setSentTokenAndPool(sentToken, sentPoolKey, sentIs0)` so 50% of ALL protocol fees immediately buy back and burn `$SENT`.

- [ ] **Step 2: Dry-run `DeployElysium.s.sol` + `LaunchSentOfficial.s.sol` on live Elysium mainnet fork**

Run: `$env:PATH="$env:USERPROFILE\.foundry\bin;$env:PATH"; forge build --root contracts && forge script contracts/script/DeployElysium.s.sol --root contracts --fork-url https://rpc.elysium.kinetiq.xyz -vv`
Expected: Clean simulation with 0 reverts, prints all 5 deployed addresses and verified hook flags.

- [ ] **Step 3: Export canonical ABIs via `pnpm abis`**

Run: `pnpm abis`
Expected: Generates `SentFactory.abi.ts`, `SentHook.abi.ts`, `SentToken.abi.ts`, `SentVault.abi.ts`, `ProtocolFeeVault.abi.ts`, `SentRouter.abi.ts`, and `packages/contracts/src/index.ts`.

- [ ] **Step 4: Commit**

```bash
git add contracts/script packages/contracts/src
git commit -m "feat(deploy): add Elysium V4 deployment scripts and export canonical contract ABIs"
```

---

### Task 7: Canonical Shared Packages (`config`, `economics`, `sdk`, `database`, `types`, `realtime`)

**Files:**
- Modify: `packages/config/src/chain.ts`, `packages/config/src/env.ts`, `packages/config/sim/env.ts`
- Modify: `packages/economics/src/index.ts`, `packages/economics/src/fees.ts`, Create: `packages/economics/src/v4.ts`, Modify: `packages/economics/sim/reference.ts`
- Modify: `packages/sdk/src/index.ts`, `packages/sdk/src/intent.ts`, `packages/sdk/src/metadata.ts` (+ update sims)
- Modify: `packages/types/src/index.ts`
- Replace migrations in `packages/database/migrations/` with `0001_elysium_v2.sql` and update `packages/database/src/`

**Interfaces:**
- Produces:
  - `packages/config`: `ELYSIUM_MAINNET` (`99901`), `ELYSIUM_TESTNET` (`99801`), `UNISWAP_V4_99901`, `CURATED_QUOTES_99901`, `STOCK_REWARDS_99901`, `SENT_DEPLOYMENTS[chainId]`.
  - `packages/economics`: `computeEffectiveFeePips(baseProtocolPips, creatorFeePips, earlyStartPips, earlyWindow, elapsedSec, isBuy)`, `tickToPriceQuotePerToken(tick, quoteDecimals, tokenIs0)`, `graduationProgressBps(currentTick, startTick, graduationTick, tokenIs0)`, `computeProtocolSplit(feeAmount, buybackBps, marketingBps, treasuryBps)` — exact BigInt parity with Solidity!
  - `packages/sdk`: `Review ≡ Calldata` builders for `buildLaunchIntent`, `buildSwapIntent`, `buildClaimDividendsIntent`, `buildClaimCreatorFeesIntent`, `buildFlushVaultIntent`, `buildLowerFeeIntent`, `buildLockFeeIntent`, `verifyIntentCalldata`.
  - `packages/database`: clean Postgres tables: `indexer_cursor`, `markets` (poolId, token, vault, quote, rewardToken, fees, splits, graduated, currentTick, volumeQuote, totalBurned, totalDividends, metadata), `swaps`, `vault_events` (flush/burn/dividend stream), `protocol_flywheel_events`, `candles`.

- [ ] **Step 1: Write/update unit & differential sims for `config`, `economics`, and `sdk`**

Verify: `computeEffectiveFeePips` anti-sniper linear decay at `t = 0`, `t = window/2`, `t = window`, `isBuy = false`; `graduationProgressBps` for both `tokenIs0 = false` (`HYPE`) and `tokenIs0 = true`; `buildLaunchIntent` & `buildSwapIntent` round-trip calldata decoding (`Review ≡ Calldata`).

- [ ] **Step 2: Implement updated `config`, `economics`, `types`, `sdk`, and `database` packages**

Keep `tsconfig.check.json` happy with zero unused legacy imports.

- [ ] **Step 3: Run typecheck & package sims**

Run: `pnpm sim:config && pnpm sim && pnpm sim:approve && pnpm sim:claim && pnpm sim:metadata`
Expected: All pass with exit code 0.

- [ ] **Step 4: Commit**

```bash
git add packages/ infra/migrations/
git commit -m "feat(packages): migrate config, economics, sdk, types, and database schema to Elysium 99901 V4"
```

---

### Task 8: Backend Services (`indexer`, `api`, `realtime`, `worker` + MEV-Safe Keeper Loop)

**Files:**
- Modify: `services/indexer/src/{ingest.ts,projection.ts,reorg.ts,main.ts}`
- Modify: `services/api/src/{handlers.ts,server.ts,cache.ts,preview.ts}`
- Modify: `services/realtime/src/server.ts`
- Modify: `services/worker/src/{jobs.ts,runner.ts,main.ts}`, Create: `services/worker/src/keeper.ts`

**Interfaces:**
- Consumes: `packages/config`, `packages/contracts`, `packages/economics`, `packages/database`, `packages/realtime`.
- Produces:
  - `services/indexer`: Polls Elysium `99901` (`~108 ms` blocks) in configurable chunks (default `2_000` blocks, adaptive backoff on `-32017` rate-limit / `>10_000` logs), fixes legacy `ingest.ts` timestamp bug (`first.timestamp` / `last.timestamp`), projects `TokenLaunched`, `HookSwap`, `Graduated`, `BuybackBurned`, `DividendsStreamed`, `DividendsClaimed`, `ProtocolSentBurned` + OHLCV candles into Postgres and publishes realtime events.
  - `services/api`: Serves `GET /healthz`, `GET /v1/config`, `GET /v1/markets` (filter: `all | new | graduating | graduated | stocks_dividend`, sort: `trending | mcap | volume | new`), `GET /v1/markets/:poolId` (full pool + vault + live burn + dividend stats), `GET /v1/markets/:poolId/swaps`, `GET /v1/markets/:poolId/candles`, `GET /v1/flywheel` (`$SENT` `50/30/20` totals + burn history), `GET /v1/portfolio/:address`.
  - `services/realtime`: Uses `config.chainId` (`99901`/`99801`, removing hardcoded `999`) in `hello` frame and broadcasts swaps/launches/graduations/burns.
  - `services/worker/src/keeper.ts`: Lightweight MEV-safe auto-flusher & `$SENT` buyback runner: checks `pendingVaultFees` & `ProtocolFeeVault.buybackBuffer`, quotes exact expected output via Elysium V4 `Quoter`, enforces max slippage (`e.g. 150 bps`) and `minFlushThreshold`, and submits `flush(minBuybackOut, minRewardOut)` / `executeSentBuyback(...)` when `KEEPER_PRIVATE_KEY` is configured (gracefully dry-runs/no-ops when unset).

- [ ] **Step 1: Update & run service simulations (`sim:reorg`, `sim:projection`, `sim:api`, `sim:gateway`, `sim:worker`)**

Add test coverage for `keeper.ts` slippage bound calculation (`minOut = quoted * (10000 - maxSlippageBps) / 10000`), `indexer` log chunking + timestamp bounds fix, and `realtime` `chainId: 99901` hello frame.

- [ ] **Step 2: Implement updated `indexer`, `api`, `realtime`, and `worker` services**

Remove all dead references to `stockback`, `finalizer`, `WrappedXStock`, `sWHYPE`, and HyperEVM `999`.

- [ ] **Step 3: Run full `pnpm typecheck` and all backend sims**

Run: `pnpm typecheck && pnpm sim:reorg && pnpm sim:projection && pnpm sim:api && pnpm sim:gateway && pnpm sim:worker`
Expected: Zero TypeScript errors, all backend sims PASS.

- [ ] **Step 4: Commit**

```bash
git add services/
git commit -m "feat(services): migrate indexer, api, realtime, and MEV-safe keeper worker to Elysium 99901"
```

---

### Task 9: Frontend Terminal (`apps/web`) — Flap Launch Studio, Stocks Dividend Claim & `$SENT` Flywheel

**Files:**
- Modify: `apps/web/src/lib/{wallet.ts,transactions.ts,live.ts,api.ts,format.ts}`
- Modify: `apps/web/src/app/{layout.tsx,page.tsx,explore/page.tsx,create/page.tsx,t/[address]/page.tsx,account/page.tsx,creator/page.tsx}`
- Create: `apps/web/src/app/flywheel/page.tsx`
- Create/Update components under `apps/web/src/components/`: `LaunchStudioForm.tsx`, `VaultSplitConfigurator.tsx`, `SwapPanelV4.tsx`, `DividendClaimCard.tsx`, `GraduationBar.tsx`, `ReviewCalldataModal.tsx`, `FlywheelStatsBanner.tsx`

**Interfaces:**
- Consumes: `packages/config`, `packages/contracts`, `packages/economics`, `packages/sdk`.
- Produces: Complete Volt Lime `#C6F600` dark Sora web terminal targeting Elysium `99901` / `99801`:
  - **Wallet fixes:** Global reactive wallet store in `wallet.ts` (fixes per-component `useWallet()` bug), EIP-6963 provider receipt polling in `transactions.ts`, auto chain-switch prompt for `99901` (`Elysium`, native `HYPE`), origin-derived prod WS URL in `live.ts`.
  - **Flap Launch Studio (`/create`):** Free `0 HYPE` launch; Quote selector (`HYPE` default + `USDC`/`KNTQ`/`wNVDAx`/`wSPYx`/`EQTSLA`); Tax slider `0%`–`10%`; Anti-Sniper toggle + decay window (`Off / 5m / 15m / 30m`); Interactive 3-way Vault split (`Creator / Split Wallets` up to 5 + `Buyback & Burn` + `Holder Dividends` with reward asset picker `HYPE` / `wNVDAx` / `wSPYx` / `EQTSLA` / `USDC`); Vanity CREATE2 miner toggle (`...5E47` / `...7777` / `...8888`); Atomic Dev Buy input; `Review ≡ Calldata` confirmation modal.
  - **Trading Terminal (`/t/[address]`):** 1-click native `HYPE` / ERC-20 V4 Swap (`SentRouter`), `0% → 100%` Graduation progress bar & badge, Live Burn counter, **1-Click Live Streaming Stock Dividend Claim Card** (ticks up live per second using `pendingDividends` + `rewardRate`!), Creator Fee Claim + `Lower Fee` / `Lock Fee` + manual `Flush Vault` button for creators.
  - **`$SENT` Flywheel Page (`/flywheel`):** Live `50% Burn / 30% Marketing / 20% Treasury` breakdown, total `$SENT` burned, recent `ProtocolSentBurned` feed, plus Relay cross-chain bridge link.

- [ ] **Step 1: Fix `wallet.ts`, `transactions.ts`, `live.ts`, and `api.ts` for Elysium `99901`**

Eliminate all HyperEVM `999`, `sWHYPE`, and `WrappedXStock` UI code (delete `WrapPanel` references).

- [ ] **Step 2: Build Flap Launch Studio, V4 Trading Terminal, Live Streaming Stock Dividend Claim Card, and `$SENT` Flywheel page**

Ensure every write button routes through `packages/sdk` + `ReviewCalldataModal` (`Review ≡ Calldata`).

- [ ] **Step 3: Run frontend sims, full workspace `pnpm typecheck`, and production `pnpm --filter @sent/web build`**

Run: `pnpm sim:format && pnpm sim:chart && pnpm sim:tx && pnpm typecheck && pnpm --filter @sent/web build`
Expected: Zero TypeScript/Next.js build errors, all sims PASS.

- [ ] **Step 4: Final End-to-End Verification Gate**

Run:
1. `$env:PATH="$env:USERPROFILE\.foundry\bin;$env:PATH"; forge test --root contracts --fork-url https://rpc.elysium.kinetiq.xyz -vv`
2. `pnpm typecheck`
3. `pnpm build`
4. Grep check confirming zero stale `999` / `WHYPEQuoteWrapper` / `WrappedXStock` / `PythAggregatorShim` / `big-blocks` references remain in active source directories.

- [ ] **Step 5: Commit**

```bash
git add apps/web/
git commit -m "feat(web): ship SENT v2 Flap Launch Studio, V4 Trading Terminal, Stocks Dividend Claim, and $SENT Flywheel"
```
