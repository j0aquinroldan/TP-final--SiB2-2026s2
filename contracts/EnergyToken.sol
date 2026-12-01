// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IVerifier} from "./interfaces/IVerifier.sol";

/// @title EnergyToken (kWh)
/// @notice 1 token = 1 kWh (0 decimales). Solo el contrato generador puede acuñar,
///         y únicamente para productores certificados.
/// @dev El owner (hoy el deployer, luego el DAO) puede cambiar el verificador y el generador.
///      Ambas dependencias son reemplazables a propósito: así se puede evolucionar la demo
///      (mock -> medidor real, nueva versión del generador) sin redeployar el token y sin
///      perder el histórico de `totalGenerated`.
contract EnergyToken is ERC20, ERC20Burnable, Ownable {
    IVerifier public verifier;
    address public generator;

    /// @notice kWh acuñados históricamente a cada productor. No baja al transferir ni quemar,
    ///         por eso sirve como prueba de generación acumulada a nivel token.
    /// @dev Los hitos de GreenCertificate se miden con `SolarGenerationMock.totalDripped`, que
    ///      además conserva la ventana temporal de cada tramo generado. Ambos valores coinciden
    ///      mientras el generador vigente sea el único que acuñó.
    mapping(address => uint256) public totalGenerated;

    event VerifierUpdated(address indexed oldVerifier, address indexed newVerifier);
    /// @notice Alta o reemplazo del generador. Igual que `VerifierUpdated`: si `oldGenerator` es
    ///         la dirección cero, es la primera vez que se fija y el token pasa a poder acuñar.
    event GeneratorUpdated(address indexed oldGenerator, address indexed newGenerator);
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

    /// @notice Fija o reemplaza el contrato generador autorizado a acuñar.
    /// @dev Riesgo asumido y documentado: el owner podría apuntar a un generador que acuñe a
    ///      voluntad. Es el mismo nivel de confianza que `setVerifier`, y se mitiga pasando el
    ///      ownership al CommunityDAO (toda la comunidad vota el cambio).
    function setGenerator(address generator_) external onlyOwner {
        require(generator_ != address(0), "Generator is zero address");
        require(generator_ != generator, "Generator unchanged");

        // Un solo evento para el alta y para el reemplazo, igual que el verifier: siguiendo la
        // cadena de GeneratorUpdated se reconstruye qué contrato acuñó en cada tramo.
        emit GeneratorUpdated(generator, generator_);

        generator = generator_;
    }

    /// @notice Acuña kWh a un productor certificado. Solo lo puede llamar el generador.
    function mint(address to, uint256 amount) external {
        require(msg.sender == generator, "Only generator");
        require(amount > 0, "Amount is zero");
        require(verifier.isCertified(to), "Producer not certified");
        totalGenerated[to] += amount;
        _mint(to, amount);
        emit EnergyMinted(to, amount);
    }

    function _setVerifier(address newVerifier) internal {
        require(newVerifier != address(0), "Verifier is zero address");
        emit VerifierUpdated(address(verifier), newVerifier);
        verifier = IVerifier(newVerifier);
    }
}