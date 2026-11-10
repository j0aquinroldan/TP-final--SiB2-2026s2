// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title EnergyMarket
/// @notice Mercado P2P: se vende EnergyToken (kWh) a cambio de ETH. Los tokens quedan en escrow.
contract EnergyMarket is ReentrancyGuard {
    struct Listing {
        address seller;
        uint256 amount;      // kWh restantes
        uint256 pricePerKwh; // en wei
    }

    IERC20 public immutable energyToken;
    uint256 public nextListingId;
    mapping(uint256 => Listing) public listings;

    event Listed(uint256 indexed id, address indexed seller, uint256 amount, uint256 pricePerKwh);
    event Purchased(uint256 indexed id, address indexed buyer, uint256 amount, uint256 totalPaid);
    event Cancelled(uint256 indexed id, uint256 amountReturned);

    constructor(address energyToken_) {
        require(energyToken_ != address(0), "Token is zero address");
        energyToken = IERC20(energyToken_);
    }

    /// @dev El vendedor debe haber hecho approve(market, amount) en EnergyToken antes.
    function createListing(uint256 amount, uint256 pricePerKwh) external returns (uint256 id) {
        require(amount > 0, "Amount is zero");
        require(pricePerKwh > 0, "Price is zero");

        id = nextListingId++;
        listings[id] = Listing(msg.sender, amount, pricePerKwh);

        require(energyToken.transferFrom(msg.sender, address(this), amount), "Escrow failed");
        emit Listed(id, msg.sender, amount, pricePerKwh);
    }

    function buy(uint256 id, uint256 amount) external payable nonReentrant {
        Listing storage l = listings[id];
        require(l.seller != address(0), "Listing not found");
        require(amount > 0 && amount <= l.amount, "Invalid amount");

        uint256 cost = amount * l.pricePerKwh;
        require(msg.value == cost, "Incorrect ETH sent");

        l.amount -= amount;
        address seller = l.seller;

        require(energyToken.transfer(msg.sender, amount), "Token transfer failed");
        (bool ok, ) = seller.call{value: cost}("");
        require(ok, "Payment failed");

        emit Purchased(id, msg.sender, amount, cost);
    }

    function cancelListing(uint256 id) external nonReentrant {
        Listing storage l = listings[id];
        require(l.seller == msg.sender, "Not the seller");
        uint256 remaining = l.amount;
        require(remaining > 0, "Nothing to cancel");

        l.amount = 0;
        require(energyToken.transfer(msg.sender, remaining), "Refund failed");
        emit Cancelled(id, remaining);
    }
}
