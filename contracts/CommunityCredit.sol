// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC721/IERC721.sol";

// Interfaz minima del CommunityAccessManager (mismo patron que usa CommunityDAO)
interface ICommunityAccessManager {
    function hasRole(bytes32 role, address account) external view returns (bool);
    function CONSUMER_ROLE() external view returns (bytes32);
}

/**
 * @title CommunityCredit
 * @dev Token ERC-20 utilitario y sistema de Banco de Tiempo / Servicios Barriales P2P con Custodia (Escrow).
 *      Los vecinos registrados (CONSUMER_ROLE) pueden comprar y vender CCREDIT contra ETH a tasa fija.
 *      El supply total esta limitado por `maxSupply`.
 */
contract CommunityCredit is ERC20, Ownable, ReentrancyGuard {

    enum ServiceStatus {
        Available,                 // 0: Publicado y disponible
        InProgress,                // 1: Contratado, fondos en custodia
        PendingClientConfirmation, // 2: Proveedor marcó como terminado, espera al cliente
        Completed,                 // 3: Cliente confirmó y fondos liberados al proveedor
        Cancelled                  // 4: Cancelado o reembolsado al cliente
    }

    struct Service {
        uint256 id;
        address provider;
        string category;
        string description;
        uint256 price;
        ServiceStatus status;
        address client;
    }

    // --- Compra / venta ---
    /// @notice Tasa fija: 1 ETH = 10.000 CCREDIT
    uint256 public constant TOKENS_PER_ETH = 10_000;
    /// @notice Tope maximo de supply (en unidades base, 18 decimales)
    uint256 public immutable maxSupply;
    ICommunityAccessManager public immutable accessManager;

    // --- Canje de Green Certificates ---
    /// @notice CCREDIT (18 decimales) que se acuñan por cada GreenCertificate canjeado (fijo).
    uint256 public constant CCREDIT_PER_CERTIFICATE = 100 * 10 ** 18;
    /// @notice NFT de certificados verdes que habilita el canje.
    /// @dev Reemplazable por el owner (y por el DAO cuando tenga el ownership) para no tener que
    ///      redeployar este contrato -perdiendo saldos y servicios- cada vez que cambia el
    ///      GreenCertificate.
    IERC721 public greenCertificate;
    /// @notice Un certificado se canjea una sola vez, sin importar quién lo tenga después.
    /// @dev Se indexa por contrato + tokenId: si cambia el GreenCertificate, los IDs del nuevo
    ///      no chocan con los ya canjeados del anterior.
    mapping(address => mapping(uint256 => bool)) public certificateRedeemedBy;

    uint256 public serviceCounter;
    mapping(uint256 => Service) public services;

    event ServiceCreated(uint256 indexed id, address indexed provider, uint256 price, string category);
    event ServiceHired(uint256 indexed id, address indexed client);
    event ProviderMarkedCompleted(uint256 indexed id, address indexed provider);
    event ServiceCompleted(uint256 indexed id, address indexed provider, address indexed client);
    event ServiceCancelled(uint256 indexed serviceId, address indexed actor, bool refundedClient);

    event TokensPurchased(address indexed buyer, uint256 ethPaid, uint256 tokensReceived);
    event TokensSold(address indexed seller, uint256 tokensBurned, uint256 ethReceived);
    event CertificateRedeemed(address indexed holder, uint256 indexed tokenId, uint256 amount);
    event GreenCertificateUpdated(address indexed oldCertificate, address indexed newCertificate);

    // Solo vecinos registrados como consumidores en el AccessManager
    modifier onlyConsumer() {
        require(
            accessManager.hasRole(accessManager.CONSUMER_ROLE(), msg.sender),
            "Error: Debes estar registrado como consumidor"
        );
        _;
    }

    /**
     * @param initialSupply     Supply inicial en tokens enteros (puede ser 0)
     * @param maxSupply_        Tope maximo de supply en tokens enteros
     * @param accessManager_    Direccion del CommunityAccessManager
     * @param greenCertificate_ Direccion del GreenCertificate (ERC-721)
     */
    constructor(uint256 initialSupply, uint256 maxSupply_, address accessManager_, address greenCertificate_)
        ERC20("Community Credit", "CCREDIT")
        Ownable(msg.sender)
    {
        require(accessManager_ != address(0), "Error: AccessManager invalido");
        require(greenCertificate_ != address(0), "Error: GreenCertificate invalido");
        require(maxSupply_ > 0, "Error: El tope debe ser mayor a 0");
        require(initialSupply <= maxSupply_, "Error: El supply inicial supera el tope");

        accessManager = ICommunityAccessManager(accessManager_);
        greenCertificate = IERC721(greenCertificate_);
        maxSupply = maxSupply_ * 10 ** decimals();
        _mint(msg.sender, initialSupply * 10 ** decimals());
    }

    // --- Mint con tope (solo owner) ---
    function mint(address to, uint256 amount) public onlyOwner {
        require(totalSupply() + amount <= maxSupply, "Error: Se supera el tope de supply");
        _mint(to, amount);
    }

    // --- Canje de Green Certificate por CCREDIT (gate: ser dueño del certificado) ---
    /// @notice Acuña CCREDIT_PER_CERTIFICATE al dueño actual del certificado. Cada certificado se canjea una vez.
    function redeemGreenCertificate(uint256 tokenId) external nonReentrant {
        address certificate = address(greenCertificate);
        require(!certificateRedeemedBy[certificate][tokenId], "Error: Certificado ya canjeado");
        // ownerOf revierte si el token no existe
        require(greenCertificate.ownerOf(tokenId) == msg.sender, "Error: No sos el dueno del certificado");
        require(totalSupply() + CCREDIT_PER_CERTIFICATE <= maxSupply, "Error: Se supera el tope de supply");

        certificateRedeemedBy[certificate][tokenId] = true; // efecto antes de la accion
        _mint(msg.sender, CCREDIT_PER_CERTIFICATE);

        emit CertificateRedeemed(msg.sender, tokenId, CCREDIT_PER_CERTIFICATE);
    }

    /// @notice ¿Ya se canjeó ese certificado del GreenCertificate vigente?
    function certificateRedeemed(uint256 tokenId) external view returns (bool) {
        return certificateRedeemedBy[address(greenCertificate)][tokenId];
    }

    /// @notice Apunta el canje a otro contrato de certificados (owner, y el DAO cuando tenga el ownership).
    /// @dev Los certificados ya canjeados del contrato anterior siguen marcados: si se vuelve a él,
    ///      no se pueden canjear dos veces.
    function setGreenCertificate(address greenCertificate_) external onlyOwner {
        require(greenCertificate_ != address(0), "Error: GreenCertificate invalido");
        require(greenCertificate_ != address(greenCertificate), "Error: GreenCertificate sin cambios");
        emit GreenCertificateUpdated(address(greenCertificate), greenCertificate_);
        greenCertificate = IERC721(greenCertificate_);
    }

    // --- Compra de CCREDIT con ETH (solo consumers) ---
    function buyTokens() external payable onlyConsumer nonReentrant {
        require(msg.value > 0, "Error: Debes enviar ETH");

        uint256 amount = msg.value * TOKENS_PER_ETH; // msg.value en wei (18 dec), igual que el token
        require(totalSupply() + amount <= maxSupply, "Error: Se supera el tope de supply");

        _mint(msg.sender, amount);

        emit TokensPurchased(msg.sender, msg.value, amount);
    }

    // --- Venta de CCREDIT por ETH (solo consumers): se queman los tokens y se paga desde la reserva ---
    function sellTokens(uint256 amount) external onlyConsumer nonReentrant {
        uint256 ethOut = amount / TOKENS_PER_ETH;
        require(ethOut > 0, "Error: Cantidad demasiado baja");
        require(address(this).balance >= ethOut, "Error: Reserva de ETH insuficiente");

        // Se quema solo lo que se paga (sin perdida de resto por redondeo)
        uint256 tokensToBurn = ethOut * TOKENS_PER_ETH;
        _burn(msg.sender, tokensToBurn);

        (bool ok, ) = payable(msg.sender).call{value: ethOut}("");
        require(ok, "Error: Fallo el envio de ETH");

        emit TokensSold(msg.sender, tokensToBurn, ethOut);
    }

    // --- 1. Publicación de habilidades ---
    function publishService(string memory category, string memory description, uint256 price) external {
        require(bytes(category).length > 0, "Error: La categoria es obligatoria");
        require(bytes(description).length > 0, "Error: La descripcion es obligatoria");
        require(price > 0, "Error: El precio debe ser mayor a 0");

        serviceCounter++;
        services[serviceCounter] = Service({
            id: serviceCounter,
            provider: msg.sender,
            category: category,
            description: description,
            price: price,
            status: ServiceStatus.Available,
            client: address(0)
        });

        emit ServiceCreated(serviceCounter, msg.sender, price, category);
    }

    // --- 2. Contratación con custodia temporal (Escrow) ---
    function hireService(uint256 serviceId) external {
        Service storage service = services[serviceId];
        require(service.provider != address(0), "Error: El servicio no existe");
        require(service.status == ServiceStatus.Available, "Error: El servicio no esta disponible");
        require(msg.sender != service.provider, "Error: No puedes contratar tu propio servicio");

        service.client = msg.sender;
        service.status = ServiceStatus.InProgress;

        // Transfiere los tokens del cliente a la custodia del contrato (requiere approve previo)
        _transfer(msg.sender, address(this), service.price);

        emit ServiceHired(serviceId, msg.sender);
    }

    // --- 3A. Confirmación del proveedor de que finalizó el servicio ---
    function markServiceCompletedByProvider(uint256 serviceId) external {
        Service storage service = services[serviceId];
        require(service.status == ServiceStatus.InProgress, "Error: El servicio no esta en progreso");
        require(msg.sender == service.provider, "Error: Solo el proveedor puede marcarlo como terminado");

        service.status = ServiceStatus.PendingClientConfirmation;

        emit ProviderMarkedCompleted(serviceId, msg.sender);
    }

    // --- 3B. Confirmación del cliente y liberación de fondos al proveedor ---
    function confirmServiceCompletionByClient(uint256 serviceId) external {
        Service storage service = services[serviceId];
        require(
            service.status == ServiceStatus.PendingClientConfirmation,
            "Error: El proveedor aun no marco el servicio como terminado"
        );
        require(msg.sender == service.client, "Error: Solo el cliente puede confirmar y liberar los fondos");

        service.status = ServiceStatus.Completed;

        // Libera los CCREDIT retenidos en custodia hacia el proveedor
        _transfer(address(this), service.provider, service.price);

        emit ServiceCompleted(serviceId, service.provider, service.client);
    }

    // --- 4A. Cancelación de un servicio publicado (aún no contratado) ---
    function cancelService(uint256 serviceId) external {
        Service storage service = services[serviceId];
        require(service.provider == msg.sender, "Error: Solo el creador puede cancelar este servicio");
        require(service.status == ServiceStatus.Available, "Error: Solo se puede cancelar un servicio disponible");

        service.status = ServiceStatus.Cancelled;

        emit ServiceCancelled(serviceId, msg.sender, false);
    }

    // --- 4B. Reembolso al cliente si el servicio está en custodia ---
    function refundServiceByClient(uint256 serviceId) external {
        Service storage service = services[serviceId];
        require(msg.sender == service.client, "Error: Solo el cliente puede solicitar el reembolso");
        require(
            service.status == ServiceStatus.InProgress ||
            service.status == ServiceStatus.PendingClientConfirmation,
            "Error: El servicio no se encuentra en custodia reembolsable"
        );

        service.status = ServiceStatus.Cancelled;

        // Devuelve los CCREDIT retenidos en custodia al cliente
        _transfer(address(this), service.client, service.price);

        emit ServiceCancelled(serviceId, msg.sender, true);
    }
}