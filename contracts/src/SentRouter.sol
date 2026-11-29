// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {
    Currency,
    PoolId,
    PoolIdLibrary,
    PoolKey,
    SwapParams,
    BalanceDelta,
    BalanceDeltaLibrary,
    IPoolManager,
    IUnlockCallback,
    IV4Quoter
} from "./interfaces/IUniswapV4.sol";
import {TickMath} from "./libraries/TickMath.sol";
import {SentHook} from "./SentHook.sol";

/// @notice Single-transaction exact-in Uniswap V4 swap router & canonical quote helper for SENT v2.
contract SentRouter is ReentrancyGuard, IUnlockCallback {
    using SafeERC20 for IERC20;

    error ZeroAddress();
    error Expired();
    error ZeroAmount();
    error InvalidMsgValue();
    error SlippageExceeded(uint256 amountOut, uint256 minAmountOut);
    error OnlyPoolManager();
    error NativeRefundFailed();

    address public immutable poolManager;
    address public immutable quoter;
    address public immutable hook;

    constructor(address poolManager_, address quoter_, address hook_) {
        if (poolManager_ == address(0) || quoter_ == address(0) || hook_ == address(0)) revert ZeroAddress();
        poolManager = poolManager_;
        quoter = quoter_;
        hook = hook_;
    }

    receive() external payable {}

    struct SwapRequest {
        PoolKey key;
        bool zeroForOne;
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        address recipient;
    }

    function swapExactIn(
        PoolKey calldata key,
        bool zeroForOne,
        uint256 amountIn,
        uint256 minAmountOut,
        uint256 deadline
    ) external payable nonReentrant returns (uint256 amountOut) {
        if (block.timestamp > deadline) revert Expired();
        if (amountIn == 0) revert ZeroAmount();

        address tokenIn = zeroForOne ? Currency.unwrap(key.currency0) : Currency.unwrap(key.currency1);
        address tokenOut = zeroForOne ? Currency.unwrap(key.currency1) : Currency.unwrap(key.currency0);

        if (tokenIn == address(0)) {
            if (msg.value != amountIn) revert InvalidMsgValue();
        } else {
            if (msg.value != 0) revert InvalidMsgValue();
            IERC20(tokenIn).safeTransferFrom(msg.sender, address(this), amountIn);
        }

        bytes memory res = IPoolManager(poolManager).unlock(
            abi.encode(
                SwapRequest({
                    key: key,
                    zeroForOne: zeroForOne,
                    tokenIn: tokenIn,
                    tokenOut: tokenOut,
                    amountIn: amountIn,
                    recipient: msg.sender
                })
            )
        );
        uint256 actualIn;
        (actualIn, amountOut) = abi.decode(res, (uint256, uint256));
        if (amountOut < minAmountOut) revert SlippageExceeded(amountOut, minAmountOut);

        // Refund any unused input if swap hit a price boundary
        if (amountIn > actualIn) {
            uint256 refund = amountIn - actualIn;
            if (tokenIn == address(0)) {
                (bool ok,) = msg.sender.call{value: refund}("");
                if (!ok) revert NativeRefundFailed();
            } else {
                IERC20(tokenIn).safeTransfer(msg.sender, refund);
            }
        }
    }

    /// @notice Quotes exact-in output and fee breakdown for Review === Calldata parity.
    function quoteExactIn(PoolKey calldata key, bool zeroForOne, uint128 amountIn)
        external
        returns (uint256 amountOut, uint256 protocolFee, uint256 vaultFee)
    {
        (amountOut,) = IV4Quoter(quoter).quoteExactInputSingle(
            IV4Quoter.QuoteExactSingleParams({
                poolKey: key,
                zeroForOne: zeroForOne,
                exactAmount: amountIn,
                hookData: ""
            })
        );

        if (key.hooks == hook) {
            PoolId id = PoolIdLibrary.toId(key);
            (, bool tokenIs0,,,,,,,,,,,,,,) = SentHook(payable(hook)).pools(id);
            bool isBuy = zeroForOne != tokenIs0;
            (uint24 protoPips, uint24 creatorPips, uint24 sniperPips) = SentHook(payable(hook)).previewFeePips(id, isBuy);
            if (isBuy) {
                protocolFee = Math.mulDiv(amountIn, protoPips, 1_000_000);
                vaultFee = Math.mulDiv(amountIn, uint256(creatorPips) + uint256(sniperPips), 1_000_000);
            } else {
                uint256 totalPips = uint256(protoPips) + uint256(creatorPips);
                uint256 grossOut = totalPips < 1_000_000
                    ? Math.mulDiv(amountOut, 1_000_000, 1_000_000 - totalPips)
                    : amountOut;
                protocolFee = Math.mulDiv(grossOut, protoPips, 1_000_000);
                vaultFee = Math.mulDiv(grossOut, creatorPips, 1_000_000);
            }
        }
    }

    function unlockCallback(bytes calldata raw) external override returns (bytes memory) {
        if (msg.sender != poolManager) revert OnlyPoolManager();
        SwapRequest memory r = abi.decode(raw, (SwapRequest));

        BalanceDelta delta = IPoolManager(poolManager).swap(
            r.key,
            SwapParams({
                zeroForOne: r.zeroForOne,
                amountSpecified: -int256(r.amountIn),
                sqrtPriceLimitX96: r.zeroForOne ? TickMath.MIN_SQRT_PRICE_LIMIT : TickMath.MAX_SQRT_PRICE_LIMIT
            }),
            ""
        );

        int128 inSigned = r.zeroForOne ? BalanceDeltaLibrary.amount0(delta) : BalanceDeltaLibrary.amount1(delta);
        int128 outSigned = r.zeroForOne ? BalanceDeltaLibrary.amount1(delta) : BalanceDeltaLibrary.amount0(delta);

        uint256 actualIn = inSigned < 0 ? uint256(uint128(-inSigned)) : 0;
        uint256 actualOut = outSigned > 0 ? uint256(uint128(outSigned)) : 0;

        if (actualIn > 0) {
            if (r.tokenIn == address(0)) {
                IPoolManager(poolManager).settle{value: actualIn}();
            } else {
                IPoolManager(poolManager).sync(Currency.wrap(r.tokenIn));
                IERC20(r.tokenIn).safeTransfer(poolManager, actualIn);
                IPoolManager(poolManager).settle();
            }
        }
        if (actualOut > 0) {
            IPoolManager(poolManager).take(Currency.wrap(r.tokenOut), r.recipient, actualOut);
        }

        return abi.encode(actualIn, actualOut);
    }
}
