// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {
    Currency,
    PoolId,
    PoolIdLibrary,
    PoolKey,
    ModifyLiquidityParams,
    SwapParams,
    BalanceDelta,
    BalanceDeltaLibrary,
    IPoolManager,
    IUnlockCallback
} from "./interfaces/IUniswapV4.sol";
import {ISentFactoryConfig, RouteConfig} from "./interfaces/ISentVault.sol";
import {TickMath} from "./libraries/TickMath.sol";
import {SentToken} from "./SentToken.sol";
import {SentVault} from "./SentVault.sol";
import {SentHook} from "./SentHook.sol";

/// @notice Zero-fee Uniswap V4 direct-to-pool launchpad factory for SENT v2 on Elysium (99901).
///         Deploys creator-bound vanity CREATE2 SentToken + EIP-1167 SentVault clone,
///         seeds 100% single-sided LP into PoolManager, and optionally executes atomic Dev Buy.
contract SentFactory is Ownable2Step, ReentrancyGuard, IUnlockCallback, ISentFactoryConfig {
    using SafeERC20 for IERC20;

    uint256 public constant TOTAL_SUPPLY = 1_000_000_000 ether;
    uint256 public constant Q96 = 1 << 96;
    uint16 public constant BPS_DENOMINATOR = 10_000;
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    struct QuoteConfig {
        bool enabled;
        int24 tickSpacing;
        int24 quoteIs0StartTick; // opening tick when quote < token (e.g. +169800 for HYPE)
        int24 curveSpan; // tick width for single-sided curve (e.g. 200000)
        uint24 graduationTicks; // tick move to Graduated (e.g. 28200)
        uint8 quoteDecimals;
    }

    struct LaunchParams {
        string name;
        string symbol;
        string metadataUri;
        address quote;
        bytes32 salt;
        uint24 creatorFeePips;
        uint24 earlyBuyFeeStartPips;
        uint32 earlyBuyFeeWindow;
        address[] creatorRecipients;
        uint16[] creatorSharesBps;
        uint16 buybackBurnBps;
        uint16 holderBps;
        address rewardToken;
        uint256 devBuyQuoteAmount;
        uint256 devBuyMinTokensOut;
    }

    error ZeroAddress();
    error LaunchPaused();
    error QuoteNotEnabled(address quote);
    error InvalidQuoteConfig();
    error InvalidString();
    error FeeOutOfBounds();
    error InvalidEarlyBuyConfig();
    error InvalidVaultSplit();
    error RewardRouteNotEnabled(address quote, address rewardToken);
    error InvalidMsgValue();
    error DevBuySlippage(uint256 received, uint256 minOut);
    error OnlyPoolManager();
    error NativeRefundFailed();

    event LaunchPausedSet(bool paused);
    event KeeperUpdated(address indexed keeper);
    event PermissionlessSwapperUpdated(address indexed swapper);
    event MaxSwapChunkUpdated(address indexed quote, uint256 maxChunk);
    event QuoteConfigSet(address indexed quote, QuoteConfig config);
    event RewardRouteSet(address indexed quote, address indexed rewardToken, bool enabled);
    event TokenLaunched(
        address indexed token,
        address indexed vault,
        bytes32 indexed poolId,
        address creator,
        address quote,
        address rewardToken,
        uint24 creatorFeePips,
        uint24 earlyBuyFeeStartPips,
        uint32 earlyBuyFeeWindow,
        uint16 creatorBps,
        uint16 buybackBurnBps,
        uint16 holderBps,
        int24 startTick,
        int24 graduationTick,
        string name,
        string symbol,
        string metadataUri
    );

    address public immutable poolManager;
    address public immutable hook;
    address public immutable vaultImplementation;
    address public immutable router;

    address public override keeper;
    address public override permissionlessSwapper;
    bool public paused;
    uint256 public totalLaunches;

    mapping(address => QuoteConfig) public quoteConfigs;
    mapping(address => uint256) public override maxSwapChunk;
    mapping(address => mapping(address => RouteConfig)) internal _rewardRoutes;

    constructor(
        address poolManager_,
        address hook_,
        address vaultImplementation_,
        address router_,
        address initialOwner,
        address keeper_
    ) Ownable(initialOwner) {
        if (
            poolManager_ == address(0) || hook_ == address(0) || vaultImplementation_ == address(0)
                || router_ == address(0) || initialOwner == address(0)
        ) {
            revert ZeroAddress();
        }
        poolManager = poolManager_;
        hook = hook_;
        vaultImplementation = vaultImplementation_;
        router = router_;
        keeper = keeper_;
    }

    receive() external payable {}

    function owner() public view override(Ownable, ISentFactoryConfig) returns (address) {
        return super.owner();
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit LaunchPausedSet(paused_);
    }

    function setKeeper(address keeper_) external onlyOwner {
        keeper = keeper_;
        emit KeeperUpdated(keeper_);
    }

    function setPermissionlessSwapper(address swapper_) external onlyOwner {
        permissionlessSwapper = swapper_;
        emit PermissionlessSwapperUpdated(swapper_);
    }

    function setMaxSwapChunk(address quote, uint256 maxChunk) external onlyOwner {
        maxSwapChunk[quote] = maxChunk;
        emit MaxSwapChunkUpdated(quote, maxChunk);
    }

    function setQuoteConfig(address quote, QuoteConfig calldata cfg) external onlyOwner {
        if (
            cfg.tickSpacing <= 0 || cfg.curveSpan <= 0 || cfg.curveSpan % cfg.tickSpacing != 0
                || cfg.quoteIs0StartTick % cfg.tickSpacing != 0 || cfg.graduationTicks == 0
                || uint256(cfg.graduationTicks) > uint256(uint24(cfg.curveSpan))
                || int256(cfg.quoteIs0StartTick) - int256(cfg.curveSpan) < TickMath.MIN_TICK
                || int256(cfg.quoteIs0StartTick) + int256(cfg.curveSpan) > TickMath.MAX_TICK
        ) {
            revert InvalidQuoteConfig();
        }
        quoteConfigs[quote] = cfg;
        emit QuoteConfigSet(quote, cfg);
    }

    function setRewardRoute(address quote, address rewardToken, RouteConfig calldata route) external onlyOwner {
        _rewardRoutes[quote][rewardToken] = route;
        emit RewardRouteSet(quote, rewardToken, route.enabled);
    }

    function getRewardRoute(address quote, address rewardToken) external view override returns (RouteConfig memory) {
        return _rewardRoutes[quote][rewardToken];
    }

    function predictVaultAddress(address creator, bytes32 salt) public view returns (address) {
        bytes32 boundSalt = keccak256(abi.encode(creator, salt));
        return Clones.predictDeterministicAddress(vaultImplementation, boundSalt, address(this));
    }

    function predictTokenAddress(
        address creator,
        bytes32 salt,
        string calldata name,
        string calldata symbol,
        bool hasHolderDividends
    ) external view returns (address) {
        bytes32 boundSalt = keccak256(abi.encode(creator, salt));
        address divVault = hasHolderDividends ? Clones.predictDeterministicAddress(vaultImplementation, boundSalt, address(this)) : address(0);
        bytes32 initHash = keccak256(
            abi.encodePacked(type(SentToken).creationCode, abi.encode(name, symbol, address(this), divVault))
        );
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), boundSalt, initHash)))));
    }

    function launch(LaunchParams calldata p)
        external
        payable
        nonReentrant
        returns (address token, address vault, bytes32 poolIdRaw)
    {
        if (paused) revert LaunchPaused();
        if (bytes(p.name).length == 0 || bytes(p.symbol).length == 0) revert InvalidString();

        QuoteConfig memory qcfg = quoteConfigs[p.quote];
        if (!qcfg.enabled) revert QuoteNotEnabled(p.quote);

        uint24 protoFeePips = SentHook(payable(hook)).defaultProtocolFeePips();
        if (p.creatorFeePips > SentHook(payable(hook)).MAX_CREATOR_FEE_PIPS()) revert FeeOutOfBounds();

        bool antiSniperOn = p.earlyBuyFeeWindow > 0 || p.earlyBuyFeeStartPips > 0;
        if (antiSniperOn) {
            if (
                p.earlyBuyFeeWindow == 0 || p.earlyBuyFeeWindow > SentHook(payable(hook)).MAX_EARLY_BUY_WINDOW()
                    || p.earlyBuyFeeStartPips <= protoFeePips + p.creatorFeePips
                    || p.earlyBuyFeeStartPips > SentHook(payable(hook)).MAX_EARLY_BUY_FEE_PIPS()
            ) {
                revert InvalidEarlyBuyConfig();
            }
        }

        // Normalize Vault split: if creatorFeePips == 0 && antiSniperOn && split all-zero, default to 100% Buyback+Burn
        uint16 buybackBps = p.buybackBurnBps;
        uint16 holderBps = p.holderBps;
        uint16 creatorSum = 0;
        for (uint256 i = 0; i < p.creatorSharesBps.length; i++) {
            creatorSum += p.creatorSharesBps[i];
        }
        bool needsVault = p.creatorFeePips > 0 || antiSniperOn;
        if (needsVault) {
            if (creatorSum == 0 && buybackBps == 0 && holderBps == 0) {
                if (p.creatorFeePips == 0 && antiSniperOn) {
                    buybackBps = BPS_DENOMINATOR;
                } else {
                    revert InvalidVaultSplit();
                }
            }
            if (uint256(creatorSum) + uint256(buybackBps) + uint256(holderBps) != BPS_DENOMINATOR) {
                revert InvalidVaultSplit();
            }
        } else {
            if (creatorSum + buybackBps + holderBps != 0) revert InvalidVaultSplit();
        }

        address rewardTok = p.rewardToken;
        if (holderBps > 0 && rewardTok != p.quote) {
            if (!_rewardRoutes[p.quote][rewardTok].enabled) {
                revert RewardRouteNotEnabled(p.quote, rewardTok);
            }
        }

        if (p.quote == address(0)) {
            if (msg.value != p.devBuyQuoteAmount) revert InvalidMsgValue();
        } else {
            if (msg.value != 0) revert InvalidMsgValue();
            if (p.devBuyQuoteAmount > 0) {
                IERC20(p.quote).safeTransferFrom(msg.sender, address(this), p.devBuyQuoteAmount);
            }
        }

        bytes32 boundSalt = keccak256(abi.encode(msg.sender, p.salt));
        if (needsVault) {
            vault = Clones.cloneDeterministic(vaultImplementation, boundSalt);
        }

        token = address(new SentToken{salt: boundSalt}(p.name, p.symbol, address(this), holderBps > 0 ? vault : address(0)));

        bool tokenIs0 = token < p.quote;
        PoolKey memory key = PoolKey({
            currency0: Currency.wrap(tokenIs0 ? token : p.quote),
            currency1: Currency.wrap(tokenIs0 ? p.quote : token),
            fee: 0,
            tickSpacing: qcfg.tickSpacing,
            hooks: hook
        });
        PoolId pid = PoolIdLibrary.toId(key);
        poolIdRaw = PoolId.unwrap(pid);

        int24 startTick = tokenIs0 ? -qcfg.quoteIs0StartTick : qcfg.quoteIs0StartTick;
        int24 gradTick = tokenIs0 ? startTick + int24(qcfg.graduationTicks) : startTick - int24(qcfg.graduationTicks);

        if (needsVault) {
            SentVault(payable(vault)).initialize(
                SentVault.VaultInitParams({
                    poolManager: poolManager,
                    hook: hook,
                    factory: address(this),
                    router: router,
                    token: token,
                    quote: p.quote,
                    rewardToken: rewardTok,
                    creator: msg.sender,
                    poolId: poolIdRaw,
                    tokenPoolKey: key,
                    tokenIs0: tokenIs0,
                    creatorRecipients: p.creatorRecipients,
                    creatorSharesBps: p.creatorSharesBps,
                    buybackBurnBps: buybackBps,
                    holderBps: holderBps
                })
            );
        }

        SentHook(payable(hook)).registerPool(
            pid,
            key,
            SentHook.PoolState({
                initialized: true,
                tokenIs0: tokenIs0,
                graduated: false,
                feeLocked: false,
                token: token,
                quote: p.quote,
                creator: msg.sender,
                pendingCreator: address(0),
                vault: vault,
                protocolFeePips: protoFeePips,
                creatorFeePips: p.creatorFeePips,
                earlyBuyFeeStartPips: antiSniperOn ? p.earlyBuyFeeStartPips : 0,
                launchedAt: uint40(block.timestamp),
                earlyBuyFeeUntil: antiSniperOn ? uint40(block.timestamp + p.earlyBuyFeeWindow) : 0,
                startTick: startTick,
                graduationTick: gradTick
            })
        );

        _seedAndOptionalDevBuy(key, tokenIs0, startTick, qcfg.curveSpan, token, p.quote, msg.sender, p.devBuyQuoteAmount, p.devBuyMinTokensOut);

        totalLaunches += 1;

        emit TokenLaunched(
            token,
            vault,
            poolIdRaw,
            msg.sender,
            p.quote,
            rewardTok,
            p.creatorFeePips,
            antiSniperOn ? p.earlyBuyFeeStartPips : 0,
            antiSniperOn ? p.earlyBuyFeeWindow : 0,
            creatorSum,
            buybackBps,
            holderBps,
            startTick,
            gradTick,
            p.name,
            p.symbol,
            p.metadataUri
        );
    }

    struct SeedCallbackData {
        PoolKey key;
        bool tokenIs0;
        int24 startTick;
        int24 curveSpan;
        address token;
        address quote;
        address creator;
        uint256 devBuyQuoteAmount;
        uint256 devBuyMinTokensOut;
    }

    function _seedAndOptionalDevBuy(
        PoolKey memory key,
        bool tokenIs0,
        int24 startTick,
        int24 curveSpan,
        address token,
        address quote,
        address creator,
        uint256 devBuyQuoteAmount,
        uint256 devBuyMinTokensOut
    ) internal {
        IPoolManager(poolManager).unlock(
            abi.encode(
                SeedCallbackData({
                    key: key,
                    tokenIs0: tokenIs0,
                    startTick: startTick,
                    curveSpan: curveSpan,
                    token: token,
                    quote: quote,
                    creator: creator,
                    devBuyQuoteAmount: devBuyQuoteAmount,
                    devBuyMinTokensOut: devBuyMinTokensOut
                })
            )
        );
    }

    function unlockCallback(bytes calldata raw) external override returns (bytes memory) {
        if (msg.sender != poolManager) revert OnlyPoolManager();
        SeedCallbackData memory d = abi.decode(raw, (SeedCallbackData));

        uint160 sqrtStart = TickMath.getSqrtPriceAtTick(d.startTick);
        IPoolManager(poolManager).initialize(d.key, sqrtStart);

        int24 tickLower;
        int24 tickUpper;
        uint256 liq;

        if (d.tokenIs0) {
            tickLower = d.startTick;
            tickUpper = d.startTick + d.curveSpan;
            uint160 sqrtUpper = TickMath.getSqrtPriceAtTick(tickUpper);
            uint256 inter = Math.mulDiv(uint256(sqrtStart), uint256(sqrtUpper), Q96);
            liq = Math.mulDiv(TOTAL_SUPPLY - 100, inter, uint256(sqrtUpper) - uint256(sqrtStart));
        } else {
            tickLower = d.startTick - d.curveSpan;
            tickUpper = d.startTick;
            uint160 sqrtLower = TickMath.getSqrtPriceAtTick(tickLower);
            liq = Math.mulDiv(TOTAL_SUPPLY - 100, Q96, uint256(sqrtStart) - uint256(sqrtLower));
        }

        (BalanceDelta seedDelta,) = IPoolManager(poolManager).modifyLiquidity(
            d.key,
            ModifyLiquidityParams({
                tickLower: tickLower,
                tickUpper: tickUpper,
                liquidityDelta: int256(liq),
                salt: bytes32(0)
            }),
            ""
        );

        int128 tokDelta = d.tokenIs0 ? BalanceDeltaLibrary.amount0(seedDelta) : BalanceDeltaLibrary.amount1(seedDelta);
        uint256 tokOwed = tokDelta < 0 ? uint256(uint128(-tokDelta)) : 0;

        if (tokOwed > 0) {
            IPoolManager(poolManager).sync(Currency.wrap(d.token));
            IERC20(d.token).safeTransfer(poolManager, tokOwed);
            IPoolManager(poolManager).settle();
        }

        // Burn sub-100-wei single-sided rounding dust so Factory holds 0 tokens
        uint256 dust = IERC20(d.token).balanceOf(address(this));
        if (dust > 0) {
            IERC20(d.token).safeTransfer(DEAD, dust);
        }

        // Optional atomic Dev Buy (exempt from anti-sniper & creator tax inside SentHook)
        if (d.devBuyQuoteAmount > 0) {
            bool zfo = !d.tokenIs0;
            BalanceDelta swapDelta = IPoolManager(poolManager).swap(
                d.key,
                SwapParams({
                    zeroForOne: zfo,
                    amountSpecified: -int256(d.devBuyQuoteAmount),
                    sqrtPriceLimitX96: zfo ? TickMath.MIN_SQRT_PRICE_LIMIT : TickMath.MAX_SQRT_PRICE_LIMIT
                }),
                ""
            );

            int128 qSigned = d.tokenIs0 ? BalanceDeltaLibrary.amount1(swapDelta) : BalanceDeltaLibrary.amount0(swapDelta);
            int128 tSigned = d.tokenIs0 ? BalanceDeltaLibrary.amount0(swapDelta) : BalanceDeltaLibrary.amount1(swapDelta);

            uint256 qOwed = qSigned < 0 ? uint256(uint128(-qSigned)) : 0;
            uint256 tOut = tSigned > 0 ? uint256(uint128(tSigned)) : 0;
            if (tOut < d.devBuyMinTokensOut) revert DevBuySlippage(tOut, d.devBuyMinTokensOut);

            if (qOwed > 0) {
                if (d.quote == address(0)) {
                    IPoolManager(poolManager).settle{value: qOwed}();
                } else {
                    IPoolManager(poolManager).sync(Currency.wrap(d.quote));
                    IERC20(d.quote).safeTransfer(poolManager, qOwed);
                    IPoolManager(poolManager).settle();
                }
            }
            if (tOut > 0) {
                IPoolManager(poolManager).take(Currency.wrap(d.token), d.creator, tOut);
            }

            // Refund any unspent quote (e.g. if swap hit price limit)
            if (d.devBuyQuoteAmount > qOwed) {
                uint256 refund = d.devBuyQuoteAmount - qOwed;
                if (d.quote == address(0)) {
                    (bool ok,) = d.creator.call{value: refund}("");
                    if (!ok) revert NativeRefundFailed();
                } else {
                    IERC20(d.quote).safeTransfer(d.creator, refund);
                }
            }
        }

        return "";
    }
}
