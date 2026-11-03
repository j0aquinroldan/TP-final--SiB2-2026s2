// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IVerifier} from "../interfaces/IVerifier.sol";

/// @notice SOLO PARA DESARROLLO. Cualquiera puede certificar. Se reemplaza por QRVerificationNode.
contract MockVerifier is IVerifier {
    mapping(address => bool) private _certified;

    function setCertified(address account, bool value) external {
        _certified[account] = value;
    }

    function isCertified(address account) external view returns (bool) {
        return _certified[account];
    }
}
