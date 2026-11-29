// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {
    Currency,
    PoolId,
    PoolIdLibrary,
    PoolKey,
    IStateView,
    IV4Quoter,
    Hooks,
    BalanceDelta,
    BalanceDeltaLibrary,
    toBalanceDelta,
    BeforeSwapDelta,
    BeforeSwapDeltaLibrary,
    toBeforeSwapDelta
} from "../src/interfaces/IUniswapV4.sol";
import {TickMath} from "../src/libraries/TickMath.sol";
import {HookMiner} from "../src/libraries/HookMiner.sol";

contract DummyHookTarget {
    constructor(address) {}
}

contract V4InterfaceForkTest is Test {
    address constant STATE_VIEW = 0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE;
    address constant QUOTER = 0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5;
    address constant WNVDAX = 0x11265018bF2d5a99fb71EFaE73aD670203C1dF44;
    address constant WSPYX = 0x437c847644ff22Cbcf0eA56896aA25504Aad93b4;
    address constant EQTSLA = 0x7559191F12413d122493Fe43dE6d0B4544C6579F;
    address constant USDC = 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65;

    function test_DeltaPackingUnpacking() external pure {
        BalanceDelta d = toBalanceDelta(-123456789, 987654321);
        assertEq(BalanceDeltaLibrary.amount0(d), -123456789);
        assertEq(BalanceDeltaLibrary.amount1(d), 987654321);

        BeforeSwapDelta b = toBeforeSwapDelta(42000, -17);
        assertEq(BeforeSwapDeltaLibrary.getSpecifiedDelta(b), 42000);
        assertEq(BeforeSwapDeltaLibrary.getUnspecifiedDelta(b), -17);
    }

    function test_TickMathRoundTrip() external pure {
        int24[6] memory ticks = [int24(-887200), int24(-200000), int24(-200), int24(0), int24(169800), int24(887200)];
        for (uint256 i = 0; i < ticks.length; i++) {
            uint160 sqrtP = TickMath.getSqrtPriceAtTick(ticks[i]);
            assertEq(TickMath.getTickAtSqrtPrice(sqrtP), ticks[i]);
        }
    }

    function test_HookMinerFindsExactFlags() external pure {
        uint160 flags = Hooks.BEFORE_INITIALIZE_FLAG
            | Hooks.BEFORE_ADD_LIQUIDITY_FLAG
            | Hooks.BEFORE_REMOVE_LIQUIDITY_FLAG
            | Hooks.BEFORE_SWAP_FLAG
            | Hooks.AFTER_SWAP_FLAG
            | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
            | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG;

        (address predicted, bytes32 salt) = HookMiner.find(
            address(0x4e59b44847b379578588920cA78FbF26c0B4956C),
            flags,
            type(DummyHookTarget).creationCode,
            abi.encode(address(0xBEEF))
        );
        assertEq(uint160(predicted) & Hooks.ALL_HOOK_MASK, flags);
        assertTrue(salt != bytes32(0) || predicted != address(0));
    }

    function test_Fork_LiveElysiumV4PoolsAndQuoter() external {
        if (block.chainid != 99901) return;

        address[4] memory assets = [USDC, WNVDAX, WSPYX, EQTSLA];
        for (uint256 i = 0; i < assets.length; i++) {
            PoolKey memory key = PoolKey({
                currency0: Currency.wrap(address(0)),
                currency1: Currency.wrap(assets[i]),
                fee: 3000,
                tickSpacing: 60,
                hooks: address(0)
            });
            PoolId id = PoolIdLibrary.toId(key);
            (uint160 sqrtPriceX96, int24 tick,,) = IStateView(STATE_VIEW).getSlot0(id);
            assertGt(sqrtPriceX96, 0, "pool uninitialized");
            assertEq(TickMath.getTickAtSqrtPrice(sqrtPriceX96), tick, "tick mismatch");
            if (assets[i] == USDC || assets[i] == WNVDAX) {
                uint128 liq = IStateView(STATE_VIEW).getLiquidity(id);
                assertGt(liq, 0, "core pool empty");
            }
        }

        // Verify live V4 Quoter on HYPE -> wNVDAx
        IV4Quoter.QuoteExactSingleParams memory qp = IV4Quoter.QuoteExactSingleParams({
            poolKey: PoolKey({
                currency0: Currency.wrap(address(0)),
                currency1: Currency.wrap(WNVDAX),
                fee: 3000,
                tickSpacing: 60,
                hooks: address(0)
            }),
            zeroForOne: true,
            exactAmount: 1 ether,
            hookData: ""
        });
        (uint256 amountOut,) = IV4Quoter(QUOTER).quoteExactInputSingle(qp);
        assertGt(amountOut, 0, "wNVDAx quote zero");
    }
}
