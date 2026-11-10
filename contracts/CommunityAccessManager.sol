// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";

contract CommunityAccessManager is AccessControl {
    bytes32 public constant INSPECTOR_ROLE = keccak256("INSPECTOR_ROLE");
    bytes32 public constant PRODUCER_ROLE = keccak256("PRODUCER_ROLE");
    bytes32 public constant CONSUMER_ROLE = keccak256("CONSUMER_ROLE");

    // Dirección del contrato DAO autorizado
    address public daoContract;

    event RegisteredConsumer(address indexed account);
    event CertifiedProducer(address indexed producer, address indexed inspector);
    event DaoContractUpdated(address indexed oldDao, address indexed newDao);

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

    // 1. Onboarding Autónomo del Consumidor (Lo hace el propio usuario)
    function registerAsConsumer() external {
        require(!hasRole(CONSUMER_ROLE, msg.sender), "Ya estas registrado como consumidor");
        _grantRole(CONSUMER_ROLE, msg.sender);
        emit RegisteredConsumer(msg.sender);
    }

    // 2. La DAO asigna al Inspector tras una votación exitosa
    function assignInspector(address account) external onlyDAO {
        _grantRole(INSPECTOR_ROLE, account);
    }

    // 3. El Inspector valida el QR en campo y otorga el rol de Productor
    function certifyProducer(address producerWallet) external {
        require(hasRole(INSPECTOR_ROLE, msg.sender), "No posees el rol de Inspector Tecnico");
        _grantRole(PRODUCER_ROLE, producerWallet);
        emit CertifiedProducer(producerWallet, msg.sender);
    }

    // 4. Interfaz de verificación: permite usar este contrato como `verifier` de EnergyToken
    function isCertified(address account) external view returns (bool) {
        return hasRole(PRODUCER_ROLE, account);
    }
}
