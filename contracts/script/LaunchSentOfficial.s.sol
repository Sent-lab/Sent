// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {PoolId, PoolKey} from "../src/interfaces/IUniswapV4.sol";
import {SentFactory} from "../src/SentFactory.sol";
import {SentHook} from "../src/SentHook.sol";
import {ProtocolFeeVault} from "../src/ProtocolFeeVault.sol";

/// @notice Launches official $SENT token through SentFactory (100% Buyback & Burn vault)
///         and wires it into ProtocolFeeVault for the 50/30/20 protocol flywheel.
contract LaunchSentOfficial is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address factoryAddr = vm.envAddress("FACTORY_ADDRESS");
        address hookAddr = vm.envAddress("HOOK_ADDRESS");
        address pfvAddr = vm.envAddress("PROTOCOL_FEE_VAULT_ADDRESS");
        uint256 devBuyHype = vm.envOr("SENT_DEV_BUY_WEI", uint256(0));
        uint24 creatorFeePips = uint24(vm.envOr("SENT_TAX_PIPS", uint256(10_000))); // default 1.00%
        string memory metadataUri = vm.envOr("SENT_METADATA_URI", string("ipfs://sent-official"));
        bytes32 salt = vm.envOr("SENT_SALT", bytes32(uint256(0x5E47)));

        vm.startBroadcast(pk);

        (address sentToken, address sentVault, bytes32 poolId) = SentFactory(payable(factoryAddr)).launch{value: devBuyHype}(
            SentFactory.LaunchParams({
                name: "SENT",
                symbol: "SENT",
                metadataUri: metadataUri,
                quote: address(0),
                salt: salt,
                creatorFeePips: creatorFeePips,
                earlyBuyFeeStartPips: 0,
                earlyBuyFeeWindow: 0,
                creatorRecipients: new address[](0),
                creatorSharesBps: new uint16[](0),
                buybackBurnBps: 10_000,
                holderBps: 0,
                rewardToken: address(0),
                devBuyQuoteAmount: devBuyHype,
                devBuyMinTokensOut: devBuyHype > 0 ? 1 : 0
            })
        );

        PoolKey memory key = SentHook(payable(hookAddr)).getPoolKey(PoolId.wrap(poolId));
        ProtocolFeeVault(payable(pfvAddr)).setSentTokenAndPool(sentToken, key, false);

        vm.stopBroadcast();

        console2.log("Official $SENT Token:", sentToken);
        console2.log("Official $SENT Vault:", sentVault);
        console2.logBytes32(poolId);
    }
}
