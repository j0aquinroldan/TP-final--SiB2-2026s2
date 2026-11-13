// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Interfaz que cumplen el mock y QRVerificationNode.
interface IVerifier {
    function isCertified(address account) external view returns (bool);
}
