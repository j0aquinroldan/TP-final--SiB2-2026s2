// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EnergyToken} from "./EnergyToken.sol";

/// @title SolarGenerationMock
/// @notice Simula la generación de un panel solar. Cada productor certificado acumula
///         kWh con el paso del tiempo (dripping) y los reclama con claimEnergy().
/// @dev Es el único contrato autorizado a acuñar EnergyToken. En producción este módulo
///      se reemplazaría por lecturas firmadas de un medidor real.
///      Generación constante, igual para todos los productores, con tiempo acelerado:
///      1 hora simulada = 60 segundos reales.
///
///      Trazabilidad: además de acuñar, el contrato lleva el registro de lo que se fue
///      generando (ventana de cada drip, acumulado histórico y el instante exacto en que
///      se alcanzó cada hito de KWH_PER_MILESTONE kWh). GreenCertificate lee ese registro
///      para emitir un certificado por hito, con el período de generación que lo respalda.
contract SolarGenerationMock {
    // --- Parámetros fijos de la simulación ---
    uint256 public constant KWH_PER_SIM_HOUR = 5;
    uint256 public constant SECONDS_PER_SIM_HOUR = 60;
    uint256 public constant MAX_ACCRUAL_SIM_HOURS = 24;

    /// @dev Segundos reales por cada kWh generado (60 / 5 = 12). Debe dividir exacto.
    uint256 public constant SECONDS_PER_KWH = SECONDS_PER_SIM_HOUR / KWH_PER_SIM_HOUR;
    /// @dev Máximo de tiempo acumulable entre reclamos (24 h simuladas = 1440 s).
    uint256 public constant MAX_ACCRUAL = MAX_ACCRUAL_SIM_HOURS * SECONDS_PER_SIM_HOUR;

    /// @notice kWh generados que completan un hito (un GreenCertificate por hito).
    /// @dev Fuente de verdad del hito: GreenCertificate lo lee de acá, no lo duplica.
    uint256 public constant KWH_PER_MILESTONE = 100;

    EnergyToken public immutable energyToken;

    /// @notice Momento hasta el cual la energía de cada productor ya fue reclamada (0 = reloj sin iniciar).
    mapping(address => uint256) public lastClaim;

    /// @notice Momento en que el productor inició su reloj de generación (primer claim).
    mapping(address => uint256) public clockStart;

    /// @notice kWh efectivamente generados y acuñados por este generador a cada productor.
    /// @dev Es la métrica de generación trazable: no la mueve comprar, vender ni quemar kWh.
    mapping(address => uint256) public totalDripped;

    /// @notice Cantidad de reclamos con acuñación que hizo el productor.
    mapping(address => uint256) public dripCount;

    /// @notice Fin de la última ventana de generación liquidada.
    mapping(address => uint256) public lastDripAt;

    /// @dev Instante exacto en que el productor alcanzó cada hito (índice 0 = primer hito).
    mapping(address => uint256[]) private _milestoneReachedAt;

    event ClockStarted(address indexed producer, uint256 timestamp);

    /// @notice Un tramo de generación liquidado: `amount` kWh producidos entre periodStart y periodEnd.
    event EnergyDripped(
        address indexed producer,
        uint256 amount,
        uint256 periodStart,
        uint256 periodEnd,
        uint256 totalDripped
    );

    /// @notice El productor completó un nuevo hito de generación (habilita un GreenCertificate).
    event MilestoneReached(
        address indexed producer,
        uint256 indexed milestoneIndex,
        uint256 kwhAccumulated,
        uint256 reachedAt
    );

    constructor(address energyToken_) {
        require(energyToken_ != address(0), "Token is zero address");
        energyToken = EnergyToken(energyToken_);
    }

    /// @notice Reclama la energía generada desde el último reclamo.
    /// @dev El primer reclamo solo inicia el reloj y no acuña nada.
    function claimEnergy() external {
        // El verificador se lee del token: una sola fuente de verdad.
        require(isCertified(msg.sender), "Producer not certified");

        uint256 last = lastClaim[msg.sender];

        if (last == 0) {
            lastClaim[msg.sender] = block.timestamp;
            clockStart[msg.sender] = block.timestamp;
            emit ClockStarted(msg.sender, block.timestamp);
            return;
        }

        (uint256 amount, uint256 leftover) = _accrued(last);
        require(amount > 0, "Nothing to claim yet");

        // Ventana real de generación que se liquida en este drip. El tiempo descartado por
        // el tope (MAX_ACCRUAL) es el más viejo, así que la ventana son los últimos
        // amount * SECONDS_PER_KWH segundos antes del sobrante.
        uint256 periodEnd = block.timestamp - leftover;
        uint256 periodStart = periodEnd - (amount * SECONDS_PER_KWH);

        // Se conserva el resto de tiempo que no alcanzó para un kWh entero.
        lastClaim[msg.sender] = periodEnd;

        uint256 accumulatedBefore = totalDripped[msg.sender];
        uint256 accumulated = accumulatedBefore + amount;
        totalDripped[msg.sender] = accumulated;
        dripCount[msg.sender] += 1;
        lastDripAt[msg.sender] = periodEnd;

        emit EnergyDripped(msg.sender, amount, periodStart, periodEnd, accumulated);

        _recordMilestones(msg.sender, accumulatedBefore, accumulated, periodStart);

        energyToken.mint(msg.sender, amount);
    }

    /// @notice kWh que el productor podría reclamar ahora (útil para el dashboard).
    function pendingEnergy(address producer) public view returns (uint256) {
        uint256 last = lastClaim[producer];
        if (last == 0) return 0;
        (uint256 amount, ) = _accrued(last);
        return amount;
    }

    /// @notice ¿La wallet sigue certificada como productora? Se lee del verificador del token.
    function isCertified(address account) public view returns (bool) {
        return energyToken.verifier().isCertified(account);
    }

    /// @notice Cantidad de hitos de generación que ya alcanzó el productor.
    function milestonesReached(address producer) public view returns (uint256) {
        return _milestoneReachedAt[producer].length;
    }

    /// @notice Instante exacto en que el productor alcanzó el hito `index` (base 0).
    function milestoneReachedAt(address producer, uint256 index) public view returns (uint256) {
        require(index < _milestoneReachedAt[producer].length, "Milestone not reached");
        return _milestoneReachedAt[producer][index];
    }

    /// @notice Histórico completo de hitos del productor (para el panel de certificados).
    function milestoneHistory(address producer) external view returns (uint256[] memory) {
        return _milestoneReachedAt[producer];
    }

    /// @notice kWh que le faltan generar al productor para completar el próximo hito.
    function kwhToNextMilestone(address producer) public view returns (uint256) {
        uint256 target = (milestonesReached(producer) + 1) * KWH_PER_MILESTONE;
        uint256 generated = totalDripped[producer];
        return generated >= target ? 0 : target - generated;
    }

    /// @notice Resumen de generación de un productor en una sola llamada (para el dashboard).
    function generationSummary(address producer)
        external
        view
        returns (
            uint256 clockStartedAt,
            uint256 claimedUntil,
            uint256 generated,
            uint256 drips,
            uint256 lastDrip,
            uint256 milestones,
            uint256 pending,
            uint256 kwhToNext
        )
    {
        // Se asigna valor por valor (en vez de devolver la tupla completa) para no apilar
        // los 8 resultados a la vez: con el codegen clásico eso da "Stack too deep".
        clockStartedAt = clockStart[producer];
        claimedUntil = lastClaim[producer];
        generated = totalDripped[producer];
        drips = dripCount[producer];
        lastDrip = lastDripAt[producer];
        milestones = milestonesReached(producer);
        pending = pendingEnergy(producer);
        kwhToNext = kwhToNextMilestone(producer);
    }

    /// @dev Registra los hitos que cruza este drip. Como la tasa es constante, el instante en
    ///      que se generó el kWh número N de la ventana es periodStart + N * SECONDS_PER_KWH,
    ///      así que el hito queda fechado en el momento exacto de generación, no en el del claim.
    ///      El tope por claim (120 kWh) limita el bucle a 2 vueltas con hitos de 100 kWh.
    function _recordMilestones(
        address producer,
        uint256 accumulatedBefore,
        uint256 accumulated,
        uint256 periodStart
    ) private {
        uint256 reached = _milestoneReachedAt[producer].length;
        uint256 target = (reached + 1) * KWH_PER_MILESTONE;

        while (target <= accumulated) {
            uint256 reachedAt = periodStart + ((target - accumulatedBefore) * SECONDS_PER_KWH);
            _milestoneReachedAt[producer].push(reachedAt);
            emit MilestoneReached(producer, reached, target, reachedAt);

            reached += 1;
            target += KWH_PER_MILESTONE;
        }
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
