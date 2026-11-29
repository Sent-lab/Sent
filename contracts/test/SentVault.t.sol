// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {
    Currency,
    PoolKey,
    SwapParams,
    BalanceDelta,
    toBalanceDelta,
    IUnlockCallback
} from "../src/interfaces/IUniswapV4.sol";
import {RouteConfig} from "../src/interfaces/ISentVault.sol";
import {SentToken} from "../src/SentToken.sol";
import {SentVault} from "../src/SentVault.sol";

contract MockERC20 is ERC20 {
    constructor(string memory n, string memory s) ERC20(n, s) {}
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract RevertingReceiver {
    receive() external payable {
        revert("no eth");
    }
}

contract MockPoolManager {
    // Simple 1:1 mock swapper for unit tests (real V4 PoolManager is tested in SentForkE2E.t.sol)
    mapping(address => uint256) public rateNum; // output per 1e18 input
    uint256 public constant RATE_DEN = 1e18;

    receive() external payable {}

    function setRate(address tokenOut, uint256 num) external {
        rateNum[tokenOut] = num;
    }

    function unlock(bytes calldata data) external returns (bytes memory) {
        return IUnlockCallback(msg.sender).unlockCallback(data);
    }

    function swap(PoolKey memory key, SwapParams memory params, bytes calldata) external view returns (BalanceDelta) {
        require(params.amountSpecified < 0, "exactIn only");
        uint256 amtIn = uint256(-params.amountSpecified);
        address c0 = Currency.unwrap(key.currency0);
        address c1 = Currency.unwrap(key.currency1);
        address outToken = params.zeroForOne ? c1 : c0;
        uint256 r = rateNum[outToken];
        uint256 amtOut = r == 0 ? amtIn : (amtIn * r) / RATE_DEN;

        if (params.zeroForOne) {
            return toBalanceDelta(-int128(int256(amtIn)), int128(int256(amtOut)));
        } else {
            return toBalanceDelta(int128(int256(amtOut)), -int128(int256(amtIn)));
        }
    }

    function take(Currency currency, address to, uint256 amount) external {
        address addr = Currency.unwrap(currency);
        if (addr == address(0)) {
            (bool ok,) = to.call{value: amount}("");
            require(ok, "eth take fail");
        } else {
            require(ERC20(addr).transfer(to, amount), "erc20 take fail");
        }
    }

    function sync(Currency) external {}

    function settle() external payable returns (uint256) {
        return msg.value;
    }
}

contract MockHookSettlement {
    mapping(bytes32 => uint256) public pending;
    mapping(bytes32 => address) public quoteOf;
    mapping(bytes32 => address) public poolCreator;

    receive() external payable {}

    function setCreator(bytes32 poolId, address c) external {
        poolCreator[poolId] = c;
    }

    function credit(bytes32 poolId, address quote, uint256 amount) external payable {
        quoteOf[poolId] = quote;
        pending[poolId] += amount;
    }

    function claimVaultFees(bytes32 poolId) external returns (uint256 amt) {
        amt = pending[poolId];
        pending[poolId] = 0;
        address q = quoteOf[poolId];
        if (amt > 0) {
            if (q == address(0)) {
                (bool ok,) = msg.sender.call{value: amt}("");
                require(ok, "send fail");
            } else {
                require(ERC20(q).transfer(msg.sender, amt), "erc20 send fail");
            }
        }
    }
}

contract MockFactoryConfig {
    address public owner;
    address public keeper;
    address public permissionlessSwapper;
    mapping(address => uint256) public maxSwapChunk;
    mapping(address => mapping(address => RouteConfig)) internal routes;

    constructor(address _owner, address _keeper) {
        owner = _owner;
        keeper = _keeper;
    }

    function setPermissionlessSwapper(address s) external {
        permissionlessSwapper = s;
    }

    function setMaxSwapChunk(address q, uint256 cap) external {
        maxSwapChunk[q] = cap;
    }

    function setRoute(address q, address r, RouteConfig memory cfg) external {
        routes[q][r] = cfg;
    }

    function getRewardRoute(address q, address r) external view returns (RouteConfig memory) {
        return routes[q][r];
    }
}

contract SentVaultTest is Test {
    address constant DEAD = 0x000000000000000000000000000000000000dEaD;

    MockPoolManager pm;
    MockHookSettlement hook;
    MockFactoryConfig factory;
    MockERC20 wNVDAx;
    SentVault impl;

    address owner = address(0xA11CE);
    address keeper = address(0xBEEF);
    address creator = address(0xC0FFEE);
    address router = address(0x7007);
    address alice = address(0x1111);
    address bob = address(0x2222);
    address attacker = address(0x6666);

    function setUp() external {
        pm = new MockPoolManager();
        hook = new MockHookSettlement();
        factory = new MockFactoryConfig(owner, keeper);
        wNVDAx = new MockERC20("Wrapped NVDA xStock", "wNVDAx");
        impl = new SentVault();

        // Fund mock pool manager with wNVDAx for stock dividend swaps (1 HYPE -> 0.5 wNVDAx)
        wNVDAx.mint(address(pm), 100_000 ether);
        pm.setRate(address(wNVDAx), 0.5 ether);

        PoolKey memory stockKey = PoolKey({
            currency0: Currency.wrap(address(0)),
            currency1: Currency.wrap(address(wNVDAx)),
            fee: 3000,
            tickSpacing: 60,
            hooks: address(0)
        });
        factory.setRoute(address(0), address(wNVDAx), RouteConfig({
            enabled: true,
            hop1: stockKey,
            hasHop2: false,
            hop2: stockKey
        }));

        vm.deal(address(this), 1_000 ether);
        vm.deal(address(pm), 1_000 ether);
    }

    function _deployPair(
        address[] memory recipients,
        uint16[] memory sharesBps,
        uint16 buybackBps,
        uint16 holderBps,
        address rewardToken
    ) internal returns (SentToken token, SentVault vault, bytes32 poolId) {
        vault = SentVault(payable(Clones.clone(address(impl))));
        token = new SentToken("Test Meme", "TMEME", address(pm), holderBps > 0 ? address(vault) : address(0));
        pm.setRate(address(token), 1_000 ether); // 1 HYPE -> 1000 TMEME

        PoolKey memory tokenKey = PoolKey({
            currency0: Currency.wrap(address(0)),
            currency1: Currency.wrap(address(token)),
            fee: 0,
            tickSpacing: 200,
            hooks: address(hook)
        });
        poolId = keccak256(abi.encode(tokenKey));
        hook.setCreator(poolId, creator);

        vault.initialize(SentVault.VaultInitParams({
            poolManager: address(pm),
            hook: address(hook),
            factory: address(factory),
            router: router,
            token: address(token),
            quote: address(0),
            rewardToken: rewardToken,
            creator: creator,
            poolId: poolId,
            tokenPoolKey: tokenKey,
            tokenIs0: false,
            creatorRecipients: recipients,
            creatorSharesBps: sharesBps,
            buybackBurnBps: buybackBps,
            holderBps: holderBps
        }));
    }

    function test_SplitMath_CreatorBuybackDividends() external {
        address[] memory rec = new address[](1);
        rec[0] = creator;
        uint16[] memory bps = new uint16[](1);
        bps[0] = 3000; // 30% creator, 20% buyback+burn, 50% wNVDAx dividends

        (SentToken token, SentVault vault, bytes32 poolId) = _deployPair(rec, bps, 2000, 5000, address(wNVDAx));

        // Alice buys 100M tokens (10% supply) from PoolManager
        vm.prank(address(pm));
        token.transfer(alice, 100_000_000 ether);
        assertEq(vault.eligibleSupply(), 100_000_000 ether);

        // Credit 10 HYPE in fees to hook
        hook.credit{value: 10 ether}(poolId, address(0), 10 ether);

        vm.prank(keeper);
        vault.flush(1_000 ether, 2 ether);

        // Creator gets 3 HYPE immediately claimable (unlocked from block 1)
        assertEq(vault.claimableCreator(creator), 3 ether);
        uint256 creatorBefore = creator.balance;
        vm.prank(creator);
        vault.claimCreatorFees();
        assertEq(creator.balance - creatorBefore, 3 ether);

        // Buyback & burn: 2 HYPE * 1000 TMEME/HYPE = 2000 TMEME burned to DEAD
        assertEq(token.balanceOf(DEAD), 2_000 ether);
        assertEq(vault.totalTokensBurned(), 2_000 ether);
        // DEAD balance must NOT count in eligibleSupply
        assertEq(vault.eligibleSupply(), 100_000_000 ether);

        // Dividends: 5 HYPE * 0.5 wNVDAx/HYPE = 2.5 wNVDAx streaming over 3600s
        assertEq(vault.pendingDividends(alice), 0); // instant block 0 = 0 (anti flash snipe)
        vm.warp(block.timestamp + 3600);
        uint256 pend = vault.pendingDividends(alice);
        assertApproxEqAbs(pend, 2.5 ether, 1e6);

        vm.prank(alice);
        vault.claimDividends();
        assertApproxEqAbs(wNVDAx.balanceOf(alice), 2.5 ether, 1e6);
        assertEq(vault.pendingDividends(alice), 0);
    }

    function test_StreamingDividends_KillsFlashBuySniping() external {
        address[] memory rec = new address[](0);
        uint16[] memory bps = new uint16[](0);
        (SentToken token, SentVault vault, bytes32 poolId) = _deployPair(rec, bps, 0, 10_000, address(wNVDAx));

        // Alice holds 10M tokens
        vm.prank(address(pm));
        token.transfer(alice, 10_000_000 ether);

        // Big 20 HYPE fee arrives (= 10 wNVDAx)
        hook.credit{value: 20 ether}(poolId, address(0), 20 ether);
        vm.prank(keeper);
        vault.flush(0, 9 ether);

        // Attacker flash-buys 90M tokens (90% of circulating!) in SAME block, tries to claim, sells back
        vm.prank(address(pm));
        token.transfer(attacker, 90_000_000 ether);
        assertEq(vault.pendingDividends(attacker), 0, "flash buyer sniped dividends");
        vm.prank(attacker);
        token.transfer(address(pm), 90_000_000 ether);

        // Advance full hour: Alice still receives 100% of the 10 wNVDAx stream
        vm.warp(block.timestamp + 3600);
        assertApproxEqAbs(vault.pendingDividends(alice), 10 ether, 1e6);
        assertEq(vault.pendingDividends(attacker), 0);
    }

    function test_FlushWithZeroEligibleSupply_BuffersAndDistributesLater() external {
        address[] memory rec = new address[](0);
        uint16[] memory bps = new uint16[](0);
        (SentToken token, SentVault vault, bytes32 poolId) = _deployPair(rec, bps, 0, 10_000, address(0));

        // eligibleSupply == 0 (100% still in PoolManager)
        assertEq(vault.eligibleSupply(), 0);
        hook.credit{value: 4 ether}(poolId, address(0), 4 ether);

        // Non-swap vault (quote == rewardToken == HYPE, buyback == 0) is permissionless and MUST NOT revert
        vault.flush(0, 0);
        assertEq(vault.unallocatedDividends(), 4 ether);

        // Now Alice buys tokens; next flush (even with 0 new hook fees) activates buffered stream
        vm.prank(address(pm));
        token.transfer(alice, 1_000 ether);
        vault.flush(0, 0);
        assertEq(vault.unallocatedDividends(), 0);

        vm.warp(block.timestamp + 3600);
        assertApproxEqAbs(vault.pendingDividends(alice), 4 ether, 1e6);
    }

    function test_RevertingCreatorRecipient_DoesNotBlockFlushOrClaims() external {
        RevertingReceiver bad = new RevertingReceiver();
        address[] memory rec = new address[](2);
        rec[0] = address(bad);
        rec[1] = bob;
        uint16[] memory bps = new uint16[](2);
        bps[0] = 5000;
        bps[1] = 5000;

        (, SentVault vault, bytes32 poolId) = _deployPair(rec, bps, 0, 0, address(0));

        hook.credit{value: 6 ether}(poolId, address(0), 6 ether);
        // Must succeed even though recipient[0] reverts on receive()
        vault.flush(0, 0);

        assertEq(vault.claimableCreator(address(bad)), 3 ether);
        assertEq(vault.claimableCreator(bob), 3 ether);

        uint256 bobBefore = bob.balance;
        vm.prank(bob);
        vault.claimCreatorFees();
        assertEq(bob.balance - bobBefore, 3 ether);
    }

    function test_AccessControl_RoleGatedSwapsVsPermissionlessNoSwap() external {
        address[] memory rec = new address[](0);
        uint16[] memory bps = new uint16[](0);
        (, SentVault swapVault, bytes32 poolId) = _deployPair(rec, bps, 5000, 5000, address(wNVDAx));

        hook.credit{value: 2 ether}(poolId, address(0), 2 ether);

        // Random attacker cannot call flush on a swap vault
        vm.prank(attacker);
        vm.expectRevert(SentVault.UnauthorizedFlush.selector);
        swapVault.flush(0, 0);

        // Setting v2.1 permissionlessSwapper allows that contract to flush
        factory.setPermissionlessSwapper(attacker);
        factory.setMaxSwapChunk(address(0), 1 ether);
        vm.prank(attacker);
        swapVault.flush(0, 0);
        // Only 1 HYPE processed (0.5 HYPE buyback -> 500 TMEME), remaining 1 HYPE buffered cleanly
        assertEq(swapVault.totalTokensBurned(), 500 ether);
        assertEq(swapVault.pendingQuoteBuffer(), 1 ether);
    }

    function testFuzz_DividendConservation(uint64 amt1, uint64 amt2, uint32 dt1, uint32 dt2) external {
        uint256 r1 = bound(amt1, 0.01 ether, 20 ether);
        uint256 r2 = bound(amt2, 0.01 ether, 20 ether);
        uint256 w1 = bound(dt1, 1, 7200);
        uint256 w2 = bound(dt2, 1, 7200);

        address[] memory rec = new address[](0);
        uint16[] memory bps = new uint16[](0);
        (SentToken token, SentVault vault, bytes32 poolId) = _deployPair(rec, bps, 0, 10_000, address(0));

        vm.startPrank(address(pm));
        token.transfer(alice, 40_000_000 ether);
        token.transfer(bob, 60_000_000 ether);
        vm.stopPrank();

        hook.credit{value: r1}(poolId, address(0), r1);
        vault.flush(0, 0);
        vm.warp(block.timestamp + w1);

        // Alice transfers half to Bob mid-stream
        vm.prank(alice);
        token.transfer(bob, 20_000_000 ether);

        hook.credit{value: r2}(poolId, address(0), r2);
        vault.flush(0, 0);
        vm.warp(block.timestamp + w2 + 3600);

        uint256 aBefore = alice.balance;
        uint256 bBefore = bob.balance;
        vm.prank(alice);
        vault.claimDividends();
        vm.prank(bob);
        vault.claimDividends();

        uint256 totalPaid = (alice.balance - aBefore) + (bob.balance - bBefore);
        assertLe(totalPaid, r1 + r2, "overdrew dividends");
        assertApproxEqAbs(totalPaid, r1 + r2, 1e9, "lost dividends");
    }
}
