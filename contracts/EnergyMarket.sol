// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title EnergyMarket
/// @notice Mercado P2P: se vende EnergyToken (kWh) a cambio de CCREDIT. Los kWh quedan en escrow.
contract EnergyMarket is ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Listing {
        address seller;
        uint256 amount;      // kWh restantes
        uint256 pricePerKwh; // en unidades base de CCREDIT (18 decimales): 1 CCREDIT = 1e18
    }

    IERC20 public immutable energyToken;
    IERC20 public immutable paymentToken; // CommunityCredit (CCREDIT)
    uint256 public nextListingId;
    mapping(uint256 => Listing) public listings;

    event Listed(uint256 indexed id, address indexed seller, uint256 amount, uint256 pricePerKwh);
    event Purchased(uint256 indexed id, address indexed buyer, uint256 amount, uint256 totalPaid);
    event Cancelled(uint256 indexed id, uint256 amountReturned);

    constructor(address energyToken_, address paymentToken_) {
        require(energyToken_ != address(0), "Token is zero address");
        require(paymentToken_ != address(0), "Payment token is zero address");
        energyToken = IERC20(energyToken_);
        paymentToken = IERC20(paymentToken_);
    }

    /// @dev El vendedor debe haber hecho approve(market, amount) en EnergyToken.
    function createListing(uint256 amount, uint256 pricePerKwh) external nonReentrant returns (uint256 id) {
        require(amount > 0, "Amount is zero");
        require(pricePerKwh > 0, "Price is zero");

        id = nextListingId++;
        listings[id] = Listing(msg.sender, amount, pricePerKwh);

        energyToken.safeTransferFrom(msg.sender, address(this), amount);
        emit Listed(id, msg.sender, amount, pricePerKwh);
    }

    /// @dev El comprador debe haber hecho approve(market, cost) en CCREDIT.
    function buy(uint256 id, uint256 amount) external nonReentrant {
        Listing storage l = listings[id];
        address seller = l.seller;
        require(seller != address(0), "Listing not found");
        require(amount > 0 && amount <= l.amount, "Invalid amount");

        uint256 cost = amount * l.pricePerKwh;
        l.amount -= amount;

        // CCREDIT va directo comprador -> vendedor; el market no custodia dinero
        paymentToken.safeTransferFrom(msg.sender, seller, cost);
        energyToken.safeTransfer(msg.sender, amount);

        emit Purchased(id, msg.sender, amount, cost);
    }

    function cancelListing(uint256 id) external nonReentrant {
        Listing storage l = listings[id];
        require(l.seller == msg.sender, "Not the seller");
        uint256 remaining = l.amount;
        require(remaining > 0, "Nothing to cancel");

        l.amount = 0;
        energyToken.safeTransfer(msg.sender, remaining);
        emit Cancelled(id, remaining);
    }
}