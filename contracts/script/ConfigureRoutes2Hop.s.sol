// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {Currency, PoolKey} from "../src/interfaces/IUniswapV4.sol";
import {RouteConfig} from "../src/interfaces/ISentVault.sol";
import {SentFactory} from "../src/SentFactory.sol";

/// @notice Configures 2-hop reward routes (Quote -> HYPE -> Stock/Quote) and MEV swap chunk caps
///         on an existing SentFactory deployment on Kinetiq Elysium Mainnet (99901).
///
///         Dry-run (no key needed, simulates as factory.owner()):
///           forge script script/ConfigureRoutes2Hop.s.sol --fork-url https://rpc.elysium.kinetiq.xyz -vv
///
///         Broadcast (requires owner PRIVATE_KEY):
///           forge script script/ConfigureRoutes2Hop.s.sol --rpc-url https://rpc.elysium.kinetiq.xyz --broadcast -vv
contract ConfigureRoutes2Hop is Script {
    address constant DEFAULT_FACTORY = 0xDceAAdD0783Fd9f2528b45F74f0F525ada41D8b7;

    // Verified canonical bridged assets on Elysium Mainnet (99901)
    address constant HYPE = address(0);
    address constant USDC = 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65;
    address constant KNTQ = 0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0;
    address constant WNVDAX = 0x11265018bF2d5a99fb71EFaE73aD670203C1dF44;
    address constant WSPYX = 0x437c847644ff22Cbcf0eA56896aA25504Aad93b4;
    address constant EQTSLA = 0x7559191F12413d122493Fe43dE6d0B4544C6579F;
    address constant WQQQX = 0x9039Ebd84eE2a0e198EB265E692390762995872C;
    address constant EQSPCX = 0x8264c91CedFE6CC078116083d5a3e198c16B1898;

    function run() external {
        SentFactory factory = SentFactory(payable(vm.envOr("FACTORY_ADDRESS", DEFAULT_FACTORY)));
        uint256 pk = vm.envOr("PRIVATE_KEY", uint256(0));

        if (pk != 0) {
            vm.startBroadcast(pk);
        } else {
            vm.startPrank(factory.owner());
        }

        // Bidirectional 2-hop routes via native HYPE (fee=3000, tickSpacing=60, hooks=0x0)
        _setBidirectional2HopViaHype(factory, KNTQ, USDC);
        _setBidirectional2HopViaHype(factory, KNTQ, WNVDAX);
        _setBidirectional2HopViaHype(factory, KNTQ, WSPYX);
        _setBidirectional2HopViaHype(factory, KNTQ, EQTSLA);
        _setBidirectional2HopViaHype(factory, USDC, WNVDAX);
        _setBidirectional2HopViaHype(factory, USDC, WSPYX);
        _setBidirectional2HopViaHype(factory, USDC, EQTSLA);

        // MEV-safe flush swap chunk caps for KNTQ & tokenized stocks (~$2.5k-$3k per clip)
        factory.setMaxSwapChunk(KNTQ, 10_000 ether);
        factory.setMaxSwapChunk(WNVDAX, 20 ether);
        factory.setMaxSwapChunk(WSPYX, 5 ether);
        factory.setMaxSwapChunk(EQTSLA, 10e8);
        factory.setMaxSwapChunk(WQQQX, 5 ether);
        factory.setMaxSwapChunk(EQSPCX, 50e8);

        if (pk != 0) {
            vm.stopBroadcast();
        } else {
            vm.stopPrank();
        }

        // Post-condition sanity checks
        RouteConfig memory kntqToNvda = factory.getRewardRoute(KNTQ, WNVDAX);
        require(kntqToNvda.enabled && kntqToNvda.hasHop2, "KNTQ->wNVDAx 2-hop missing");
        RouteConfig memory usdcToTsla = factory.getRewardRoute(USDC, EQTSLA);
        require(usdcToTsla.enabled && usdcToTsla.hasHop2, "USDC->EQTSLA 2-hop missing");
        require(factory.maxSwapChunk(KNTQ) == 10_000 ether, "KNTQ chunk mismatch");

        console2.log("Configured 14 directed 2-hop routes and 6 maxSwapChunk caps on SentFactory:", address(factory));
    }

    function _v4Key(address a, address b) internal pure returns (PoolKey memory) {
        (address c0, address c1) = a < b ? (a, b) : (b, a);
        return PoolKey({
            currency0: Currency.wrap(c0),
            currency1: Currency.wrap(c1),
            fee: 3000,
            tickSpacing: 60,
            hooks: address(0)
        });
    }

    function _setBidirectional2HopViaHype(SentFactory factory, address a, address b) internal {
        PoolKey memory aToHype = _v4Key(a, HYPE);
        PoolKey memory hypeToB = _v4Key(HYPE, b);
        factory.setRewardRoute(a, b, RouteConfig({enabled: true, hop1: aToHype, hasHop2: true, hop2: hypeToB}));
        factory.setRewardRoute(b, a, RouteConfig({enabled: true, hop1: hypeToB, hasHop2: true, hop2: aToHype}));
    }
}
