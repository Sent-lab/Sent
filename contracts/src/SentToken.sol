// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {ISentVault} from "./interfaces/ISentVault.sol";

/// @notice Standard 1B-supply ERC-20 launched by SentFactory with zero transfer tax.
///         When `dividendVault != address(0)`, transfers notify the on-chain streaming dividend tracker.
contract SentToken is ERC20, ERC20Permit {
    uint256 public constant TOTAL_SUPPLY = 1_000_000_000 ether;

    address public immutable dividendVault;

    constructor(string memory name_, string memory symbol_, address initialHolder, address dividendVault_)
        ERC20(name_, symbol_)
        ERC20Permit(name_)
    {
        dividendVault = dividendVault_;
        _mint(initialHolder, TOTAL_SUPPLY);
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (dividendVault != address(0) && value > 0) {
            ISentVault(dividendVault).onTokenTransfer(from, to, value);
        }
    }
}
