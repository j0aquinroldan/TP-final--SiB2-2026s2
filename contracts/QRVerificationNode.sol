// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IVerifier} from "./interfaces/IVerifier.sol";

interface ICommunityAccessManager {
    function INSPECTOR_ROLE() external view returns (bytes32);
    function hasRole(bytes32 role, address account) external view returns (bool);
    function certifyProducerFromQr(address producer, address inspector) external;
    function revokeProducerFromQr(address producer) external;
}

/// @title QRVerificationNode
/// @notice Vincula un hash de dispositivo físico con un productor certificado.
/// @dev El QR contiene únicamente el deviceHash. El ID original no se almacena
///      ni se envía en la transacción.
contract QRVerificationNode is IVerifier {
    struct Device {
        address producer;
        bool certified;
    }

    ICommunityAccessManager public immutable accessManager;
    mapping(bytes32 => Device) public devices;
    mapping(address => bytes32) public deviceOf;
    mapping(address => bool) private _certified;

    event DeviceCertified(
        bytes32 indexed deviceHash,
        address indexed producer,
        address indexed inspector
    );

    constructor(address accessManager_) {
        require(accessManager_ != address(0), "Access manager is zero address");
        accessManager = ICommunityAccessManager(accessManager_);
    }

    /// @notice Certifica el dispositivo identificado por el hash del QR.
    /// @dev Solo un inspector on-chain puede vincular un dispositivo a un productor.
    function certifyDevice(address producer, bytes32 deviceHash) external {
        require(producer != address(0), "Producer is zero address");
        require(deviceHash != bytes32(0), "Device hash is zero");
        require(
            accessManager.hasRole(accessManager.INSPECTOR_ROLE(), msg.sender),
            "Not an inspector"
        );
        require(devices[deviceHash].producer == address(0), "Device already registered");
        require(deviceOf[producer] == bytes32(0), "Producer already has a device");

        devices[deviceHash] = Device({producer: producer, certified: true});
        deviceOf[producer] = deviceHash;
        _certified[producer] = true;

        accessManager.certifyProducerFromQr(producer, msg.sender);
        emit DeviceCertified(deviceHash, producer, msg.sender);
    }

    function revokeDevice() external {
        bytes32 deviceHash = deviceOf[msg.sender];
        if (deviceHash != bytes32(0)) {
            delete devices[deviceHash];
            delete deviceOf[msg.sender];
        }
        _certified[msg.sender] = false;
        accessManager.revokeProducerFromQr(msg.sender);
    }

    function isCertified(address account) external view returns (bool) {
        return _certified[account];
    }
}
