// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {
    Currency,
    PoolId,
    PoolIdLibrary,
    PoolKey,
    ModifyLiquidityParams,
    SwapParams,
    BalanceDelta,
    BalanceDeltaLibrary,
    BeforeSwapDelta,
    BeforeSwapDeltaLibrary,
    toBeforeSwapDelta,
    IPoolManager,
    IHooks
} from "./interfaces/IUniswapV4.sol";
import {ISentHookSettlement} from "./interfaces/ISentVault.sol";

/// @notice Core Uniswap V4 hook for SENT v2 on Elysium (99901).
///         Enforces PoolKey.fee == 0, permanent LP lock (no third-party add, no remove ever),
///         quote-denominated buy/sell fees (0.40% protocol + 0%-10% creator + optional decaying anti-sniper),
///         Dev Buy & Buyback exemptions, and on-chain Graduation milestone tracking.
contract SentHook is IHooks, ISentHookSettlement, Ownable2Step {
    using SafeERC20 for IERC20;

    uint24 public constant FEE_DENOMINATOR = 1_000_000;
    uint24 public constant DEFAULT_PROTOCOL_FEE_PIPS = 4_000; // 0.40%
    uint24 public constant MAX_PROTOCOL_FEE_PIPS = 10_000; // 1.00% hard ceiling
    uint24 public constant MAX_CREATOR_FEE_PIPS = 100_000; // 10.00%
    uint24 public constant MAX_EARLY_BUY_FEE_PIPS = 950_000; // 95.00%
    uint32 public constant MAX_EARLY_BUY_WINDOW = 1800; // 30 minutes
    bytes32 private constant POOLS_SLOT = bytes32(uint256(6));

    struct PoolState {
        bool initialized;
        bool tokenIs0;
        bool graduated;
        bool feeLocked;
        address token;
        address quote;
        address creator;
        address pendingCreator;
        address vault;
        uint24 protocolFeePips;
        uint24 creatorFeePips;
        uint24 earlyBuyFeeStartPips;
        uint40 launchedAt;
        uint40 earlyBuyFeeUntil;
        int24 startTick;
        int24 graduationTick;
    }

    error OnlyPoolManager();
    error OnlyFactory();
    error OnlyCreator();
    error OnlyPendingCreator();
    error OnlyVault();
    error OnlyProtocolFeeVault();
    error ZeroAddress();
    error PoolMustHaveZeroLpFee();
    error UnknownPool();
    error LiquidityLockedPermanently();
    error ExactOutNotSupported();
    error PartialFillNotSupported();
    error FeeOutOfBounds();
    error FeeCannotIncrease();
    error FeeAlreadyLocked();
    error NativeTransferFailed();

    event FactorySet(address indexed factory);
    event ProtocolFeePipsUpdated(uint24 newProtocolFeePips);
    event HookSwap(
        bytes32 indexed poolId,
        address indexed sender,
        bool isBuy,
        uint256 quoteAmount,
        uint256 tokenAmount,
        uint256 protocolFee,
        uint256 vaultFee,
        int24 tickAfter
    );
    event Graduated(bytes32 indexed poolId, int24 tick, uint256 timestamp);
    event CreatorFeeLowered(bytes32 indexed poolId, uint24 newFeePips);
    event CreatorFeeLocked(bytes32 indexed poolId);
    event PoolCreatorTransferStarted(bytes32 indexed poolId, address indexed newCreator);
    event PoolCreatorTransferred(bytes32 indexed poolId, address indexed oldCreator, address indexed newCreator);

    address public immutable poolManager;
    address public immutable protocolFeeVault;
    address public factory;
    uint24 public defaultProtocolFeePips = DEFAULT_PROTOCOL_FEE_PIPS;

    mapping(PoolId => PoolState) public pools;
    mapping(PoolId => PoolKey) internal _poolKeys;
    mapping(PoolId => uint256) public pendingVaultFees;
    mapping(address => uint256) public pendingProtocolFees;

    constructor(address poolManager_, address protocolFeeVault_, address initialOwner) Ownable(initialOwner) {
        if (poolManager_ == address(0) || protocolFeeVault_ == address(0) || initialOwner == address(0)) {
            revert ZeroAddress();
        }
        poolManager = poolManager_;
        protocolFeeVault = protocolFeeVault_;
    }

    receive() external payable {}

    modifier onlyPoolManager() {
        if (msg.sender != poolManager) revert OnlyPoolManager();
        _;
    }

    function setFactory(address factory_) external onlyOwner {
        if (factory_ == address(0)) revert ZeroAddress();
        factory = factory_;
        emit FactorySet(factory_);
    }

    function setDefaultProtocolFeePips(uint24 newPips) external onlyOwner {
        if (newPips > MAX_PROTOCOL_FEE_PIPS) revert FeeOutOfBounds();
        defaultProtocolFeePips = newPips;
        emit ProtocolFeePipsUpdated(newPips);
    }

    function registerPool(PoolId id, PoolKey calldata key, PoolState calldata state) external {
        if (msg.sender != factory) revert OnlyFactory();
        pools[id] = state;
        _poolKeys[id] = key;
    }

    function getPoolKey(PoolId id) external view returns (PoolKey memory) {
        return _poolKeys[id];
    }

    function isGraduated(PoolId id) external view returns (bool) {
        return pools[id].graduated;
    }

    function poolCreator(bytes32 poolIdRaw) external view override returns (address) {
        return pools[PoolId.wrap(poolIdRaw)].creator;
    }

    function previewFeePips(PoolId id, bool isBuy)
        public
        view
        returns (uint24 protocolPips, uint24 creatorPips, uint24 sniperPips)
    {
        PoolState storage s = pools[id];
        if (!s.initialized) revert UnknownPool();
        protocolPips = s.protocolFeePips;
        creatorPips = s.creatorFeePips;

        if (isBuy && s.earlyBuyFeeUntil > block.timestamp && s.earlyBuyFeeStartPips > protocolPips + creatorPips) {
            uint256 baseTotal = uint256(protocolPips) + uint256(creatorPips);
            uint256 maxExtra = uint256(s.earlyBuyFeeStartPips) - baseTotal;
            uint256 window = uint256(s.earlyBuyFeeUntil) - uint256(s.launchedAt);
            uint256 remaining = uint256(s.earlyBuyFeeUntil) - block.timestamp;
            sniperPips = uint24(Math.mulDiv(maxExtra, remaining, window));
        }
    }

    // -------------------------------------------------------------------------
    // Uniswap V4 Hook Callbacks
    // -------------------------------------------------------------------------

    function beforeInitialize(address sender, PoolKey calldata key, uint160)
        external
        view
        override
        onlyPoolManager
        returns (bytes4)
    {
        if (sender != factory) revert OnlyFactory();
        if (key.fee != 0) revert PoolMustHaveZeroLpFee();
        return IHooks.beforeInitialize.selector;
    }

    function beforeAddLiquidity(address sender, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        view
        override
        onlyPoolManager
        returns (bytes4)
    {
        if (sender != factory) revert OnlyFactory();
        return IHooks.beforeAddLiquidity.selector;
    }

    function beforeRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        view
        override
        onlyPoolManager
        returns (bytes4)
    {
        revert LiquidityLockedPermanently();
    }

    function beforeSwap(address sender, PoolKey calldata key, SwapParams calldata params, bytes calldata)
        external
        override
        onlyPoolManager
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        if (params.amountSpecified >= 0) revert ExactOutNotSupported();

        PoolId id = PoolIdLibrary.toId(key);
        PoolState storage s = pools[id];
        if (!s.initialized) revert UnknownPool();

        // Vault and ProtocolFeeVault buyback-burn swaps are 100% fee-exempt
        if (sender == s.vault || sender == protocolFeeVault) {
            return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
        }

        bool isBuy = params.zeroForOne != s.tokenIs0;
        if (!isBuy) {
            // Sell fees are collected cleanly in quote currency inside afterSwap
            return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
        }

        uint256 amountIn = uint256(-params.amountSpecified);
        (uint24 protoPips, uint24 creatorPips, uint24 sniperPips) = previewFeePips(id, true);

        // Atomic Dev Buy inside SentFactory.launch() pays ONLY protocol fee (exempt from anti-sniper & creator tax)
        if (sender == factory) {
            creatorPips = 0;
            sniperPips = 0;
        }

        uint256 protoFee = Math.mulDiv(amountIn, protoPips, FEE_DENOMINATOR);
        uint256 vaultFee = Math.mulDiv(amountIn, uint256(creatorPips) + uint256(sniperPips), FEE_DENOMINATOR);
        uint256 totalFee = protoFee + vaultFee;

        if (totalFee > 0) {
            IPoolManager(poolManager).take(Currency.wrap(s.quote), address(this), totalFee);
            if (protoFee > 0) pendingProtocolFees[s.quote] += protoFee;
            if (vaultFee > 0) pendingVaultFees[id] += vaultFee;
        }

        return (IHooks.beforeSwap.selector, toBeforeSwapDelta(SafeCast.toInt128(int256(totalFee)), 0), 0);
    }

    function afterSwap(
        address sender,
        PoolKey calldata key,
        SwapParams calldata params,
        BalanceDelta delta,
        bytes calldata
    ) external override onlyPoolManager returns (bytes4, int128) {
        PoolId id = PoolIdLibrary.toId(key);
        PoolState storage s = pools[id];
        if (!s.initialized) revert UnknownPool();

        bool isBuy = params.zeroForOne != s.tokenIs0;
        int128 amt0 = BalanceDeltaLibrary.amount0(delta);
        int128 amt1 = BalanceDeltaLibrary.amount1(delta);

        int24 tickAfter = _readCurrentTick(id);

        // Graduation milestone check (never alters LP lock or fees)
        if (!s.graduated) {
            bool crossed = s.tokenIs0 ? (tickAfter >= s.graduationTick) : (tickAfter <= s.graduationTick);
            if (crossed) {
                s.graduated = true;
                emit Graduated(PoolId.unwrap(id), tickAfter, block.timestamp);
            }
        }

        uint256 protoFee = 0;
        uint256 vaultFee = 0;
        int128 hookDeltaUnspecified = 0;

        if (!isBuy && sender != s.vault && sender != protocolFeeVault) {
            int128 quoteSigned = s.tokenIs0 ? amt1 : amt0;
            if (quoteSigned > 0) {
                uint256 quoteOut = uint256(uint128(quoteSigned));
                (uint24 protoPips, uint24 creatorPips,) = previewFeePips(id, false);
                protoFee = Math.mulDiv(quoteOut, protoPips, FEE_DENOMINATOR);
                vaultFee = Math.mulDiv(quoteOut, creatorPips, FEE_DENOMINATOR);
                uint256 totalFee = protoFee + vaultFee;

                if (totalFee > 0) {
                    IPoolManager(poolManager).take(Currency.wrap(s.quote), address(this), totalFee);
                    if (protoFee > 0) pendingProtocolFees[s.quote] += protoFee;
                    if (vaultFee > 0) pendingVaultFees[id] += vaultFee;
                    hookDeltaUnspecified = SafeCast.toInt128(int256(totalFee));
                }
            }
        }

        uint256 quoteVol;
        uint256 tokenVol;
        if (isBuy) {
            uint256 requestedIn = uint256(-params.amountSpecified);
            int128 qSigned = s.tokenIs0 ? amt1 : amt0;
            uint256 poolQuoteIn = qSigned < 0 ? uint256(uint128(-qSigned)) : 0;
            int128 tokSigned = s.tokenIs0 ? amt0 : amt1;
            tokenVol = tokSigned > 0 ? uint256(uint128(tokSigned)) : 0;
            if (sender != s.vault && sender != protocolFeeVault) {
                (uint24 pPips, uint24 cPips, uint24 sPips) = previewFeePips(id, true);
                if (sender == factory) {
                    cPips = 0;
                    sPips = 0;
                }
                protoFee = Math.mulDiv(requestedIn, pPips, FEE_DENOMINATOR);
                vaultFee = Math.mulDiv(requestedIn, uint256(cPips) + uint256(sPips), FEE_DENOMINATOR);
                if (poolQuoteIn + protoFee + vaultFee < requestedIn) revert PartialFillNotSupported();
                quoteVol = requestedIn;
            } else {
                quoteVol = poolQuoteIn;
            }
        } else {
            int128 tokSigned = s.tokenIs0 ? amt0 : amt1;
            tokenVol = tokSigned < 0 ? uint256(uint128(-tokSigned)) : 0;
            int128 qSigned = s.tokenIs0 ? amt1 : amt0;
            quoteVol = qSigned > 0 ? uint256(uint128(qSigned)) : 0;
        }

        emit HookSwap(PoolId.unwrap(id), sender, isBuy, quoteVol, tokenVol, protoFee, vaultFee, tickAfter);
        return (IHooks.afterSwap.selector, hookDeltaUnspecified);
    }

    // -------------------------------------------------------------------------
    // Fee Settlement Pulls (Vault & ProtocolFeeVault)
    // -------------------------------------------------------------------------

    function claimVaultFees(bytes32 poolIdRaw) external override returns (uint256 amt) {
        PoolId id = PoolId.wrap(poolIdRaw);
        PoolState storage s = pools[id];
        if (msg.sender != s.vault) revert OnlyVault();

        amt = pendingVaultFees[id];
        if (amt == 0) return 0;
        pendingVaultFees[id] = 0;
        _payout(s.quote, msg.sender, amt);
    }

    function collectProtocol(address quote) external override returns (uint256 amt) {
        if (msg.sender != protocolFeeVault) revert OnlyProtocolFeeVault();
        amt = pendingProtocolFees[quote];
        if (amt == 0) return 0;
        pendingProtocolFees[quote] = 0;
        _payout(quote, msg.sender, amt);
    }

    // -------------------------------------------------------------------------
    // Creator Fee Controls (Can Only Lower or Lock — Never Increase)
    // -------------------------------------------------------------------------

    function lowerCreatorFee(PoolId id, uint24 newFeePips) external {
        PoolState storage s = pools[id];
        if (msg.sender != s.creator) revert OnlyCreator();
        if (s.feeLocked) revert FeeAlreadyLocked();
        if (newFeePips >= s.creatorFeePips) revert FeeCannotIncrease();
        s.creatorFeePips = newFeePips;
        emit CreatorFeeLowered(PoolId.unwrap(id), newFeePips);
    }

    function lockCreatorFee(PoolId id) external {
        PoolState storage s = pools[id];
        if (msg.sender != s.creator) revert OnlyCreator();
        if (s.feeLocked) revert FeeAlreadyLocked();
        s.feeLocked = true;
        emit CreatorFeeLocked(PoolId.unwrap(id));
    }

    function transferPoolCreator(PoolId id, address newCreator) external {
        PoolState storage s = pools[id];
        if (msg.sender != s.creator) revert OnlyCreator();
        if (newCreator == address(0)) revert ZeroAddress();
        s.pendingCreator = newCreator;
        emit PoolCreatorTransferStarted(PoolId.unwrap(id), newCreator);
    }

    function acceptPoolCreator(PoolId id) external {
        PoolState storage s = pools[id];
        if (msg.sender != s.pendingCreator) revert OnlyPendingCreator();
        address old = s.creator;
        s.creator = msg.sender;
        s.pendingCreator = address(0);
        emit PoolCreatorTransferred(PoolId.unwrap(id), old, msg.sender);
    }

    function _readCurrentTick(PoolId id) internal view returns (int24 tick) {
        bytes32 stateSlot = keccak256(abi.encodePacked(PoolId.unwrap(id), POOLS_SLOT));
        bytes32 data = IPoolManager(poolManager).extsload(stateSlot);
        assembly ("memory-safe") {
            tick := signextend(2, shr(160, data))
        }
    }

    function _payout(address asset, address to, uint256 amount) internal {
        if (asset == address(0)) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert NativeTransferFailed();
        } else {
            IERC20(asset).safeTransfer(to, amount);
        }
    }
}
