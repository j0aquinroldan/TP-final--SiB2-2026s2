// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/extensions/ERC721Enumerable.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/Strings.sol";

/// @dev Registro de generación que lleva el generador solar (dripping).
interface ISolarGenerator {
    function KWH_PER_MILESTONE() external view returns (uint256);
    function energyToken() external view returns (address);
    function isCertified(address account) external view returns (bool);
    function clockStart(address producer) external view returns (uint256);
    function totalDripped(address producer) external view returns (uint256);
    function dripCount(address producer) external view returns (uint256);
    function milestonesReached(address producer) external view returns (uint256);
    function milestoneReachedAt(address producer, uint256 index) external view returns (uint256);
    function kwhToNextMilestone(address producer) external view returns (uint256);
}

/// @title GreenCertificate
/// @notice Certificado verde (NFT) que se emite cada vez que un productor certificado completa
///         un nuevo hito de generación en el generador solar (KWH_PER_MILESTONE kWh dripeados).
/// @dev Soulbound: el certificado es intransferible (solo se permite el mint).
///
///      Trazabilidad: el hito no se mide por balance ni por kWh acuñados en general, sino por
///      `SolarGenerationMock.totalDripped`, es decir la energía que el generador fue goteando
///      con el paso del tiempo. Cada certificado guarda la ventana de generación que lo
///      respalda (desde / hasta, fechada en el instante real de generación, no en el del
///      reclamo), los kWh del tramo, el acumulado al momento del mint y el generador de origen.
///      Comprar kWh en el mercado no adelanta un hito; venderlos o quemarlos tampoco lo retrasa.
///      El reclamo es manual: el productor aprieta el botón y acuña un certificado por hito.
///      El canje por CCREDIT vive en CommunityCredit.redeemGreenCertificate.
contract GreenCertificate is ERC721Enumerable, Ownable {
    /// @notice Generador solar que lleva el registro de generación (fuente de los hitos).
    ISolarGenerator public immutable solarGenerator;

    uint256 private _nextTokenId;

    struct CertificateData {
        address producer;      // quién generó la energía (el certificado es soulbound)
        uint256 milestoneIndex; // número de hito, base 0
        uint256 kwhMilestone;   // kWh acumulados que acredita el certificado (ej. 300)
        uint256 kwhInPeriod;    // kWh generados en el tramo que cubre este certificado (ej. 100)
        uint256 periodStart;    // inicio de la ventana de generación acreditada
        uint256 periodEnd;      // instante exacto en que se completó el hito
        uint256 totalGeneratedAtMint; // kWh dripeados por el productor al momento del mint
        uint256 mintedAt;       // cuándo se reclamó el certificado
        address generator;      // generador que produjo y registró esa energía
    }

    mapping(uint256 => CertificateData) public certificates;

    /// @notice Cantidad de certificados que ya reclamó cada productor (= próximo hito a reclamar).
    mapping(address => uint256) public certificatesClaimed;

    event CertificateMinted(
        address indexed producer,
        uint256 indexed tokenId,
        uint256 indexed milestoneIndex,
        uint256 kwhMilestone,
        uint256 periodStart,
        uint256 periodEnd
    );

    constructor(address initialOwner, address solarGenerator_)
        ERC721("GreenCertificate", "GCRT")
        Ownable(initialOwner)
    {
        require(solarGenerator_ != address(0), "SolarGenerator is zero address");
        solarGenerator = ISolarGenerator(solarGenerator_);
    }

    /// @notice kWh generados necesarios por cada certificado. Lo define el generador.
    function KWH_PER_CERTIFICATE() public view returns (uint256) {
        return solarGenerator.KWH_PER_MILESTONE();
    }

    /// @notice Token de energía asociado al generador (compatibilidad con el frontend).
    function energyToken() external view returns (address) {
        return solarGenerator.energyToken();
    }

    /// @notice kWh dripeados históricamente por el productor (base de los hitos).
    function totalGenerated(address producer) public view returns (uint256) {
        return solarGenerator.totalDripped(producer);
    }

    /// @notice Certificados que el productor puede reclamar ahora (para el dashboard).
    function claimableCertificates(address producer) public view returns (uint256) {
        uint256 reached = solarGenerator.milestonesReached(producer);
        uint256 claimed = certificatesClaimed[producer];
        return reached > claimed ? reached - claimed : 0;
    }

    /// @notice kWh que le faltan generar al productor para su próximo hito.
    function kwhToNextCertificate(address producer) external view returns (uint256) {
        return solarGenerator.kwhToNextMilestone(producer);
    }

    /// @notice Acuña UN certificado si el productor completó un nuevo hito. Llamar de nuevo para más.
    function claimGreenCertificate() external {
        require(solarGenerator.isCertified(msg.sender), "Producer not certified");

        uint256 index = certificatesClaimed[msg.sender]; // próximo hito a acreditar (base 0)
        require(index < solarGenerator.milestonesReached(msg.sender), "Milestone not reached");

        uint256 step = solarGenerator.KWH_PER_MILESTONE();
        uint256 periodEnd = solarGenerator.milestoneReachedAt(msg.sender, index);
        // El tramo arranca donde terminó el hito anterior; el primero, cuando inició el reloj.
        uint256 periodStart = index == 0
            ? solarGenerator.clockStart(msg.sender)
            : solarGenerator.milestoneReachedAt(msg.sender, index - 1);

        certificatesClaimed[msg.sender] = index + 1;

        uint256 tokenId = ++_nextTokenId;
        certificates[tokenId] = CertificateData({
            producer: msg.sender,
            milestoneIndex: index,
            kwhMilestone: (index + 1) * step,
            kwhInPeriod: step,
            periodStart: periodStart,
            periodEnd: periodEnd,
            totalGeneratedAtMint: solarGenerator.totalDripped(msg.sender),
            mintedAt: block.timestamp,
            generator: address(solarGenerator)
        });

        _safeMint(msg.sender, tokenId);

        emit CertificateMinted(msg.sender, tokenId, index, (index + 1) * step, periodStart, periodEnd);
    }

    /// @notice Etiqueta legible del hito, p. ej. "300 kWh" (la usa el frontend y el explorador).
    function milestoneLabel(uint256 tokenId) public view returns (string memory) {
        _requireOwned(tokenId);
        return string.concat(Strings.toString(certificates[tokenId].kwhMilestone), " kWh");
    }

    /// @notice Traza de generación del certificado en una sola llamada.
    /// @return producer         productor acreditado
    /// @return kwhMilestone     kWh acumulados que acredita
    /// @return kwhInPeriod      kWh generados en el tramo
    /// @return periodStart      inicio de la ventana de generación
    /// @return periodEnd        instante en que se completó el hito
    /// @return durationSeconds  cuánto tardó el tramo en generarse
    /// @return generator        generador de origen
    function certificateTrace(uint256 tokenId)
        external
        view
        returns (
            address producer,
            uint256 kwhMilestone,
            uint256 kwhInPeriod,
            uint256 periodStart,
            uint256 periodEnd,
            uint256 durationSeconds,
            address generator
        )
    {
        _requireOwned(tokenId);
        CertificateData memory data = certificates[tokenId];
        return (
            data.producer,
            data.kwhMilestone,
            data.kwhInPeriod,
            data.periodStart,
            data.periodEnd,
            data.periodEnd > data.periodStart ? data.periodEnd - data.periodStart : 0,
            data.generator
        );
    }

    /// @dev Soulbound: solo se permite el mint. Bloquea transferFrom, safeTransferFrom y burn.
    function _update(address to, uint256 tokenId, address auth)
        internal
        override
        returns (address)
    {
        require(_ownerOf(tokenId) == address(0), "Soulbound: intransferible");
        return super._update(to, tokenId, auth);
    }
}