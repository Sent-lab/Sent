// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {PoolKey} from "./IUniswapV4.sol";

/// @notice Minimal interface reserved for SENT vaults and future v2.2 third-party vault factories.
interface ISentVault {
    function onTokenTransfer(address from, address to, uint256 value) external;
    function poolId() external view returns (bytes32);
    function flush(uint256 minBuybackOut, uint256 minRewardOut) external;
}

/// @notice Shared route descriptor used by SentVault and ProtocolFeeVault for V4 swaps.
struct RouteConfig {
    bool enabled;
    PoolKey hop1;
    bool hasHop2;
    PoolKey hop2;
}

/// @notice Minimal factory view surface consumed by SentVault and ProtocolFeeVault.
interface ISentFactoryConfig {
    function owner() external view returns (address);
    function keeper() external view returns (address);
    function permissionlessSwapper() external view returns (address);
    function maxSwapChunk(address quote) external view returns (uint256);
    function getRewardRoute(address quote, address rewardToken) external view returns (RouteConfig memory);
}

/// @notice Minimal hook settlement surface consumed by SentVault and ProtocolFeeVault.
interface ISentHookSettlement {
    function claimVaultFees(bytes32 poolId) external returns (uint256);
    function collectProtocol(address quote) external returns (uint256);
    function poolCreator(bytes32 poolId) external view returns (address);
}
