// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Hooks} from "../interfaces/IUniswapV4.sol";

/// @notice Mines CREATE2 salts so deployed Uniswap V4 hook addresses match exact permission flag bits.
library HookMiner {
    uint256 internal constant MAX_LOOP = 200_000;

    error SaltNotFound();

    function find(address deployer, uint160 flags, bytes memory creationCode, bytes memory constructorArgs)
        internal
        pure
        returns (address hookAddress, bytes32 salt)
    {
        flags = flags & Hooks.ALL_HOOK_MASK;
        bytes32 initCodeHash = keccak256(abi.encodePacked(creationCode, constructorArgs));

        for (uint256 i = 0; i < MAX_LOOP; i++) {
            salt = bytes32(i);
            hookAddress = computeAddress(deployer, salt, initCodeHash);
            if ((uint160(hookAddress) & Hooks.ALL_HOOK_MASK) == flags) {
                return (hookAddress, salt);
            }
        }
        revert SaltNotFound();
    }

    function computeAddress(address deployer, bytes32 salt, bytes32 initCodeHash) internal pure returns (address) {
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), deployer, salt, initCodeHash)))));
    }
}
