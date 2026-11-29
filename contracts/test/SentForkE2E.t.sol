// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {
    Currency,
    PoolId,
    PoolIdLibrary,
    PoolKey,
    IPoolManager,
    IStateView,
    ModifyLiquidityParams,
    IUnlockCallback,
    Hooks
} from "../src/interfaces/IUniswapV4.sol";
import {RouteConfig} from "../src/interfaces/ISentVault.sol";
import {HookMiner} from "../src/libraries/HookMiner.sol";
import {SentToken} from "../src/SentToken.sol";
import {SentVault} from "../src/SentVault.sol";
import {ProtocolFeeVault} from "../src/ProtocolFeeVault.sol";
import {SentHook} from "../src/SentHook.sol";
import {SentFactory} from "../src/SentFactory.sol";
import {SentRouter} from "../src/SentRouter.sol";

contract ThirdPartyLPHelper is IUnlockCallback {
    IPoolManager public immutable pm;
    constructor(address pm_) { pm = IPoolManager(pm_); }

    function tryAdd(PoolKey memory key, ModifyLiquidityParams memory params) external {
        pm.unlock(abi.encode(key, params));
    }

    function unlockCallback(bytes calldata data) external override returns (bytes memory) {
        (PoolKey memory key, ModifyLiquidityParams memory params) = abi.decode(data, (PoolKey, ModifyLiquidityParams));
        pm.modifyLiquidity(key, params, "");
        return "";
    }
}

contract SentForkE2ETest is Test {
    address constant POOL_MANAGER = 0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1;
    address constant STATE_VIEW = 0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE;
    address constant QUOTER = 0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5;
    address constant WNVDAX = 0x11265018bF2d5a99fb71EFaE73aD670203C1dF44;
    address constant USDC = 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65;
    address constant DEAD = 0x000000000000000000000000000000000000dEaD;

    ProtocolFeeVault pfv;
    SentVault vaultImpl;
    SentHook hook;
    SentFactory factory;
    SentRouter router;

    address owner = address(0xA11CE);
    address keeper = address(0xBEEF);
    address creator = address(0xC0FFEE);
    address alice = address(0x1111);
    address bob = address(0x2222);

    function setUp() external {
        if (block.chainid != 99901) return;

        vm.startPrank(owner);
        pfv = new ProtocolFeeVault(POOL_MANAGER, owner);
        vaultImpl = new SentVault();

        uint160 flags = Hooks.BEFORE_INITIALIZE_FLAG
            | Hooks.BEFORE_ADD_LIQUIDITY_FLAG
            | Hooks.BEFORE_REMOVE_LIQUIDITY_FLAG
            | Hooks.BEFORE_SWAP_FLAG
            | Hooks.AFTER_SWAP_FLAG
            | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
            | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG;

        bytes memory hookArgs = abi.encode(POOL_MANAGER, address(pfv), owner);
        (address expectedHook, bytes32 hookSalt) = HookMiner.find(owner, flags, type(SentHook).creationCode, hookArgs);
        hook = new SentHook{salt: hookSalt}(POOL_MANAGER, address(pfv), owner);
        assertEq(address(hook), expectedHook, "hook address mismatch");

        router = new SentRouter(POOL_MANAGER, QUOTER, address(hook));
        factory = new SentFactory(POOL_MANAGER, address(hook), address(vaultImpl), address(router), owner, keeper);

        hook.setFactory(address(factory));
        pfv.setCoreAddresses(address(hook), address(factory), keeper);

        // Configure native HYPE quote (~$2.7k opening MC, 28200 graduation ticks -> ~$45k MC)
        factory.setQuoteConfig(address(0), SentFactory.QuoteConfig({
            enabled: true,
            tickSpacing: 200,
            quoteIs0StartTick: 169800,
            curveSpan: 200000,
            graduationTicks: 28200,
            quoteDecimals: 18
        }));

        // Configure wNVDAx quote (~$200/share -> ~13.5 wNVDAx opening MC -> P = 1e9/13.5 = 7.4e7 -> tick ~181200)
        factory.setQuoteConfig(WNVDAX, SentFactory.QuoteConfig({
            enabled: true,
            tickSpacing: 200,
            quoteIs0StartTick: 181200,
            curveSpan: 200000,
            graduationTicks: 28200,
            quoteDecimals: 18
        }));

        // Configure USDC quote (6 dec: 2700 USDC = 2.7e9 wei for 1e27 token wei -> P = 3.7e17 -> tick ~404400)
        factory.setQuoteConfig(USDC, SentFactory.QuoteConfig({
            enabled: true,
            tickSpacing: 200,
            quoteIs0StartTick: 404400,
            curveSpan: 200000,
            graduationTicks: 28200,
            quoteDecimals: 6
        }));

        // Live 1-hop Elysium V4 route: HYPE -> wNVDAx (fee=3000, ts=60, hooks=0x0)
        PoolKey memory hypeNvda = PoolKey({
            currency0: Currency.wrap(address(0)),
            currency1: Currency.wrap(WNVDAX),
            fee: 3000,
            tickSpacing: 60,
            hooks: address(0)
        });
        factory.setRewardRoute(address(0), WNVDAX, RouteConfig({
            enabled: true,
            hop1: hypeNvda,
            hasHop2: false,
            hop2: hypeNvda
        }));

        vm.stopPrank();

        vm.deal(creator, 500 ether);
        vm.deal(alice, 500 ether);
        vm.deal(bob, 500 ether);
        vm.deal(owner, 500 ether);
    }

    function test_Fork_FullLifecycle_HypeMemePaysWNVDAxStockDividends_AndBurnsSent() external {
        if (block.chainid != 99901) return;

        // 1. Launch official $SENT (1% tax -> 100% Buyback & Burn)
        vm.prank(owner);
        (address sentToken, address sentVaultAddr, bytes32 sentPoolId) = factory.launch{value: 5 ether}(
            SentFactory.LaunchParams({
                name: "SENT Official",
                symbol: "SENT",
                metadataUri: "ipfs://sent-official",
                quote: address(0),
                salt: bytes32(uint256(1)),
                creatorFeePips: 10_000,
                earlyBuyFeeStartPips: 0,
                earlyBuyFeeWindow: 0,
                creatorRecipients: new address[](0),
                creatorSharesBps: new uint16[](0),
                buybackBurnBps: 10_000,
                holderBps: 0,
                rewardToken: address(0),
                devBuyQuoteAmount: 5 ether,
                devBuyMinTokensOut: 1
            })
        );
        assertGt(SentToken(sentToken).balanceOf(owner), 0, "owner dev buy $SENT failed");
        assertTrue(sentVaultAddr != address(0));

        PoolKey memory sentKey = hook.getPoolKey(PoolId.wrap(sentPoolId));
        vm.prank(owner);
        pfv.setSentTokenAndPool(sentToken, sentKey, false);

        // 2. Launch meme coin $NVDAAPE paired with HYPE:
        //    5% tax + 50% anti-sniper (600s), split 20% Creator / 30% Buyback+Burn / 50% wNVDAx Dividends
        address[] memory rec = new address[](1);
        rec[0] = creator;
        uint16[] memory bps = new uint16[](1);
        bps[0] = 2000;

        vm.prank(creator);
        (address memeToken, address memeVaultAddr, bytes32 memePoolId) = factory.launch{value: 1 ether}(
            SentFactory.LaunchParams({
                name: "NVDA Ape",
                symbol: "NVDAAPE",
                metadataUri: "ipfs://nvdaape",
                quote: address(0),
                salt: bytes32(uint256(2)),
                creatorFeePips: 50_000,
                earlyBuyFeeStartPips: 500_000,
                earlyBuyFeeWindow: 600,
                creatorRecipients: rec,
                creatorSharesBps: bps,
                buybackBurnBps: 3000,
                holderBps: 5000,
                rewardToken: WNVDAX,
                devBuyQuoteAmount: 1 ether,
                devBuyMinTokensOut: 1
            })
        );
        PoolKey memory memeKey = hook.getPoolKey(PoolId.wrap(memePoolId));

        // 3. Advance 10 minutes past anti-sniper so Alice & Bob trade at normal 5.4% total fee
        vm.warp(block.timestamp + 601);

        // Alice buys with 15 HYPE
        vm.prank(alice);
        uint256 aliceTokens = router.swapExactIn{value: 15 ether}(memeKey, true, 15 ether, 1, block.timestamp + 60);
        assertGt(aliceTokens, 0);

        // Bob buys with 200 HYPE -> crosses graduationTick!
        vm.prank(bob);
        uint256 bobTokens = router.swapExactIn{value: 200 ether}(memeKey, true, 200 ether, 1, block.timestamp + 60);
        assertGt(bobTokens, 0);
        assertTrue(hook.isGraduated(PoolId.wrap(memePoolId)), "pool did not graduate");

        // Alice sells half her tokens back -> sell fee extracted strictly in HYPE (zero meme token held by hook)
        uint256 sellAmt = aliceTokens / 2;
        vm.startPrank(alice);
        IERC20(memeToken).approve(address(router), sellAmt);
        uint256 hypeBack = router.swapExactIn(memeKey, false, sellAmt, 1, block.timestamp + 60);
        vm.stopPrank();
        assertGt(hypeBack, 0);
        assertEq(IERC20(memeToken).balanceOf(address(hook)), 0, "hook must not hold meme token");

        // 4. Keeper flushes meme vault -> swaps real HYPE -> wNVDAx on live Elysium V4 PoolManager!
        vm.prank(keeper);
        SentVault(payable(memeVaultAddr)).flush(1, 1);

        assertGt(IERC20(memeToken).balanceOf(DEAD), 0, "meme buyback-burn failed");
        assertGt(SentVault(payable(memeVaultAddr)).claimableCreator(creator), 0, "creator fee not unlocked");
        assertGt(IERC20(WNVDAX).balanceOf(memeVaultAddr), 0, "wNVDAx stock swap failed");

        // Creator immediately claims unlocked HYPE fees
        uint256 cBefore = creator.balance;
        vm.prank(creator);
        SentVault(payable(memeVaultAddr)).claimCreatorFees();
        assertGt(creator.balance, cBefore);

        // 5. Stream 1 hour -> Alice & Bob claim real wNVDAx stocks!
        vm.warp(block.timestamp + 3600);
        vm.prank(alice);
        SentVault(payable(memeVaultAddr)).claimDividends();
        vm.prank(bob);
        SentVault(payable(memeVaultAddr)).claimDividends();
        assertGt(IERC20(WNVDAX).balanceOf(alice), 0, "alice got 0 wNVDAx");
        assertGt(IERC20(WNVDAX).balanceOf(bob), 0, "bob got 0 wNVDAx");
        assertEq(SentVault(payable(memeVaultAddr)).pendingDividends(POOL_MANAGER), 0);
        assertEq(SentVault(payable(memeVaultAddr)).pendingDividends(DEAD), 0);

        // 6. ProtocolFeeVault collects 0.40% protocol fees -> 50% buys & burns real $SENT, 30% Marketing, 20% Treasury!
        pfv.collectAndAllocate(address(0));
        uint256 bbBuf = pfv.buybackBuffer(address(0));
        assertGt(bbBuf, 0);
        assertGt(pfv.marketingBalance(address(0)), 0);
        assertGt(pfv.treasuryBalance(address(0)), 0);

        uint256 deadBefore = IERC20(sentToken).balanceOf(DEAD);
        vm.prank(keeper);
        uint256 sentBurned = pfv.executeSentBuyback(address(0), bbBuf, 1);
        assertGt(sentBurned, 0);
        assertEq(IERC20(sentToken).balanceOf(DEAD) - deadBefore, sentBurned, "$SENT not burned to DEAD");
        // Verify zero leftover native HYPE stuck in SentRouter or SentFactory
        assertEq(address(router).balance, 0, "leftover HYPE in router");
        assertEq(address(factory).balance, 0, "leftover HYPE in factory");
    }

    function test_LaunchAndTrade_BothCurrencyOrders() external {
        if (block.chainid != 99901) return;

        // Find a salt for USDC quote where token < USDC (tokenIs0 = true) AND another where token > USDC (tokenIs0 = false)
        bytes32 saltToken0;
        bytes32 saltToken1;
        bool found0;
        bool found1;
        for (uint256 i = 1; i < 500 && !(found0 && found1); i++) {
            address pred = factory.predictTokenAddress(creator, bytes32(i), "Dual", "DUAL", false);
            if (!found0 && pred < USDC) { saltToken0 = bytes32(i); found0 = true; }
            if (!found1 && pred > USDC) { saltToken1 = bytes32(i); found1 = true; }
        }
        assertTrue(found0 && found1, "could not find both currency order salts");

        // Give Alice USDC via deal
        deal(USDC, alice, 20_000e6);

        bytes32[2] memory salts = [saltToken0, saltToken1];
        for (uint256 k = 0; k < 2; k++) {
            vm.prank(creator);
            (address tok,, bytes32 pid) = factory.launch(
                SentFactory.LaunchParams({
                    name: "Dual",
                    symbol: "DUAL",
                    metadataUri: "ipfs://dual",
                    quote: USDC,
                    salt: salts[k],
                    creatorFeePips: 10_000,
                    earlyBuyFeeStartPips: 0,
                    earlyBuyFeeWindow: 0,
                    creatorRecipients: new address[](0),
                    creatorSharesBps: new uint16[](0),
                    buybackBurnBps: 10_000,
                    holderBps: 0,
                    rewardToken: USDC,
                    devBuyQuoteAmount: 0,
                    devBuyMinTokensOut: 0
                })
            );

            PoolKey memory key = hook.getPoolKey(PoolId.wrap(pid));
            bool tokenIs0 = Currency.unwrap(key.currency0) == tok;
            assertEq(tokenIs0, k == 0);

            // Buy with 1,000 USDC
            vm.startPrank(alice);
            IERC20(USDC).approve(address(router), 1_000e6);
            uint256 outTok = router.swapExactIn(key, !tokenIs0, 1_000e6, 1, block.timestamp + 60);
            assertGt(outTok, 0, "buy failed");

            // Sell half back for USDC
            IERC20(tok).approve(address(router), outTok / 2);
            uint256 outUsdc = router.swapExactIn(key, tokenIs0, outTok / 2, 1, block.timestamp + 60);
            assertGt(outUsdc, 0, "sell failed");
            vm.stopPrank();
        }
    }

    function test_ZeroTaxWithAntiSniper_AndExemptions() external {
        if (block.chainid != 99901) return;

        // 0% base creator tax + 90% anti-sniper (600s) + Dev Buy 1 HYPE
        vm.prank(creator);
        (address tok, address vaultAddr, bytes32 pid) = factory.launch{value: 1 ether}(
            SentFactory.LaunchParams({
                name: "SniperTrap",
                symbol: "TRAP",
                metadataUri: "ipfs://trap",
                quote: address(0),
                salt: bytes32(uint256(77)),
                creatorFeePips: 0,
                earlyBuyFeeStartPips: 900_000,
                earlyBuyFeeWindow: 600,
                creatorRecipients: new address[](0),
                creatorSharesBps: new uint16[](0),
                buybackBurnBps: 0,
                holderBps: 0,
                rewardToken: address(0),
                devBuyQuoteAmount: 1 ether,
                devBuyMinTokensOut: 1
            })
        );
        // Vault MUST still be cloned (defaulting to 100% Buyback+Burn)
        assertTrue(vaultAddr != address(0));
        assertEq(SentVault(payable(vaultAddr)).buybackBurnBps(), 10_000);

        // Dev Buy must have paid ONLY 0.40% protocol fee (0.004 HYPE) and 0 vault fee!
        assertEq(hook.pendingProtocolFees(address(0)), 0.004 ether);
        assertEq(hook.pendingVaultFees(PoolId.wrap(pid)), 0);

        // Immediate sniper buy at t=0 pays ~90% surcharge into SentVault!
        PoolKey memory key = hook.getPoolKey(PoolId.wrap(pid));
        vm.prank(alice);
        router.swapExactIn{value: 10 ether}(key, true, 10 ether, 1, block.timestamp + 60);
        uint256 sniperVaultFee = hook.pendingVaultFees(PoolId.wrap(pid));
        assertGt(sniperVaultFee, 8.9 ether, "sniper fee not captured");

        // Vault buyback-burn swap MUST be exempt from both 90% sniper fee and 0.40% protocol fee!
        uint256 protoBefore = hook.pendingProtocolFees(address(0));
        vm.prank(keeper);
        SentVault(payable(vaultAddr)).flush(1, 0);
        assertEq(hook.pendingProtocolFees(address(0)), protoBefore, "vault buyback was charged protocol fee");
        assertEq(hook.pendingVaultFees(PoolId.wrap(pid)), 0, "vault buyback self-taxed");
        assertGt(IERC20(tok).balanceOf(DEAD), 0);
    }

    function test_PermanentLpLock_AndCreatorFeeCanOnlyLowerAndLock() external {
        if (block.chainid != 99901) return;

        vm.prank(creator);
        (,, bytes32 pid) = factory.launch(
            SentFactory.LaunchParams({
                name: "LockedLP",
                symbol: "LOCK",
                metadataUri: "ipfs://lock",
                quote: address(0),
                salt: bytes32(uint256(88)),
                creatorFeePips: 50_000,
                earlyBuyFeeStartPips: 0,
                earlyBuyFeeWindow: 0,
                creatorRecipients: new address[](0),
                creatorSharesBps: new uint16[](0),
                buybackBurnBps: 10_000,
                holderBps: 0,
                rewardToken: address(0),
                devBuyQuoteAmount: 0,
                devBuyMinTokensOut: 0
            })
        );
        PoolKey memory key = hook.getPoolKey(PoolId.wrap(pid));

        // Third-party addLiquidity MUST revert
        ThirdPartyLPHelper helper = new ThirdPartyLPHelper(POOL_MANAGER);
        vm.expectRevert();
        helper.tryAdd(key, ModifyLiquidityParams({tickLower: -200, tickUpper: 200, liquidityDelta: 1e12, salt: 0}));

        // Creator can lower fee, CANNOT raise it, and after lockFee CANNOT change it
        vm.startPrank(creator);
        hook.lowerCreatorFee(PoolId.wrap(pid), 20_000);
        vm.expectRevert(SentHook.FeeCannotIncrease.selector);
        hook.lowerCreatorFee(PoolId.wrap(pid), 30_000);
        hook.lockCreatorFee(PoolId.wrap(pid));
        vm.expectRevert(SentHook.FeeAlreadyLocked.selector);
        hook.lowerCreatorFee(PoolId.wrap(pid), 10_000);
        vm.stopPrank();
    }
}
