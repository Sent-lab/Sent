// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {
    Currency,
    PoolKey,
    SwapParams,
    BalanceDelta,
    BalanceDeltaLibrary,
    IPoolManager,
    IUnlockCallback
} from "./interfaces/IUniswapV4.sol";
import {ISentVault, ISentFactoryConfig, ISentHookSettlement, RouteConfig} from "./interfaces/ISentVault.sol";
import {TickMath} from "./libraries/TickMath.sol";

/// @notice Unified EIP-1167 clone vault per SENT launch.
///         Splits creator-side fees across pull-based Creator/Split wallets (unlocked from block 1),
///         Buyback & Burn (to 0xdead), and 100% on-chain 1-hour linear streaming Holder Dividends
///         in quote currency or verified Elysium stock tokens (wNVDAx, wSPYx, EQTSLA, etc.).
contract SentVault is ISentVault, IUnlockCallback {
    using SafeERC20 for IERC20;

    uint256 public constant BPS_DENOMINATOR = 10_000;
    uint256 public constant MAX_RECIPIENTS = 5;
    uint256 public constant STREAM_DURATION = 3600;
    uint256 public constant MAGNITUDE = 1e30;
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    struct VaultInitParams {
        address poolManager;
        address hook;
        address factory;
        address router;
        address token;
        address quote;
        address rewardToken;
        address creator;
        bytes32 poolId;
        PoolKey tokenPoolKey;
        bool tokenIs0;
        address[] creatorRecipients;
        uint16[] creatorSharesBps;
        uint16 buybackBurnBps;
        uint16 holderBps;
    }

    error AlreadyInitialized();
    error InvalidSplitConfig();
    error UnauthorizedFlush();
    error OnlyToken();
    error OnlyPoolManager();
    error RouteNotEnabled();
    error SlippageExceeded(uint256 received, uint256 minOut);
    error PartialFillNotSupported();
    error NothingToClaim();
    error NativeTransferFailed();
    error ReentrantCall();

    event VaultFlushed(
        bytes32 indexed poolId,
        uint256 quotePulled,
        uint256 creatorAllocated,
        uint256 buybackQuote,
        uint256 holderQuote
    );
    event CreatorFeesClaimed(bytes32 indexed poolId, address indexed recipient, uint256 amount);
    event BuybackBurned(bytes32 indexed poolId, uint256 quoteSpent, uint256 tokensBurned);
    event DividendsStreamed(bytes32 indexed poolId, address indexed rewardToken, uint256 amount, uint256 periodFinish);
    event DividendsClaimed(bytes32 indexed poolId, address indexed account, address indexed rewardToken, uint256 amount);

    bool private _initialized;
    uint256 private _locked;

    address public poolManager;
    address public hook;
    address public factory;
    address public router;
    address public token;
    address public quote;
    address public rewardToken;
    address public creator;
    bytes32 public override poolId;
    PoolKey public tokenPoolKey;
    bool public tokenIs0;

    address[] public creatorRecipients;
    uint16[] public creatorSharesBps;
    uint16 public creatorTotalBps;
    uint16 public buybackBurnBps;
    uint16 public holderBps;

    // Pull-based creator payouts (unlocked from block 1)
    mapping(address => uint256) public claimableCreator;
    uint256 public pendingQuoteBuffer;

    // Cumulative analytics
    uint256 public totalTokensBurned;
    uint256 public totalDividendsNotified;

    // 100% on-chain Synthetix-style 1-hour linear streaming dividend state
    uint256 public eligibleSupply;
    uint256 public unallocatedDividends;
    uint256 public periodFinish;
    uint256 public rewardRateScaled; // (reward units * MAGNITUDE) / second
    uint256 public lastUpdateTime;
    uint256 public rewardPerTokenStored;
    mapping(address => uint256) public userRewardPerTokenPaid;
    mapping(address => uint256) public storedEarned;

    modifier nonReentrant() {
        if (_locked == 1) revert ReentrantCall();
        _locked = 1;
        _;
        _locked = 0;
    }

    constructor() {
        _initialized = true;
    }

    receive() external payable {}

    function initialize(VaultInitParams calldata p) external {
        if (_initialized) revert AlreadyInitialized();
        if (
            p.poolManager == address(0) || p.hook == address(0) || p.factory == address(0) || p.token == address(0)
                || p.creator == address(0)
        ) {
            revert InvalidSplitConfig();
        }
        if (p.creatorRecipients.length != p.creatorSharesBps.length || p.creatorRecipients.length > MAX_RECIPIENTS) {
            revert InvalidSplitConfig();
        }

        uint256 creatorSum = 0;
        for (uint256 i = 0; i < p.creatorRecipients.length; i++) {
            if (p.creatorRecipients[i] == address(0) || p.creatorSharesBps[i] == 0) revert InvalidSplitConfig();
            creatorSum += p.creatorSharesBps[i];
            creatorRecipients.push(p.creatorRecipients[i]);
            creatorSharesBps.push(p.creatorSharesBps[i]);
        }
        if (creatorSum + p.buybackBurnBps + p.holderBps != BPS_DENOMINATOR) {
            revert InvalidSplitConfig();
        }

        _initialized = true;
        poolManager = p.poolManager;
        hook = p.hook;
        factory = p.factory;
        router = p.router;
        token = p.token;
        quote = p.quote;
        rewardToken = p.rewardToken;
        creator = p.creator;
        poolId = p.poolId;
        tokenPoolKey = p.tokenPoolKey;
        tokenIs0 = p.tokenIs0;
        creatorTotalBps = uint16(creatorSum);
        buybackBurnBps = p.buybackBurnBps;
        holderBps = p.holderBps;
    }

    function requiresSwapOnFlush() public view returns (bool) {
        return buybackBurnBps > 0 || (holderBps > 0 && rewardToken != quote);
    }

    function isExcludedFromDividends(address account) public view returns (bool) {
        return account == address(0) || account == DEAD || account == poolManager || account == hook
            || account == address(this) || account == router || account == factory;
    }

    function lastTimeRewardApplicable() public view returns (uint256) {
        return block.timestamp < periodFinish ? block.timestamp : periodFinish;
    }

    function rewardPerToken() public view returns (uint256) {
        if (eligibleSupply == 0) return rewardPerTokenStored;
        uint256 dt = lastTimeRewardApplicable() - lastUpdateTime;
        if (dt == 0 || rewardRateScaled == 0) return rewardPerTokenStored;
        return rewardPerTokenStored + Math.mulDiv(dt, rewardRateScaled, eligibleSupply);
    }

    function pendingDividends(address account) public view returns (uint256) {
        if (isExcludedFromDividends(account)) return storedEarned[account];
        uint256 bal = IERC20(token).balanceOf(account);
        uint256 delta = rewardPerToken() - userRewardPerTokenPaid[account];
        return storedEarned[account] + Math.mulDiv(bal, delta, MAGNITUDE);
    }

    function onTokenTransfer(address from, address to, uint256 value) external override {
        if (!_initialized) return;
        if (msg.sender != token) revert OnlyToken();
        if (from == to || value == 0) return;

        bool fromEx = isExcludedFromDividends(from);
        bool toEx = isExcludedFromDividends(to);

        uint256 currentRpt = rewardPerToken();
        rewardPerTokenStored = currentRpt;
        lastUpdateTime = lastTimeRewardApplicable();

        // Balances have already updated inside ERC20._update; reconstruct pre-transfer balances cleanly.
        if (!fromEx) {
            uint256 prevBal = IERC20(token).balanceOf(from) + value;
            storedEarned[from] += Math.mulDiv(prevBal, currentRpt - userRewardPerTokenPaid[from], MAGNITUDE);
            userRewardPerTokenPaid[from] = currentRpt;
        }
        if (!toEx) {
            uint256 postBal = IERC20(token).balanceOf(to);
            uint256 prevBal = postBal - value;
            storedEarned[to] += Math.mulDiv(prevBal, currentRpt - userRewardPerTokenPaid[to], MAGNITUDE);
            userRewardPerTokenPaid[to] = currentRpt;
        }

        if (fromEx && !toEx) {
            eligibleSupply += value;
        } else if (!fromEx && toEx) {
            eligibleSupply -= value;
            if (eligibleSupply == 0 && block.timestamp < periodFinish && rewardRateScaled > 0) {
                uint256 remaining = periodFinish - block.timestamp;
                unallocatedDividends += (remaining * rewardRateScaled) / MAGNITUDE;
                rewardRateScaled = 0;
                periodFinish = block.timestamp;
            }
        }
    }

    function flush(uint256 minBuybackOut, uint256 minRewardOut) external override nonReentrant {
        ISentFactoryConfig cfg = ISentFactoryConfig(factory);
        bool needsSwap = requiresSwapOnFlush();
        if (needsSwap) {
            address swapper = cfg.permissionlessSwapper();
            address currentCreator = ISentHookSettlement(hook).poolCreator(poolId);
            if (
                msg.sender != cfg.keeper() && msg.sender != currentCreator && msg.sender != cfg.owner()
                    && (swapper == address(0) || msg.sender != swapper)
            ) {
                revert UnauthorizedFlush();
            }
        }

        uint256 newlyPulled = ISentHookSettlement(hook).claimVaultFees(poolId);
        uint256 available = pendingQuoteBuffer + newlyPulled;

        // Even if available == 0, allow activating buffered unallocatedDividends once eligibleSupply > 0
        if (available == 0) {
            if (unallocatedDividends > 0 && eligibleSupply > 0) {
                _notifyRewardAmount(0);
            }
            return;
        }

        uint256 chunkCap = needsSwap ? cfg.maxSwapChunk(quote) : 0;
        uint256 pulled = (chunkCap > 0 && available > chunkCap) ? chunkCap : available;
        pendingQuoteBuffer = available - pulled;

        uint256 creatorAllocated = 0;
        if (creatorTotalBps > 0) {
            for (uint256 i = 0; i < creatorRecipients.length; i++) {
                uint256 share = (pulled * creatorSharesBps[i]) / BPS_DENOMINATOR;
                if (share > 0) {
                    claimableCreator[creatorRecipients[i]] += share;
                    creatorAllocated += share;
                }
            }
        }

        uint256 buybackQuote = (pulled * buybackBurnBps) / BPS_DENOMINATOR;
        uint256 holderQuote = pulled - creatorAllocated - buybackQuote;

        // If holderBps == 0, sweep rounding dust to buyback or first creator recipient
        if (holderBps == 0 && holderQuote > 0) {
            if (buybackBurnBps > 0) {
                buybackQuote += holderQuote;
            } else if (creatorRecipients.length > 0) {
                claimableCreator[creatorRecipients[0]] += holderQuote;
                creatorAllocated += holderQuote;
            }
            holderQuote = 0;
        }

        emit VaultFlushed(poolId, pulled, creatorAllocated, buybackQuote, holderQuote);

        if (buybackQuote > 0) {
            (uint256 spent, uint256 burned) =
                _swapSingleHop(tokenPoolKey, !tokenIs0, quote, token, buybackQuote, minBuybackOut, DEAD);
            if (buybackQuote > spent) pendingQuoteBuffer += (buybackQuote - spent);
            totalTokensBurned += burned;
            emit BuybackBurned(poolId, spent, burned);
        }

        if (holderQuote > 0) {
            uint256 rewardReceived;
            if (rewardToken == quote) {
                rewardReceived = holderQuote;
            } else {
                uint256 spent;
                (spent, rewardReceived) = _swapQuoteToReward(holderQuote, minRewardOut);
                if (holderQuote > spent) pendingQuoteBuffer += (holderQuote - spent);
            }
            _notifyRewardAmount(rewardReceived);
        } else if (unallocatedDividends > 0 && eligibleSupply > 0) {
            _notifyRewardAmount(0);
        }
    }

    function claimCreatorFees() external nonReentrant {
        uint256 amt = claimableCreator[msg.sender];
        if (amt == 0) revert NothingToClaim();
        claimableCreator[msg.sender] = 0;
        _payout(quote, msg.sender, amt);
        emit CreatorFeesClaimed(poolId, msg.sender, amt);
    }

    function claimDividends() external nonReentrant {
        uint256 currentRpt = rewardPerToken();
        rewardPerTokenStored = currentRpt;
        lastUpdateTime = lastTimeRewardApplicable();

        uint256 amt = storedEarned[msg.sender];
        if (!isExcludedFromDividends(msg.sender)) {
            uint256 bal = IERC20(token).balanceOf(msg.sender);
            amt += Math.mulDiv(bal, currentRpt - userRewardPerTokenPaid[msg.sender], MAGNITUDE);
            userRewardPerTokenPaid[msg.sender] = currentRpt;
        }
        if (amt == 0) revert NothingToClaim();
        storedEarned[msg.sender] = 0;
        _payout(rewardToken, msg.sender, amt);
        emit DividendsClaimed(poolId, msg.sender, rewardToken, amt);
    }

    function _notifyRewardAmount(uint256 freshAmount) internal {
        if (freshAmount > 0) {
            totalDividendsNotified += freshAmount;
        }

        if (eligibleSupply == 0) {
            unallocatedDividends += freshAmount;
            return;
        }

        uint256 totalNew = freshAmount + unallocatedDividends;
        if (totalNew == 0) return;
        unallocatedDividends = 0;

        rewardPerTokenStored = rewardPerToken();
        if (block.timestamp >= periodFinish) {
            rewardRateScaled = (totalNew * MAGNITUDE) / STREAM_DURATION;
        } else {
            uint256 remaining = periodFinish - block.timestamp;
            uint256 leftoverScaled = remaining * rewardRateScaled;
            rewardRateScaled = (totalNew * MAGNITUDE + leftoverScaled) / STREAM_DURATION;
        }

        lastUpdateTime = block.timestamp;
        periodFinish = block.timestamp + STREAM_DURATION;
        emit DividendsStreamed(poolId, rewardToken, freshAmount, periodFinish);
    }

    struct SwapCallbackData {
        PoolKey key;
        bool zeroForOne;
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        address recipient;
    }

    function _swapQuoteToReward(uint256 amountIn, uint256 minOut)
        internal
        returns (uint256 actualSpent, uint256 amountOut)
    {
        RouteConfig memory route = ISentFactoryConfig(factory).getRewardRoute(quote, rewardToken);
        if (!route.enabled) revert RouteNotEnabled();

        if (!route.hasHop2) {
            bool zfo = Currency.unwrap(route.hop1.currency0) == quote;
            (actualSpent, amountOut) = _swapSingleHop(route.hop1, zfo, quote, rewardToken, amountIn, minOut, address(this));
        } else {
            bool zfo1 = Currency.unwrap(route.hop1.currency0) == quote;
            address mid = zfo1 ? Currency.unwrap(route.hop1.currency1) : Currency.unwrap(route.hop1.currency0);
            uint256 midOut;
            (actualSpent, midOut) = _swapSingleHop(route.hop1, zfo1, quote, mid, amountIn, 1, address(this));
            bool zfo2 = Currency.unwrap(route.hop2.currency0) == mid;
            uint256 midSpent;
            (midSpent, amountOut) = _swapSingleHop(route.hop2, zfo2, mid, rewardToken, midOut, minOut, address(this));
            if (midSpent != midOut) revert PartialFillNotSupported();
        }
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
                SwapCallbackData({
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
        SwapCallbackData memory d = abi.decode(raw, (SwapCallbackData));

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
