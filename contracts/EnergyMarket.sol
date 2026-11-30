// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IVerifier} from "./interfaces/IVerifier.sol";

/// @notice Lecturas de EnergyToken que el mercado usa para registrar la procedencia de la energía.
/// @dev Se declara acá (y no se importa EnergyToken) para no acoplar el mercado a la implementación:
///      cualquier token que exponga estas tres lecturas sirve.
interface IEnergyTokenInfo {
    function verifier() external view returns (address);
    function generator() external view returns (address);
    function totalGenerated(address producer) external view returns (uint256);
}

/// @title EnergyMarket
/// @notice Mercado P2P: se vende EnergyToken (kWh) a cambio de CCREDIT. Los kWh quedan en escrow.
/// @dev La trazabilidad vive en el storage, no en los eventos: `listings` y `trades` se pueden leer
///      desde el explorador sin indexar logs. Es el mismo criterio que `GreenCertificate.certificates`
///      y `SolarGenerationMock.milestoneHistory`. Los eventos son un espejo del alta, no la fuente
///      de verdad.
contract EnergyMarket is ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Estado de una oferta. `Sold` es "se vendió todo"; `Cancelled` es retiro del vendedor.
    /// @dev Antes ambos casos quedaban como `amount == 0` y eran indistinguibles.
    enum ListingStatus { Active, Sold, Cancelled }

    struct Listing {
        // --- slot empaquetado (20 + 1 + 1 bytes) ---
        address seller;
        ListingStatus status;
        /// @notice Si el vendedor era productor certificado en el momento de publicar.
        bool sellerCertified;
        // --- cantidades ---
        uint256 amount;        // kWh restantes
        uint256 initialAmount; // kWh originales: no se pisa con las compras
        uint256 pricePerKwh;   // unidades base de CCREDIT (18 decimales)
        // --- slot empaquetado (8 + 8 + 8 bytes) ---
        uint64 createdAt;
        uint64 closedAt;  // 0 mientras siga Active
        uint64 tradeCount;
        // --- procedencia ---
        address generatorAtList;       // generador vigente del token al publicar
        uint256 sellerGeneratedAtList; // EnergyToken.totalGenerated(seller) al publicar
    }

    /// @notice Una compra concreta. Queda autocontenida a propósito (repite `seller` y el precio)
    ///         para que leer `trades(id)` en el explorador alcance para reconstruir la operación.
    struct Trade {
        uint256 listingId;
        address seller;
        uint64 timestamp;
        address buyer;
        uint256 amount;      // kWh
        uint256 pricePerKwh; // precio congelado al momento de la compra
        uint256 totalPaid;   // CCREDIT efectivamente transferidos
    }

    /// @notice Traza de una oferta: lo guardado más los derivados que el frontend necesita.
    struct ListingTrace {
        address seller;
        ListingStatus status;
        bool sellerCertified;
        uint256 initialAmount;
        uint256 remainingAmount;
        uint256 soldAmount;
        uint256 pricePerKwh;
        uint256 createdAt;
        uint256 closedAt;
        uint256 durationSeconds;
        uint256 tradeCount;
        address generatorAtList;
        uint256 sellerGeneratedAtList;
    }

    IERC20 public immutable energyToken;
    IERC20 public immutable paymentToken; // CommunityCredit (CCREDIT)

    uint256 public nextListingId;
    mapping(uint256 => Listing) public listings;

    uint256 public nextTradeId;
    mapping(uint256 => Trade) public trades;

    // Índices: evitan que el frontend tenga que barrer todo el historial para armar "mis operaciones".
    mapping(address => uint256[]) private _tradesBySeller;
    mapping(address => uint256[]) private _tradesByBuyer;
    mapping(uint256 => uint256[]) private _tradesByListing;
    mapping(address => uint256[]) private _listingsBySeller;

    // Acumulados por usuario, en la línea de `totalDripped` / `dripCount` del generador.
    mapping(address => uint256) public kwhSold;
    mapping(address => uint256) public kwhBought;
    mapping(address => uint256) public creditsEarned;
    mapping(address => uint256) public creditsSpent;

    uint256 public totalKwhTraded;
    uint256 public totalCreditsTraded;

    event Listed(
        uint256 indexed id,
        address indexed seller,
        uint256 amount,
        uint256 pricePerKwh,
        uint256 createdAt,
        bool sellerCertified,
        address generatorAtList
    );
    event Purchased(
        uint256 indexed tradeId,
        uint256 indexed listingId,
        address indexed buyer,
        address seller,
        uint256 amount,
        uint256 pricePerKwh,
        uint256 totalPaid,
        uint256 timestamp
    );
    event Cancelled(uint256 indexed id, address indexed seller, uint256 amountReturned, uint256 closedAt);
    event ListingClosed(uint256 indexed id, ListingStatus status, uint256 closedAt);

    constructor(address energyToken_, address paymentToken_) {
        require(energyToken_ != address(0), "Token is zero address");
        require(paymentToken_ != address(0), "Payment token is zero address");
        energyToken = IERC20(energyToken_);
        paymentToken = IERC20(paymentToken_);
    }

    // ---------------------------------------------------------------------
    // Acciones
    // ---------------------------------------------------------------------

    /// @dev El vendedor debe haber hecho approve(market, amount) en EnergyToken.
    function createListing(uint256 amount, uint256 pricePerKwh) external nonReentrant returns (uint256 id) {
        require(amount > 0, "Amount is zero");
        require(pricePerKwh > 0, "Price is zero");

        (bool certified, address generatorAtList, uint256 generatedAtList) = _captureProvenance(msg.sender);

        id = nextListingId++;
        listings[id] = Listing({
            seller: msg.sender,
            status: ListingStatus.Active,
            sellerCertified: certified,
            amount: amount,
            initialAmount: amount,
            pricePerKwh: pricePerKwh,
            createdAt: uint64(block.timestamp),
            closedAt: 0,
            tradeCount: 0,
            generatorAtList: generatorAtList,
            sellerGeneratedAtList: generatedAtList
        });
        _listingsBySeller[msg.sender].push(id);

        energyToken.safeTransferFrom(msg.sender, address(this), amount);
        emit Listed(id, msg.sender, amount, pricePerKwh, block.timestamp, certified, generatorAtList);
    }

    /// @dev El comprador debe haber hecho approve(market, cost) en CCREDIT.
    function buy(uint256 id, uint256 amount) external nonReentrant {
        Listing storage l = listings[id];
        address seller = l.seller;
        require(seller != address(0), "Listing not found");
        require(l.status == ListingStatus.Active, "Listing not active");
        require(amount > 0 && amount <= l.amount, "Invalid amount");

        uint256 pricePerKwh = l.pricePerKwh;
        uint256 cost = amount * pricePerKwh;
        l.amount -= amount;
        l.tradeCount += 1;

        // Registro de la operación: esto es lo que antes solo existía como evento.
        uint256 tradeId = nextTradeId++;
        trades[tradeId] = Trade({
            listingId: id,
            seller: seller,
            timestamp: uint64(block.timestamp),
            buyer: msg.sender,
            amount: amount,
            pricePerKwh: pricePerKwh,
            totalPaid: cost
        });
        _tradesBySeller[seller].push(tradeId);
        _tradesByBuyer[msg.sender].push(tradeId);
        _tradesByListing[id].push(tradeId);

        kwhSold[seller] += amount;
        kwhBought[msg.sender] += amount;
        creditsEarned[seller] += cost;
        creditsSpent[msg.sender] += cost;
        totalKwhTraded += amount;
        totalCreditsTraded += cost;

        if (l.amount == 0) {
            l.status = ListingStatus.Sold;
            l.closedAt = uint64(block.timestamp);
            emit ListingClosed(id, ListingStatus.Sold, block.timestamp);
        }

        // CCREDIT va directo comprador -> vendedor; el market no custodia dinero
        paymentToken.safeTransferFrom(msg.sender, seller, cost);
        energyToken.safeTransfer(msg.sender, amount);

        emit Purchased(tradeId, id, msg.sender, seller, amount, pricePerKwh, cost, block.timestamp);
    }

    function cancelListing(uint256 id) external nonReentrant {
        Listing storage l = listings[id];
        require(l.seller == msg.sender, "Not the seller");
        require(l.status == ListingStatus.Active, "Listing not active");

        uint256 remaining = l.amount;
        l.amount = 0;
        l.status = ListingStatus.Cancelled;
        l.closedAt = uint64(block.timestamp);

        if (remaining > 0) energyToken.safeTransfer(msg.sender, remaining);

        emit Cancelled(id, msg.sender, remaining, block.timestamp);
        emit ListingClosed(id, ListingStatus.Cancelled, block.timestamp);
    }

    // ---------------------------------------------------------------------
    // Lecturas
    // ---------------------------------------------------------------------

    /// @notice Alias legible de `nextTradeId`: cantidad de operaciones registradas.
    function tradeCount() external view returns (uint256) {
        return nextTradeId;
    }

    function getTrade(uint256 tradeId) external view returns (Trade memory) {
        require(tradeId < nextTradeId, "Trade not found");
        return trades[tradeId];
    }

    function tradesOfSeller(address account) external view returns (uint256[] memory) {
        return _tradesBySeller[account];
    }

    function tradesOfBuyer(address account) external view returns (uint256[] memory) {
        return _tradesByBuyer[account];
    }

    function tradesOfListing(uint256 id) external view returns (uint256[] memory) {
        return _tradesByListing[id];
    }

    function listingsOfSeller(address account) external view returns (uint256[] memory) {
        return _listingsBySeller[account];
    }

    /// @notice Traza completa de una oferta: lo guardado más los derivados (vendido, duración).
    function listingTrace(uint256 id) external view returns (ListingTrace memory trace) {
        Listing storage l = listings[id];
        require(l.seller != address(0), "Listing not found");

        uint256 endsAt = l.closedAt == 0 ? block.timestamp : l.closedAt;
        trace = ListingTrace({
            seller: l.seller,
            status: l.status,
            sellerCertified: l.sellerCertified,
            initialAmount: l.initialAmount,
            remainingAmount: l.amount,
            soldAmount: l.initialAmount - l.amount,
            pricePerKwh: l.pricePerKwh,
            createdAt: l.createdAt,
            closedAt: l.closedAt,
            durationSeconds: endsAt - l.createdAt,
            tradeCount: l.tradeCount,
            generatorAtList: l.generatorAtList,
            sellerGeneratedAtList: l.sellerGeneratedAtList
        });
    }

    /// @notice Todo lo que el dashboard necesita de una cuenta en una sola llamada.
    /// @dev Mismo criterio que `SolarGenerationMock.generationSummary`.
    function marketSummary(address account)
        external
        view
        returns (
            uint256 soldKwh,
            uint256 boughtKwh,
            uint256 earned,
            uint256 spent,
            uint256 listingsCreated,
            uint256 tradesAsSeller,
            uint256 tradesAsBuyer,
            uint256 activeListings
        )
    {
        soldKwh = kwhSold[account];
        boughtKwh = kwhBought[account];
        earned = creditsEarned[account];
        spent = creditsSpent[account];

        uint256[] storage own = _listingsBySeller[account];
        listingsCreated = own.length;
        for (uint256 i = 0; i < own.length; i++) {
            if (listings[own[i]].status == ListingStatus.Active) activeListings++;
        }

        tradesAsSeller = _tradesBySeller[account].length;
        tradesAsBuyer = _tradesByBuyer[account].length;
    }

    /// @notice Ids de las ofertas todavía abiertas.
    /// @dev O(n) sobre el total histórico de ofertas: alcanza para la escala de la demo.
    function activeListingIds() external view returns (uint256[] memory ids) {
        uint256 total = nextListingId;
        uint256 count;
        for (uint256 i = 0; i < total; i++) {
            if (listings[i].status == ListingStatus.Active) count++;
        }

        ids = new uint256[](count);
        uint256 cursor;
        for (uint256 i = 0; i < total; i++) {
            if (listings[i].status == ListingStatus.Active) {
                ids[cursor++] = i;
            }
        }
    }

    // ---------------------------------------------------------------------
    // Interno
    // ---------------------------------------------------------------------

    /// @notice Fotografía de la procedencia al publicar: certificación, generador vigente y
    ///         energía acumulada del vendedor.
    /// @dev Todo va en `try/catch`: si el verificador o el generador se reemplazan por uno que
    ///      revierte, publicar una oferta tiene que seguir siendo posible. En ese caso la traza
    ///      queda con los valores por defecto en vez de bloquear el mercado.
    function _captureProvenance(address seller)
        internal
        view
        returns (bool certified, address generatorAtList, uint256 generatedAtList)
    {
        IEnergyTokenInfo token = IEnergyTokenInfo(address(energyToken));

        try token.generator() returns (address generator_) {
            generatorAtList = generator_;
        } catch {}

        try token.totalGenerated(seller) returns (uint256 generated_) {
            generatedAtList = generated_;
        } catch {}

        try token.verifier() returns (address verifier_) {
            if (verifier_ != address(0)) {
                try IVerifier(verifier_).isCertified(seller) returns (bool certified_) {
                    certified = certified_;
                } catch {}
            }
        } catch {}
    }
}
