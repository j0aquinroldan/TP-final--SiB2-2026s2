// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IVerifier} from "./interfaces/IVerifier.sol";

/// @title EnergyToken (kWh)
/// @notice 1 token = 1 kWh (0 decimales). Solo productores certificados pueden acuñar.
/// @dev El owner (hoy el deployer, luego el DAO) puede cambiar el verificador.
contract EnergyToken is ERC20, ERC20Burnable, Ownable {
    IVerifier public verifier;

    event VerifierUpdated(address indexed oldVerifier, address indexed newVerifier);
    event EnergyMinted(address indexed producer, uint256 amount);

    constructor(address verifier_) ERC20("Energy Token", "kWh") Ownable(msg.sender) {
        _setVerifier(verifier_);
    }

    function decimals() public pure override returns (uint8) {
        return 0;
    }

    /// @notice Cambia la dependencia (mock -> QRVerificationNode) sin redeployar.
    function setVerifier(address newVerifier) external onlyOwner {
        _setVerifier(newVerifier);
    }

    /// @notice El productor certificado acuña kWh para sí mismo.
    function mint(uint256 amount) external {
        require(amount > 0, "Amount is zero");
        require(verifier.isCertified(msg.sender), "Producer not certified");
        _mint(msg.sender, amount);
        emit EnergyMinted(msg.sender, amount);
    }

    function _setVerifier(address newVerifier) internal {
        require(newVerifier != address(0), "Verifier is zero address");
        emit VerifierUpdated(address(verifier), newVerifier);
        verifier = IVerifier(newVerifier);
    }
}
