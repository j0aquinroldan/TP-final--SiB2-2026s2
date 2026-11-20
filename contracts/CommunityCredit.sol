// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title CommunityCredit
 * @dev Token ERC-20 utilitario y sistema de Banco de Tiempo / Servicios Barriales P2P con Custodia (Escrow).
 */
contract CommunityCredit is ERC20, Ownable {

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

    uint256 public serviceCounter;
    mapping(uint256 => Service) public services;

    event ServiceCreated(uint256 indexed id, address indexed provider, uint256 price, string category);
    event ServiceHired(uint256 indexed id, address indexed client);
    event ProviderMarkedCompleted(uint256 indexed id, address indexed provider);
    event ServiceCompleted(uint256 indexed id, address indexed provider, address indexed client);
    event ServiceCancelled(uint256 indexed serviceId, address indexed actor, bool refundedClient);

    constructor(uint256 initialSupply) ERC20("Community Credit", "CCREDIT") Ownable(msg.sender) {
        _mint(msg.sender, initialSupply * 10 ** decimals());
    }

    function mint(address to, uint256 amount) public onlyOwner {
        _mint(to, amount);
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