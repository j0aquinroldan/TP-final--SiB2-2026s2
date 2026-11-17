// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/extensions/ERC721Enumerable.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract GreenCertificate is ERC721Enumerable, Ownable {
    uint256 private _nextTokenId;

    struct CertificateData {
        string milestone;
        uint256 timestamp;
    }

    mapping(uint256 => CertificateData) public certificates;

    event CertificateMinted(address indexed producer, uint256 indexed tokenId, string milestone);

    constructor(address initialOwner) ERC721("GreenCertificate", "GCRT") Ownable(initialOwner) {}

    /// @notice Permite acuñar un certificado cada vez que se alcanza un nuevo hito
    function claimGreenCertificate(string calldata milestoneDescription) external {
        uint256 tokenId = ++_nextTokenId;

        _safeMint(msg.sender, tokenId);
        certificates[tokenId] = CertificateData({
            milestone: milestoneDescription,
            timestamp: block.timestamp
        });

        emit CertificateMinted(msg.sender, tokenId, milestoneDescription);
    }
}