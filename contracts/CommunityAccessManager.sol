// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";

contract CommunityAccessManager is AccessControl {
    bytes32 public constant INSPECTOR_ROLE = keccak256("INSPECTOR_ROLE");
    bytes32 public constant PRODUCER_ROLE = keccak256("PRODUCER_ROLE");
    bytes32 public constant CONSUMER_ROLE = keccak256("CONSUMER_ROLE");

    // Dirección del contrato DAO autorizado
    address public daoContract;
    address public qrVerifier;

    event RegisteredConsumer(address indexed account);
    event AssignedInspector(address indexed account);
    event RevokedInspector(address indexed account);
    event CertifiedProducer(address indexed producer, address indexed inspector);
    event DaoContractUpdated(address indexed oldDao, address indexed newDao);
    event QrVerifierUpdated(address indexed oldVerifier, address indexed newVerifier);
    event RevokedProducer(address indexed producer, address indexed inspector);

    modifier onlyDAO() {
        require(msg.sender == daoContract, "Acceso denegado: Solo la DAO puede ejecutar esto");
        _;
    }

    constructor(address _daoContract) {
        require(_daoContract != address(0), "Direccion de DAO invalida");
        daoContract = _daoContract;
    }

    /**
     * @notice Permite actualizar la dirección del contrato DAO (ejecutable solo por la DAO actual).
     */
    function setDaoContract(address _newDaoContract) external onlyDAO {
        require(_newDaoContract != address(0), "Nueva direccion invalida");
        emit DaoContractUpdated(daoContract, _newDaoContract);
        daoContract = _newDaoContract;
    }

    function setQrVerifier(address newVerifier) external onlyDAO {
        require(newVerifier != address(0), "QR verifier is zero address");
        emit QrVerifierUpdated(qrVerifier, newVerifier);
        qrVerifier = newVerifier;
    }

    // 1. Onboarding Autónomo del Consumidor (Lo hace el propio usuario)
    function registerAsConsumer() external {
        require(!hasRole(CONSUMER_ROLE, msg.sender), "Ya estas registrado como consumidor");
        _grantRole(CONSUMER_ROLE, msg.sender);
        emit RegisteredConsumer(msg.sender);
    }

    // 2. La DAO asigna al Inspector tras una votación exitosa
    function assignInspector(address account) external onlyDAO {
        require(account != address(0), "Direccion de inspector invalida");
        _grantRole(INSPECTOR_ROLE, account);
        emit AssignedInspector(account);
    }

    /**
     * @notice Revoca el rol de Inspector Técnico. Simétrico a `assignInspector`: la baja también
     *         la decide la comunidad mediante una propuesta aprobada en `CommunityDAO`.
     * @dev Sin esta función el rol sería irrevocable, porque nadie posee el DEFAULT_ADMIN_ROLE
     *      necesario para el `revokeRole` genérico de AccessControl. El propio inspector puede,
     *      además, renunciar por su cuenta con `renounceRole(INSPECTOR_ROLE, suWallet)`.
     */
    function revokeInspector(address account) external onlyDAO {
        require(hasRole(INSPECTOR_ROLE, account), "La cuenta no es inspector");
        _revokeRole(INSPECTOR_ROLE, account);
        emit RevokedInspector(account);
    }

    // 3. El nodo QR valida el dispositivo y sincroniza el rol de Productor
    function certifyProducerFromQr(address producerWallet, address inspector) external {
        require(msg.sender == qrVerifier, "Only QR verifier");
        require(hasRole(INSPECTOR_ROLE, inspector), "Inspector role required");
        _grantRole(PRODUCER_ROLE, producerWallet);
        emit CertifiedProducer(producerWallet, inspector);
    }

    function revokeProducerFromQr(address producerWallet) external {
        require(msg.sender == qrVerifier, "Only QR verifier");
        if (hasRole(PRODUCER_ROLE, producerWallet)) {
            _revokeRole(PRODUCER_ROLE, producerWallet);
        }
    }

    // 4. Interfaz de verificación: permite usar este contrato como `verifier` de EnergyToken
    function isCertified(address account) external view returns (bool) {
        return hasRole(PRODUCER_ROLE, account);
    }

    /**
    * @notice Revoca el rol de productor a una cuenta. Solo puede ser llamado por un inspector.
    * La cuenta queda como consumidor.
    */
    function revokeProducer(address producerWallet) external onlyRole(INSPECTOR_ROLE) {
        require(hasRole(PRODUCER_ROLE, producerWallet), "La cuenta no es productor");

        _revokeRole(PRODUCER_ROLE, producerWallet);

        // La cuenta pasa a ser consumidor (si no lo era ya)
        if (!hasRole(CONSUMER_ROLE, producerWallet)) {
            _grantRole(CONSUMER_ROLE, producerWallet);
            emit RegisteredConsumer(producerWallet);
        }

        emit RevokedProducer(producerWallet, msg.sender);
    }
}
