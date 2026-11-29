// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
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
import {ProtocolFeeVault} from "../src/ProtocolFeeVault.sol";

contract MockToken is ERC20 {
    constructor(string memory n, string memory s) ERC20(n, s) {}
    function mint(address to, uint256 amt) external {
        _mint(to, amt);
    }
}

contract MockProtocolHook {
    mapping(address => uint256) public pending;
    receive() external payable {}

    function credit(address quote, uint256 amount) external payable {
        pending[quote] += amount;
    }

    function collectProtocol(address quote) external returns (uint256 amt) {
        amt = pending[quote];
        pending[quote] = 0;
        if (amt > 0) {
            if (quote == address(0)) {
                (bool ok,) = msg.sender.call{value: amt}("");
                require(ok, "eth fail");
            } else {
                require(ERC20(quote).transfer(msg.sender, amt), "erc20 fail");
            }
        }
    }
}

contract MockPM {
    mapping(address => uint256) public rate;
    receive() external payable {}

    function setRate(address outToken, uint256 r) external {
        rate[outToken] = r;
    }

    function unlock(bytes calldata data) external returns (bytes memory) {
        return IUnlockCallback(msg.sender).unlockCallback(data);
    }

    function swap(PoolKey memory key, SwapParams memory params, bytes calldata) external view returns (BalanceDelta) {
        uint256 amtIn = uint256(-params.amountSpecified);
        address outToken = params.zeroForOne ? Currency.unwrap(key.currency1) : Currency.unwrap(key.currency0);
        uint256 r = rate[outToken];
        uint256 amtOut = r == 0 ? amtIn : (amtIn * r) / 1e18;
        return params.zeroForOne
            ? toBalanceDelta(-int128(int256(amtIn)), int128(int256(amtOut)))
            : toBalanceDelta(int128(int256(amtOut)), -int128(int256(amtIn)));
    }

    function take(Currency c, address to, uint256 amt) external {
        address a = Currency.unwrap(c);
        if (a == address(0)) {
            (bool ok,) = to.call{value: amt}("");
            require(ok, "eth take");
        } else {
            require(ERC20(a).transfer(to, amt), "erc20 take");
        }
    }

    function sync(Currency) external {}
    function settle() external payable returns (uint256) {
        return msg.value;
    }
}

contract MockRouteFactory {
    mapping(address => mapping(address => RouteConfig)) internal routes;
    mapping(address => uint256) public maxSwapChunk;

    function setMaxSwapChunk(address q, uint256 cap) external {
        maxSwapChunk[q] = cap;
    }

    function setRoute(address q, address t, RouteConfig memory r) external {
        routes[q][t] = r;
    }

    function getRewardRoute(address q, address t) external view returns (RouteConfig memory) {
        return routes[q][t];
    }
}

contract ProtocolFeeVaultTest is Test {
    address constant DEAD = 0x000000000000000000000000000000000000dEaD;

    MockPM pm;
    MockProtocolHook hook;
    MockRouteFactory factory;
    MockToken sentToken;
    MockToken usdc;
    ProtocolFeeVault pfv;

    address owner = address(0xA11CE);
    address keeper = address(0xBEEF);
    address marketing = address(0x3333);
    address treasury = address(0x4444);
    address attacker = address(0x6666);

    function setUp() external {
        pm = new MockPM();
        hook = new MockProtocolHook();
        factory = new MockRouteFactory();
        sentToken = new MockToken("SENT Official", "SENT");
        usdc = new MockToken("USD Coin", "USDC");

        vm.prank(owner);
        pfv = new ProtocolFeeVault(address(pm), owner);

        vm.prank(owner);
        pfv.setCoreAddresses(address(hook), address(factory), keeper);

        sentToken.mint(address(pm), 100_000_000 ether);
        pm.setRate(address(sentToken), 500 ether); // 1 HYPE -> 500 SENT
        vm.deal(address(pm), 1_000 ether);
        vm.deal(address(this), 1_000 ether);
    }

    function test_DefaultSplit_50_30_20() external {
        assertEq(pfv.buybackBps(), 5000);
        assertEq(pfv.marketingBps(), 3000);
        assertEq(pfv.treasuryBps(), 2000);

        hook.credit{value: 10 ether}(address(0), 10 ether);
        pfv.collectAndAllocate(address(0));

        assertEq(pfv.buybackBuffer(address(0)), 5 ether);
        assertEq(pfv.marketingBalance(address(0)), 3 ether);
        assertEq(pfv.treasuryBalance(address(0)), 2 ether);
    }

    function test_PreSentBuffer_AccumulatesAndExecutesAfterSetSentPool() external {
        hook.credit{value: 10 ether}(address(0), 10 ether);
        pfv.collectAndAllocate(address(0));

        // Before $SENT pool is configured, executeSentBuyback reverts cleanly while funds stay safe
        vm.prank(keeper);
        vm.expectRevert(ProtocolFeeVault.SentPoolNotSet.selector);
        pfv.executeSentBuyback(address(0), 5 ether, 1);

        // Configure $SENT pool (HYPE / $SENT)
        PoolKey memory sentKey = PoolKey({
            currency0: Currency.wrap(address(0)),
            currency1: Currency.wrap(address(sentToken)),
            fee: 0,
            tickSpacing: 200,
            hooks: address(hook)
        });
        vm.prank(owner);
        pfv.setSentTokenAndPool(address(sentToken), sentKey, false);

        vm.prank(keeper);
        pfv.executeSentBuyback(address(0), 5 ether, 2_000 ether);

        assertEq(sentToken.balanceOf(DEAD), 2_500 ether);
        assertEq(pfv.totalSentBurned(), 2_500 ether);
        assertEq(pfv.buybackBuffer(address(0)), 0);
    }

    function test_ExecuteSentBuyback_RoleGatedAndSupportsV21Swapper() external {
        PoolKey memory sentKey = PoolKey({
            currency0: Currency.wrap(address(0)),
            currency1: Currency.wrap(address(sentToken)),
            fee: 0,
            tickSpacing: 200,
            hooks: address(hook)
        });
        vm.prank(owner);
        pfv.setSentTokenAndPool(address(sentToken), sentKey, false);

        hook.credit{value: 4 ether}(address(0), 4 ether);
        pfv.collectAndAllocate(address(0));

        vm.prank(attacker);
        vm.expectRevert(ProtocolFeeVault.UnauthorizedBuyback.selector);
        pfv.executeSentBuyback(address(0), 2 ether, 0);

        vm.prank(owner);
        pfv.setPermissionlessSwapper(attacker);

        vm.prank(attacker);
        pfv.executeSentBuyback(address(0), 2 ether, 900 ether);
        assertEq(sentToken.balanceOf(DEAD), 1_000 ether);
    }

    function test_SetSplitBps_RevertsIfSumNot10000() external {
        vm.prank(owner);
        vm.expectRevert(ProtocolFeeVault.InvalidSplit.selector);
        pfv.setSplitBps(6000, 3000, 2000);

        vm.prank(owner);
        pfv.setSplitBps(6000, 2500, 1500);
        assertEq(pfv.buybackBps(), 6000);
        assertEq(pfv.marketingBps(), 2500);
        assertEq(pfv.treasuryBps(), 1500);
    }

    function test_WithdrawMarketingAndTreasury_OnlyOwner() external {
        hook.credit{value: 10 ether}(address(0), 10 ether);
        pfv.collectAndAllocate(address(0));

        vm.prank(attacker);
        vm.expectRevert();
        pfv.withdrawMarketing(address(0), attacker, 1 ether);

        uint256 mBefore = marketing.balance;
        uint256 tBefore = treasury.balance;
        vm.startPrank(owner);
        pfv.withdrawMarketing(address(0), marketing, 3 ether);
        pfv.withdrawTreasury(address(0), treasury, 2 ether);
        vm.stopPrank();

        assertEq(marketing.balance - mBefore, 3 ether);
        assertEq(treasury.balance - tBefore, 2 ether);
        assertEq(pfv.marketingBalance(address(0)), 0);
        assertEq(pfv.treasuryBalance(address(0)), 0);
    }
}
