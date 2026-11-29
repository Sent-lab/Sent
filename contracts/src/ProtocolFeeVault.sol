// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {
    Currency,
    PoolKey,
    SwapParams,
    BalanceDelta,
    BalanceDeltaLibrary,
    IPoolManager,
    IUnlockCallback
} from "./interfaces/IUniswapV4.sol";
import {ISentFactoryConfig, ISentHookSettlement, RouteConfig} from "./interfaces/ISentVault.sol";
import {TickMath} from "./libraries/TickMath.sol";

/// @notice Protocol fee router & $SENT official Buyback & Burn engine.
///         Splits all protocol fees by configurable BPS (default: 50% Buyback & Burn $SENT,
///         30% Marketing, 20% Treasury). Buffers the buyback share safely prior to $SENT launch.
contract ProtocolFeeVault is Ownable2Step, ReentrancyGuard, IUnlockCallback {
    using SafeERC20 for IERC20;

    uint256 public constant BPS_DENOMINATOR = 10_000;
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    error ZeroAddress();
    error InvalidSplit();
    error CoreNotSet();
    error SentPoolNotSet();
    error UnauthorizedBuyback();
    error InsufficientBalance();
    error ChunkCapExceeded();
    error PartialFillNotSupported();
    error RouteNotEnabled();
    error SlippageExceeded(uint256 received, uint256 minOut);
    error OnlyPoolManager();
    error NativeTransferFailed();

    event CoreAddressesUpdated(address hook, address factory, address keeper);
    event SplitBpsUpdated(uint16 buybackBps, uint16 marketingBps, uint16 treasuryBps);
    event PermissionlessSwapperUpdated(address swapper);
    event SentPoolConfigured(address indexed sentToken, address indexed sentQuote, bool sentIs0);
    event ProtocolFeesAllocated(
        address indexed quote, uint256 totalCollected, uint256 buybackAdded, uint256 marketingAdded, uint256 treasuryAdded
    );
    event ProtocolSentBurned(address indexed quote, uint256 quoteSpent, uint256 sentBurned);
    event MarketingWithdrawn(address indexed quote, address indexed to, uint256 amount);
    event TreasuryWithdrawn(address indexed quote, address indexed to, uint256 amount);

    address public immutable poolManager;
    address public hook;
    address public factory;
    address public keeper;
    address public permissionlessSwapper;

    uint16 public buybackBps = 5000;
    uint16 public marketingBps = 3000;
    uint16 public treasuryBps = 2000;

    address public sentToken;
    address public sentQuote;
    PoolKey public sentPoolKey;
    bool public sentIs0;

    mapping(address => uint256) public buybackBuffer;
    mapping(address => uint256) public marketingBalance;
    mapping(address => uint256) public treasuryBalance;

    uint256 public totalSentBurned;

    constructor(address poolManager_, address initialOwner) Ownable(initialOwner) {
        if (poolManager_ == address(0) || initialOwner == address(0)) revert ZeroAddress();
        poolManager = poolManager_;
    }

    receive() external payable {}

    function setCoreAddresses(address hook_, address factory_, address keeper_) external onlyOwner {
        if (hook_ == address(0) || factory_ == address(0)) revert ZeroAddress();
        hook = hook_;
        factory = factory_;
        keeper = keeper_;
        emit CoreAddressesUpdated(hook_, factory_, keeper_);
    }

    function setSplitBps(uint16 buybackBps_, uint16 marketingBps_, uint16 treasuryBps_) external onlyOwner {
        if (uint256(buybackBps_) + uint256(marketingBps_) + uint256(treasuryBps_) != BPS_DENOMINATOR) {
            revert InvalidSplit();
        }
        buybackBps = buybackBps_;
        marketingBps = marketingBps_;
        treasuryBps = treasuryBps_;
        emit SplitBpsUpdated(buybackBps_, marketingBps_, treasuryBps_);
    }

    function setPermissionlessSwapper(address swapper_) external onlyOwner {
        permissionlessSwapper = swapper_;
        emit PermissionlessSwapperUpdated(swapper_);
    }

    function setSentTokenAndPool(address sentToken_, PoolKey calldata sentPoolKey_, bool sentIs0_) external onlyOwner {
        if (sentToken_ == address(0)) revert ZeroAddress();
        address c0 = Currency.unwrap(sentPoolKey_.currency0);
        address c1 = Currency.unwrap(sentPoolKey_.currency1);
        address q = sentIs0_ ? c1 : c0;
        address t = sentIs0_ ? c0 : c1;
        if (t != sentToken_) revert ZeroAddress();

        sentToken = sentToken_;
        sentQuote = q;
        sentPoolKey = sentPoolKey_;
        sentIs0 = sentIs0_;
        emit SentPoolConfigured(sentToken_, q, sentIs0_);
    }

    /// @notice Permissionlessly pulls accrued protocol fees from SentHook and allocates 50/30/20.
    function collectAndAllocate(address quote) external nonReentrant returns (uint256 collected) {
        if (hook == address(0)) revert CoreNotSet();
        collected = ISentHookSettlement(hook).collectProtocol(quote);
        if (collected == 0) return 0;

        uint256 mkt = (collected * marketingBps) / BPS_DENOMINATOR;
        uint256 trs = (collected * treasuryBps) / BPS_DENOMINATOR;
        uint256 bb = collected - mkt - trs; // dust favors $SENT buyback & burn

        buybackBuffer[quote] += bb;
        marketingBalance[quote] += mkt;
        treasuryBalance[quote] += trs;

        emit ProtocolFeesAllocated(quote, collected, bb, mkt, trs);
    }

    /// @notice Executes MEV-protected buyback & permanent burn of official $SENT.
    function executeSentBuyback(address quote, uint256 amountIn, uint256 minSentOut)
        external
        nonReentrant
        returns (uint256 sentBurned)
    {
        if (
            msg.sender != keeper && msg.sender != owner()
                && (permissionlessSwapper == address(0) || msg.sender != permissionlessSwapper)
        ) {
            revert UnauthorizedBuyback();
        }
        if (factory == address(0)) revert CoreNotSet();
        if (sentToken == address(0)) revert SentPoolNotSet();
        if (amountIn == 0 || amountIn > buybackBuffer[quote]) revert InsufficientBalance();

        uint256 chunkCap = ISentFactoryConfig(factory).maxSwapChunk(quote);
        if (chunkCap > 0 && amountIn > chunkCap) revert ChunkCapExceeded();

        buybackBuffer[quote] -= amountIn;

        uint256 actualQuoteSpent = amountIn;
        uint256 sentQuoteAmt = amountIn;
        if (quote != sentQuote) {
            RouteConfig memory route = ISentFactoryConfig(factory).getRewardRoute(quote, sentQuote);
            if (!route.enabled) revert RouteNotEnabled();
            if (!route.hasHop2) {
                bool zfo = Currency.unwrap(route.hop1.currency0) == quote;
                (actualQuoteSpent, sentQuoteAmt) =
                    _swapSingleHop(route.hop1, zfo, quote, sentQuote, amountIn, 1, address(this));
            } else {
                bool zfo1 = Currency.unwrap(route.hop1.currency0) == quote;
                address mid = zfo1 ? Currency.unwrap(route.hop1.currency1) : Currency.unwrap(route.hop1.currency0);
                uint256 midOut;
                (actualQuoteSpent, midOut) = _swapSingleHop(route.hop1, zfo1, quote, mid, amountIn, 1, address(this));
                bool zfo2 = Currency.unwrap(route.hop2.currency0) == mid;
                uint256 midSpent;
                (midSpent, sentQuoteAmt) = _swapSingleHop(route.hop2, zfo2, mid, sentQuote, midOut, 1, address(this));
                if (midSpent != midOut) revert PartialFillNotSupported();
            }
            if (amountIn > actualQuoteSpent) buybackBuffer[quote] += (amountIn - actualQuoteSpent);
        }

        uint256 sentQuoteSpent;
        (sentQuoteSpent, sentBurned) =
            _swapSingleHop(sentPoolKey, !sentIs0, sentQuote, sentToken, sentQuoteAmt, minSentOut, DEAD);
        if (quote == sentQuote) {
            if (amountIn > sentQuoteSpent) buybackBuffer[quote] += (amountIn - sentQuoteSpent);
            actualQuoteSpent = sentQuoteSpent;
        } else if (sentQuoteSpent != sentQuoteAmt) {
            revert PartialFillNotSupported();
        }

        totalSentBurned += sentBurned;
        emit ProtocolSentBurned(quote, actualQuoteSpent, sentBurned);
    }

    function withdrawMarketing(address quote, address to, uint256 amount) external onlyOwner nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0 || amount > marketingBalance[quote]) revert InsufficientBalance();
        marketingBalance[quote] -= amount;
        _payout(quote, to, amount);
        emit MarketingWithdrawn(quote, to, amount);
    }

    function withdrawTreasury(address quote, address to, uint256 amount) external onlyOwner nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0 || amount > treasuryBalance[quote]) revert InsufficientBalance();
        treasuryBalance[quote] -= amount;
        _payout(quote, to, amount);
        emit TreasuryWithdrawn(quote, to, amount);
    }

    struct SwapData {
        PoolKey key;
        bool zeroForOne;
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        address recipient;
    }

    function _swapSingleHop(
        PoolKey memory key,
        bool zeroForOne,
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 minOut,
        address recipient
    ) internal returns (uint256 actualIn, uint256 amountOut) {
        bytes memory res = IPoolManager(poolManager).unlock(
            abi.encode(
                SwapData({
                    key: key,
                    zeroForOne: zeroForOne,
                    tokenIn: tokenIn,
                    tokenOut: tokenOut,
                    amountIn: amountIn,
                    recipient: recipient
                })
            )
        );
        (actualIn, amountOut) = abi.decode(res, (uint256, uint256));
        if (amountOut < minOut) revert SlippageExceeded(amountOut, minOut);
    }

    function unlockCallback(bytes calldata raw) external override returns (bytes memory) {
        if (msg.sender != poolManager) revert OnlyPoolManager();
        SwapData memory d = abi.decode(raw, (SwapData));

        BalanceDelta delta = IPoolManager(poolManager).swap(
            d.key,
            SwapParams({
                zeroForOne: d.zeroForOne,
                amountSpecified: -int256(d.amountIn),
                sqrtPriceLimitX96: d.zeroForOne ? TickMath.MIN_SQRT_PRICE_LIMIT : TickMath.MAX_SQRT_PRICE_LIMIT
            }),
            ""
        );

        int128 amtInSigned = d.zeroForOne ? BalanceDeltaLibrary.amount0(delta) : BalanceDeltaLibrary.amount1(delta);
        int128 amtOutSigned = d.zeroForOne ? BalanceDeltaLibrary.amount1(delta) : BalanceDeltaLibrary.amount0(delta);

        uint256 actualIn = amtInSigned < 0 ? uint256(uint128(-amtInSigned)) : 0;
        uint256 actualOut = amtOutSigned > 0 ? uint256(uint128(amtOutSigned)) : 0;

        if (actualIn > 0) {
            if (d.tokenIn == address(0)) {
                IPoolManager(poolManager).settle{value: actualIn}();
            } else {
                IPoolManager(poolManager).sync(Currency.wrap(d.tokenIn));
                IERC20(d.tokenIn).safeTransfer(poolManager, actualIn);
                IPoolManager(poolManager).settle();
            }
        }
        if (actualOut > 0) {
            IPoolManager(poolManager).take(Currency.wrap(d.tokenOut), d.recipient, actualOut);
        }

        return abi.encode(actualIn, actualOut);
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
