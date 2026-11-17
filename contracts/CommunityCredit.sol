// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title CommunityCredit
 * @dev Token ERC-20 utilitario y sistema de Banco de Tiempo / Servicios Barriales P2P con Custodia (Escrow).
 */
contract CommunityCredit is ERC20, Ownable {

    enum ServiceStatus { Available, InProgress, Completed, Cancelled }

    struct Service {
        uint256 id;
        address provider;
        string category; // e.g., "reparaciones", "jardinería", "talleres"
        string description;
        uint256 price;
        ServiceStatus status;
        address client;
    }

    uint256 public serviceCounter;
    mapping(uint256 => Service) public services;

    event ServiceCreated(uint256 indexed id, address indexed provider, uint256 price, string category);
    event ServiceHired(uint256 indexed id, address indexed client);
    event ServiceCompleted(uint256 indexed id, address indexed provider);

    constructor(uint256 initialSupply) ERC20("Community Credit", "CCREDIT") Ownable(msg.sender) {
        _mint(msg.sender, initialSupply * 10 ** decimals());
    }

    function mint(address to, uint256 amount) public onlyOwner {
        _mint(to, amount);
    }

    // --- 1. Publicación de habilidades ---
    function publishService(string memory category, string memory description, uint256 price) external {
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
    // Nota: El usuario debe hacer un `approve` previo de los tokens hacia este contrato del token.
    function hireService(uint256 serviceId) external {
        Service storage service = services[serviceId];
        require(service.status == ServiceStatus.Available, "Servicio no disponible");
        require(msg.sender != service.provider, "No puedes contratar tu propio servicio");

        service.client = msg.sender;
        service.status = ServiceStatus.InProgress;

        // Transfiere los tokens del cliente al contrato como custodia temporal
        require(transferFrom(msg.sender, address(this), service.price), "Fallo en la transferencia de custodia");

        emit ServiceHired(serviceId, msg.sender);
    }

    // --- 3. Confirmación de servicio finalizado y liberación automática ---
    function completeService(uint256 serviceId) external {
        Service storage service = services[serviceId];
        require(service.status == ServiceStatus.InProgress, "El servicio no esta en progreso");
        require(msg.sender == service.client || msg.sender == service.provider, "No autorizado");

        service.status = ServiceStatus.Completed;

        // Liberación automática de fondos desde la custodia hacia el proveedor
        require(transfer(service.provider, service.price), "Fallo en la liberacion de fondos");

        emit ServiceCompleted(serviceId, service.provider);
    }
}