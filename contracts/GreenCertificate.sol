// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/extensions/ERC721Enumerable.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/Strings.sol";

interface IEnergyTokenGeneration {
    function totalGenerated(address producer) external view returns (uint256);
    function verifier() external view returns (address);
}

interface IProducerVerifier {
    function isCertified(address account) external view returns (bool);
}

/// @title GreenCertificate
/// @notice Certificado verde (NFT) que se emite cada vez que un productor certificado alcanza
///         un nuevo hito fijo de generación: KWH_PER_CERTIFICATE kWh acumulados históricamente.
/// @dev Soulbound: el certificado es intransferible (solo se permite el mint).
///      El avance se mide con EnergyToken.totalGenerated (kWh acuñados al productor), no con su
///      balance: vender, transferir o quemar kWh no afecta el hito, y comprar kWh en el mercado
///      tampoco lo adelanta. El canje por CCREDIT vive en CommunityCredit.redeemGreenCertificate.
contract GreenCertificate is ERC721Enumerable, Ownable {
    /// @notice kWh generados necesarios por cada certificado (fijo).
    uint256 public constant KWH_PER_CERTIFICATE = 100;

    IEnergyTokenGeneration public immutable energyToken;

    uint256 private _nextTokenId;

    struct CertificateData {
        string milestone;
        uint256 timestamp;
    }

    mapping(uint256 => CertificateData) public certificates;

    /// @notice Cantidad de certificados que ya reclamó cada productor.
    mapping(address => uint256) public certificatesClaimed;

    event CertificateMinted(address indexed producer, uint256 indexed tokenId, string milestone);

    constructor(address initialOwner, address energyToken_)
        ERC721("GreenCertificate", "GCRT")
        Ownable(initialOwner)
    {
        require(energyToken_ != address(0), "EnergyToken is zero address");
        energyToken = IEnergyTokenGeneration(energyToken_);
    }

    /// @notice Certificados que el productor puede reclamar ahora (para el dashboard).
    function claimableCertificates(address producer) public view returns (uint256) {
        uint256 earned = energyToken.totalGenerated(producer) / KWH_PER_CERTIFICATE;
        uint256 claimed = certificatesClaimed[producer];
        return earned > claimed ? earned - claimed : 0;
    }

    /// @notice kWh que le faltan al productor para su próximo certificado.
    function kwhToNextCertificate(address producer) external view returns (uint256) {
        uint256 target = (certificatesClaimed[producer] + 1) * KWH_PER_CERTIFICATE;
        uint256 generated = energyToken.totalGenerated(producer);
        return generated >= target ? 0 : target - generated;
    }

    /// @notice Acuña UN certificado si el productor alcanzó un nuevo hito. Llamar de nuevo para más.
    function claimGreenCertificate() external {
        require(
            IProducerVerifier(energyToken.verifier()).isCertified(msg.sender),
            "Producer not certified"
        );
        require(claimableCertificates(msg.sender) > 0, "Milestone not reached");

        uint256 n = ++certificatesClaimed[msg.sender];
        string memory milestone = string.concat(
            Strings.toString(n * KWH_PER_CERTIFICATE), " kWh"
        );

        uint256 tokenId = ++_nextTokenId;
        certificates[tokenId] = CertificateData({milestone: milestone, timestamp: block.timestamp});
        _safeMint(msg.sender, tokenId);

        emit CertificateMinted(msg.sender, tokenId, milestone);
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