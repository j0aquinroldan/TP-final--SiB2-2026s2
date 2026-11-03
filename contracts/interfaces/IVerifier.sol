// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Interfaz que debe cumplir tanto el mock como el futuro QRVerificationNode.
interface IVerifier {
    function isCertified(address account) external view returns (bool);
}
