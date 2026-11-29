// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {Currency, PoolKey, Hooks} from "../src/interfaces/IUniswapV4.sol";
import {RouteConfig} from "../src/interfaces/ISentVault.sol";
import {HookMiner} from "../src/libraries/HookMiner.sol";
import {SentVault} from "../src/SentVault.sol";
import {ProtocolFeeVault} from "../src/ProtocolFeeVault.sol";
import {SentHook} from "../src/SentHook.sol";
import {SentFactory} from "../src/SentFactory.sol";
import {SentRouter} from "../src/SentRouter.sol";

/// @notice Deterministic deployment of SENT v2 core on Kinetiq Elysium Mainnet (99901).
///         Run dry-run: forge script script/DeployElysium.s.sol --fork-url elysium -vv
///         Run live:    forge script script/DeployElysium.s.sol --rpc-url elysium --broadcast -vv
contract DeployElysium is Script {
    address constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    address constant POOL_MANAGER = 0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1;
    address constant QUOTER = 0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5;

    // Verified canonical bridged assets on Elysium Mainnet (99901)
    address constant USDC = 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65;
    address constant KNTQ = 0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0;
    address constant WNVDAX = 0x11265018bF2d5a99fb71EFaE73aD670203C1dF44;
    address constant WSPYX = 0x437c847644ff22Cbcf0eA56896aA25504Aad93b4;
    address constant EQTSLA = 0x7559191F12413d122493Fe43dE6d0B4544C6579F;
    address constant WQQQX = 0x9039Ebd84eE2a0e198EB265E692390762995872C;
    address constant EQSPCX = 0x8264c91CedFE6CC078116083d5a3e198c16B1898;

    function run() external {
        uint256 pk = vm.envOr("PRIVATE_KEY", uint256(0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80));
        address deployer = vm.addr(pk);
        address keeper = vm.envOr("KEEPER_ADDRESS", deployer);

        vm.startBroadcast(pk);

        ProtocolFeeVault pfv = new ProtocolFeeVault(POOL_MANAGER, deployer);
        SentVault vaultImpl = new SentVault();

        uint160 flags = Hooks.BEFORE_INITIALIZE_FLAG
            | Hooks.BEFORE_ADD_LIQUIDITY_FLAG
            | Hooks.BEFORE_REMOVE_LIQUIDITY_FLAG
            | Hooks.BEFORE_SWAP_FLAG
            | Hooks.AFTER_SWAP_FLAG
            | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
            | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG;

        bytes memory hookArgs = abi.encode(POOL_MANAGER, address(pfv), deployer);
        (address predictedHook, bytes32 hookSalt) =
            HookMiner.find(CREATE2_DEPLOYER, flags, type(SentHook).creationCode, hookArgs);

        SentHook hook = new SentHook{salt: hookSalt}(POOL_MANAGER, address(pfv), deployer);
        require(address(hook) == predictedHook, "hook salt mismatch");

        SentRouter router = new SentRouter(POOL_MANAGER, QUOTER, address(hook));
        SentFactory factory = new SentFactory(POOL_MANAGER, address(hook), address(vaultImpl), address(router), deployer, keeper);

        hook.setFactory(address(factory));
        pfv.setCoreAddresses(address(hook), address(factory), keeper);

        // Register curated quotes (~$2.7k-$3k opening MC, 28,200 graduation ticks -> ~$45k-$50k MC)
        factory.setQuoteConfig(address(0), SentFactory.QuoteConfig(true, 200, 169800, 200000, 28200, 18)); // HYPE
        factory.setQuoteConfig(USDC, SentFactory.QuoteConfig(true, 200, 404400, 200000, 28200, 6));        // USDC
        factory.setQuoteConfig(KNTQ, SentFactory.QuoteConfig(true, 200, 114200, 200000, 28200, 18));       // KNTQ
        factory.setQuoteConfig(WNVDAX, SentFactory.QuoteConfig(true, 200, 181200, 200000, 28200, 18));     // wNVDAx
        factory.setQuoteConfig(WSPYX, SentFactory.QuoteConfig(true, 200, 194200, 200000, 28200, 18));      // wSPYx
        factory.setQuoteConfig(EQTSLA, SentFactory.QuoteConfig(true, 200, 418400, 200000, 28200, 8));      // EQTSLA
        factory.setQuoteConfig(WQQQX, SentFactory.QuoteConfig(true, 200, 193000, 200000, 28200, 18));      // wQQQx
        factory.setQuoteConfig(EQSPCX, SentFactory.QuoteConfig(true, 200, 407200, 200000, 28200, 8));      // EQSPCX

        // Default MEV swap chunk caps (50 HYPE / 3000 USDC per flush)
        factory.setMaxSwapChunk(address(0), 50 ether);
        factory.setMaxSwapChunk(USDC, 3_000e6);

        // Register verified live 1-hop vanilla V4 routes (fee=3000, ts=60, hooks=0x0)
        _setBidirectionalV4Route(factory, address(0), USDC);
        _setBidirectionalV4Route(factory, address(0), KNTQ);
        _setBidirectionalV4Route(factory, address(0), WNVDAX);
        _setBidirectionalV4Route(factory, address(0), WSPYX);
        _setBidirectionalV4Route(factory, address(0), EQTSLA);

        vm.stopBroadcast();

        console2.log("ProtocolFeeVault:", address(pfv));
        console2.log("SentVaultImpl:   ", address(vaultImpl));
        console2.log("SentHook:        ", address(hook));
        console2.log("SentFactory:     ", address(factory));
        console2.log("SentRouter:      ", address(router));
    }

    function _setBidirectionalV4Route(SentFactory factory, address a, address b) internal {
        (address c0, address c1) = a < b ? (a, b) : (b, a);
        PoolKey memory key = PoolKey({
            currency0: Currency.wrap(c0),
            currency1: Currency.wrap(c1),
            fee: 3000,
            tickSpacing: 60,
            hooks: address(0)
        });
        RouteConfig memory rc = RouteConfig({enabled: true, hop1: key, hasHop2: false, hop2: key});
        factory.setRewardRoute(a, b, rc);
        factory.setRewardRoute(b, a, rc);
    }
}
