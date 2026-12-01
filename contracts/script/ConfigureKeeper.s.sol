// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {SentFactory} from "../src/SentFactory.sol";
import {ProtocolFeeVault} from "../src/ProtocolFeeVault.sol";

/// @notice Rotates the least-privilege Keeper role on SentFactory & ProtocolFeeVault
///         to the dedicated hot Keeper wallet and tops up initial HYPE gas if needed.
///
///         Dry-run:
///           forge script script/ConfigureKeeper.s.sol --fork-url https://rpc.elysium.kinetiq.xyz --sender 0x673464a30Ab9C9195547a659a90C736ac17e715c -vv
///
///         Broadcast (interactive deployer key, --slow prevents RPC batch nonce collisions):
///           forge script script/ConfigureKeeper.s.sol --rpc-url https://rpc.elysium.kinetiq.xyz --broadcast --interactive --slow -vv
contract ConfigureKeeper is Script {
    address constant DEFAULT_FACTORY = 0xDceAAdD0783Fd9f2528b45F74f0F525ada41D8b7;
    address constant DEFAULT_HOOK = 0x2709627671f0E3E791e1296738b54f7e06046acc;
    address constant DEFAULT_PFV = 0x0B2cDEE782bBea1e812c50a23567C430F9067246;
    address constant DEFAULT_KEEPER = 0x5c9d33f966aeb55DB1678fd3C1791165689FB18B;

    function run() external {
        SentFactory factory = SentFactory(payable(vm.envOr("FACTORY_ADDRESS", DEFAULT_FACTORY)));
        address hook = vm.envOr("HOOK_ADDRESS", DEFAULT_HOOK);
        ProtocolFeeVault pfv = ProtocolFeeVault(payable(vm.envOr("PROTOCOL_FEE_VAULT_ADDRESS", DEFAULT_PFV)));
        address keeper = vm.envOr("KEEPER_ADDRESS", DEFAULT_KEEPER);
        uint256 gasTopUp = vm.envOr("KEEPER_GAS_WEI", uint256(0.1 ether));

        uint256 pk = vm.envOr("PRIVATE_KEY", uint256(0));
        if (pk != 0) {
            vm.startBroadcast(pk);
        } else {
            vm.startBroadcast();
        }

        factory.setKeeper(keeper);
        pfv.setCoreAddresses(hook, address(factory), keeper);

        if (gasTopUp > 0 && keeper.balance < 0.05 ether) {
            (bool ok,) = payable(keeper).call{value: gasTopUp}("");
            require(ok, "keeper gas top-up failed");
        }

        vm.stopBroadcast();

        require(factory.keeper() == keeper, "factory keeper mismatch");
        require(pfv.keeper() == keeper, "pfv keeper mismatch");
        console2.log("Keeper rotated to:", keeper);
        console2.log("Keeper HYPE balance (wei):", keeper.balance);
    }
}
