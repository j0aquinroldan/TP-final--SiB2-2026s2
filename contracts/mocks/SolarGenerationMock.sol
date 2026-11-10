// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EnergyToken} from "./EnergyToken.sol";

/// @title SolarGenerationMock
/// @notice Simula la generación de un panel solar. Cada productor certificado acumula
///         kWh con el paso del tiempo y los reclama con claimEnergy().
/// @dev Es el único contrato autorizado a acuñar EnergyToken. En producción este módulo
///      se reemplazaría por lecturas firmadas de un medidor real.
///      Generación constante, igual para todos los productores, con tiempo acelerado:
///      1 hora simulada = 60 segundos reales.
contract SolarGenerationMock {
    // --- Parámetros fijos de la simulación ---
    uint256 public constant KWH_PER_SIM_HOUR = 5;
    uint256 public constant SECONDS_PER_SIM_HOUR = 60;
    uint256 public constant MAX_ACCRUAL_SIM_HOURS = 24;

    /// @dev Segundos reales por cada kWh generado (60 / 5 = 12). Debe dividir exacto.
    uint256 public constant SECONDS_PER_KWH = SECONDS_PER_SIM_HOUR / KWH_PER_SIM_HOUR;
    /// @dev Máximo de tiempo acumulable entre reclamos (24 h simuladas = 1440 s).
    uint256 public constant MAX_ACCRUAL = MAX_ACCRUAL_SIM_HOURS * SECONDS_PER_SIM_HOUR;

    EnergyToken public immutable energyToken;

    /// @notice Momento hasta el cual la energía de cada productor ya fue reclamada (0 = reloj sin iniciar).
    mapping(address => uint256) public lastClaim;

    event ClockStarted(address indexed producer, uint256 timestamp);

    constructor(address energyToken_) {
        require(energyToken_ != address(0), "Token is zero address");
        energyToken = EnergyToken(energyToken_);
    }

    /// @notice Reclama la energía generada desde el último reclamo.
    /// @dev El primer reclamo solo inicia el reloj y no acuña nada.
    function claimEnergy() external {
        // El verificador se lee del token: una sola fuente de verdad.
        require(energyToken.verifier().isCertified(msg.sender), "Producer not certified");

        uint256 last = lastClaim[msg.sender];

        if (last == 0) {
            lastClaim[msg.sender] = block.timestamp;
            emit ClockStarted(msg.sender, block.timestamp);
            return;
        }

        (uint256 amount, uint256 leftover) = _accrued(last);
        require(amount > 0, "Nothing to claim yet");

        // Se conserva el resto de tiempo que no alcanzó para un kWh entero.
        lastClaim[msg.sender] = block.timestamp - leftover;

        energyToken.mint(msg.sender, amount);
    }

    /// @notice kWh que el productor podría reclamar ahora (útil para el dashboard).
    function pendingEnergy(address producer) external view returns (uint256) {
        uint256 last = lastClaim[producer];
        if (last == 0) return 0;
        (uint256 amount, ) = _accrued(last);
        return amount;
    }

    /// @dev Devuelve los kWh enteros acumulados y los segundos sobrantes (< SECONDS_PER_KWH).
    ///      El tiempo que excede MAX_ACCRUAL se descarta.
    function _accrued(uint256 last) internal view returns (uint256 amount, uint256 leftover) {
        uint256 elapsed = block.timestamp - last;
        if (elapsed > MAX_ACCRUAL) elapsed = MAX_ACCRUAL;
        amount = elapsed / SECONDS_PER_KWH;
        leftover = elapsed % SECONDS_PER_KWH;
    }
}
