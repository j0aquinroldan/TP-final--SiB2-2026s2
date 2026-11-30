// ÚNICO lugar a tocar después de cada deploy en Remix: pegar las direcciones.
export const CONFIG = {
  chainId: 11155111, // 11155111 = Sepolia
  reservationEventsFromBlock: 12204547, // Bloque de deploy de SharedAssetNFT en Sepolia; actualizar al redeployar.
};

export const ADDRESSES = {
  Mockverifier: "0x7cA6355300dc52b8E05C62970a3f302d2d38cB7E",// hay que sacarlo
  EnergyToken:  "0xA1D37162A7F1da6237C49d16FcC22834647006d2",
  EnergyMarket: "0x779f8AAAFC5aeB613265bCe7Cd78dfC93ed48515",
  AccessManager: "0x9695B4A2AE66B5453d8280DCf3FFfd1175F5D035",
  QRVerificationNode: "0x5e428f3195198Cb50D60A94e1798f4261c875370",
  SolarGenerator: "0xEC656468624A9e17c9Aa75703905938a51074da5",
  CommunityDAO: "0x3C8e801C881CB910B702B05955022817B5FF2318",
  GreenCertificate: "0x4cb495A317Bf30Bb3d5682966c0F6aedb6F9CB9c",
  CommunityCredit: "0x770DfDD2B36033C954667933d37bbAe249e84dCb",
  SharedAssetNFT: "0x1FAef542473B2caee230ef20ac261F9ecBE4612C",
};

// ABIs mínimos (solo lo que usa la dApp). Si cambiás una firma en Solidity, actualizala acá.
export const ABI = {
  EnergyToken: [
    "function balanceOf(address) view returns (uint256)",
    "function allowance(address,address) view returns (uint256)",
    "function verifier() view returns (address)",
    "function totalGenerated(address) view returns (uint256)",
    "function burn(uint256)",
    "function approve(address,uint256) returns (bool)",
  ],
  EnergyMarket: [
    "function paymentToken() view returns (address)",
    "function nextListingId() view returns (uint256)",
    "function listings(uint256) view returns (address seller, uint256 amount, uint256 pricePerKwh)",
    "function createListing(uint256,uint256) returns (uint256)",
    "function buy(uint256,uint256)",
    "function cancelListing(uint256)",
  ],
  // Lo cumplen MockVerifier y QRVerificationNode
  Verifier: ["function isCertified(address) view returns (bool)"],
  GreenCertificate: [
    // Hitos y reclamo de certificados
    "function KWH_PER_CERTIFICATE() view returns (uint256)",
    "function energyToken() view returns (address)",
    "function certificatesClaimed(address) view returns (uint256)",
    "function claimableCertificates(address) view returns (uint256)",
    "function kwhToNextCertificate(address) view returns (uint256)",
    "function claimGreenCertificate()",
    "function certificates(uint256) view returns (string milestone, uint256 timestamp)",
    "event CertificateMinted(address indexed producer,uint256 indexed tokenId,string milestone)",

    // Funciones heredadas de Ownable
    "function owner() view returns (address)",
    "function renounceOwnership()",
    "function transferOwnership(address newOwner)",

    // Funciones heredadas de ERC721Enumerable y ERC721
    "function balanceOf(address owner) view returns (uint256)",
    "function ownerOf(uint256 tokenId) view returns (address)",
    "function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)",
    "function totalSupply() view returns (uint256)",
    "function tokenByIndex(uint256 index) view returns (uint256)",
    "function name() view returns (string)",
    "function symbol() view returns (string)",
    "function tokenURI(uint256 tokenId) view returns (string)",
    "function approve(address to, uint256 tokenId)",
    "function getApproved(uint256 tokenId) view returns (address)",
    "function setApprovalForAll(address operator, bool approved)",
    "function isApprovedForAll(address owner, address operator) view returns (bool)",
    "function transferFrom(address from, address to, uint256 tokenId)",
    "function safeTransferFrom(address from, address to, uint256 tokenId)",
    "function safeTransferFrom(address from, address to, uint256 tokenId, bytes data)",
  ],
  CommunityDAO: [
    // Getter inmutable
    "function accessManager() view returns (address)",

    // Getters públicos automáticos de variables de estado y mapeos
    "function proposalCount() view returns (uint256)",
    "function proposals(uint256) view returns (uint256 id, address proposer, string description, uint256 voteCount, uint256 deadline, bool executed, bool canceled)",
    "function VOTING_DURATION() view returns (uint256)",
    "function MIN_QUORUM() view returns (uint256)",

    // Funciones principales de la DAO
    "function createProposal(string description) returns (uint256)",
    "function createProposalWithAction(string description,address target,uint256 value,bytes data) returns (uint256)",
    "function vote(uint256 proposalId)",
    "function executeProposal(uint256 proposalId)",
    "function cancelProposal(uint256 proposalId)",

    // Funciones de ayuda (helpers) para el frontend
    "function hasMemberVoted(uint256 proposalId, address member) view returns (bool)",
    "function getState(uint256 proposalId) view returns (string)",
    "function proposalActions(uint256 proposalId) view returns (address target,uint256 value,bytes data)",
    "event ProposalCreated(uint256 indexed proposalId,address indexed proposer,string description,uint256 deadline)",
    "event Voted(uint256 indexed proposalId,address indexed voter)",
    "event QuorumReached(uint256 indexed proposalId,uint256 voteCount,uint256 reachedAt)",
    "event ProposalExecuted(uint256 indexed proposalId,address indexed executor)",
    "event ProposalCanceled(uint256 indexed proposalId)",
    "event ProposalActionCreated(uint256 indexed proposalId,address indexed target,uint256 value)"
  ],
  SharedAssetNFT: [
    "function communityDAO() view returns (address)",
    "function accessManager() view returns (address)",
    "function nextAssetId() view returns (uint256)",
    "function MAX_ADVANCE() view returns (uint256)",
    "function assets(uint256) view returns (uint256 assetId,uint8 assetType,string assetUri,bytes32 deviceHash,uint256 slotDuration,uint256 fractionSupply,uint256 fractionPrice,uint256 walletCap,uint256 saleDeadline)",
    "function assetIdByDeviceHash(bytes32 deviceHash) view returns (uint256)",
    "function activeReservations(uint256 assetId,address reserver) view returns (uint256)",
    "function createAsset(uint8 assetType,string assetUri,bytes32 deviceHash,uint256 slotDuration,uint256 fractionSupply,uint256 fractionPrice,uint256 walletCap,uint256 saleDeadline) returns (uint256)",
    "function reserve(uint256 assetId,uint256 slotId)",
    "function reserveByHash(bytes32 deviceHash,uint256 slotId)",
    "function cancelReservation(uint256 assetId,uint256 slotId)",
    "function completeReservation(uint256 assetId,uint256 slotId)",
    "function getReservation(uint256 assetId,uint256 slotId) view returns ((address reserver,uint256 slotId,uint256 assetId,bool completed))",
    "function isSlotAvailable(uint256 assetId,uint256 slotId) view returns (bool)",
    "function uri(uint256 assetId) view returns (string)",
    "event AssetCreated(uint256 indexed assetId,uint8 indexed assetType,bytes32 indexed deviceHash,string assetUri,uint256 slotDuration)",
    "event AssetReserved(uint256 indexed assetId,uint256 indexed slotId,address indexed reserver)",
    "event ReservationCancelled(uint256 indexed assetId,uint256 indexed slotId,address indexed reserver)",
    "event ReservationCompleted(uint256 indexed assetId,uint256 indexed slotId,address indexed reserver)"
  ],
  QRVerificationNode: [
    "function accessManager() view returns (address)",
    "function isCertified(address) view returns (bool)",
    "function certifyDevice(address producer, bytes32 deviceHash)",
    "function revokeDevice()",
    "function deviceOf(address producer) view returns (bytes32)",
    "function devices(bytes32 deviceHash) view returns (address producer, bool certified)",
  ],
  CommunityCredit: [
    // Constructor & ERC20 estándar
    "constructor(uint256 initialSupply, uint256 maxSupply_, address accessManager_, address greenCertificate_)",
    "function name() view returns (string)",
    "function symbol() view returns (string)",
    "function decimals() view returns (uint8)",
    "function totalSupply() view returns (uint256)",
    "function balanceOf(address account) view returns (uint256)",
    "function allowance(address owner, address spender) view returns (uint256)",
    "function approve(address spender, uint256 value) returns (bool)",
    "function transfer(address to, uint256 value) returns (bool)",
    "function transferFrom(address from, address to, uint256 value) returns (bool)",

    // Ownable
    "function owner() view returns (address)",
    "function mint(address to, uint256 amount)",
    "function renounceOwnership()",
    "function transferOwnership(address newOwner)",

    // Compra y venta de CCREDIT
    "function TOKENS_PER_ETH() view returns (uint256)",
    "function maxSupply() view returns (uint256)",
    "function accessManager() view returns (address)",
    "function CCREDIT_PER_CERTIFICATE() view returns (uint256)",
    "function greenCertificate() view returns (address)",
    "function certificateRedeemed(uint256) view returns (bool)",
    "function redeemGreenCertificate(uint256 tokenId)",
    "function buyTokens() payable",
    "function sellTokens(uint256 amount)",

    // Estado y lectura de servicios
    "function serviceCounter() view returns (uint256)",
    "function services(uint256) view returns (uint256 id, address provider, string category, string description, uint256 price, uint8 status, address client)",

    // Acciones del Banco de Tiempo / Servicios
    "function publishService(string category, string description, uint256 price)",
    "function hireService(uint256 serviceId)",
    "function markServiceCompletedByProvider(uint256 serviceId)",
    "function confirmServiceCompletionByClient(uint256 serviceId)",
    "function cancelService(uint256 serviceId)",
    "function refundServiceByClient(uint256 serviceId)",

    // Eventos
    "event Transfer(address indexed from, address indexed to, uint256 value)",
    "event Approval(address indexed owner, address indexed spender, uint256 value)",
    "event OwnershipTransferred(address indexed previousOwner, address indexed newOwner)",
    "event ServiceCreated(uint256 indexed id, address indexed provider, uint256 price, string category)",
    "event ServiceHired(uint256 indexed id, address indexed client)",
    "event ProviderMarkedCompleted(uint256 indexed id, address indexed provider)",
    "event ServiceCompleted(uint256 indexed id, address indexed provider, address indexed client)",
    "event ServiceCancelled(uint256 indexed serviceId, address indexed actor, bool refundedClient)",
    "event TokensPurchased(address indexed buyer, uint256 ethPaid, uint256 tokensReceived)",
    "event TokensSold(address indexed seller, uint256 tokensBurned, uint256 ethReceived)",
    "event CertificateRedeemed(address indexed holder,uint256 indexed tokenId,uint256 amount)"
  ]
};

export const ACCESS_MANAGER_ABI = [
    "function CONSUMER_ROLE() view returns (bytes32)",
    "function PRODUCER_ROLE() view returns (bytes32)",
    "function INSPECTOR_ROLE() view returns (bytes32)",
    "function hasRole(bytes32 role, address account) view returns (bool)",
    "function registerAsConsumer() external",
    "function qrVerifier() view returns (address)",
    "function setQrVerifier(address newVerifier) external",
    "function certifyProducerFromQr(address producerWallet, address inspector) external",
    "function revokeProducerFromQr(address producerWallet) external",
    "function assignInspector(address account) external",
    "function revokeInspector(address account) external",
    "event AssignedInspector(address indexed account)",
    "event RevokedInspector(address indexed account)",
    "function isCertifiedProducer(address account) view returns (bool)",
    "event RegisteredConsumer(address indexed account)",
    "event CertifiedProducer(address indexed producer, address indexed inspector)",
    "function isCertified(address account) external view returns (bool)",
    "event RevokedProducer(address indexed producer, address indexed inspector)",
    "function revokeProducer(address producerWallet) external onlyRole(INSPECTOR_ROLE)"
  ];

export const SOLAR_GENERATOR_ABI = [
    "function claimEnergy() external",
    "function pendingEnergy(address producer) external view returns (uint256)",
      "function lastClaim(address) view returns (uint256)", // opcional, para saber si el reloj ya inició

]

export function getExplorerBaseUrl(chainId = CONFIG.chainId) {
  return chainId === 11155111
    ? "https://sepolia.etherscan.io"
    : "https://etherscan.io";
}

export function getAddressExplorerUrl(address, chainId = CONFIG.chainId) {
  if (!address) return null;
  return `${getExplorerBaseUrl(chainId)}/address/${address}`;
}

// Mapeo declarativo de contratos por sección (siempre lee las direcciones desde ADDRESSES en tiempo de ejecución)
export const SECTION_CONTRACTS = {
  energy: [
    "EnergyToken",
    "EnergyMarket",
    "CommunityCredit",
    "SolarGenerator",
    "QRVerificationNode",
    "SharedAssetNFT",
  ],
  governance: [
    "CommunityDAO",
    "AccessManager",
  ],
  certificates: [
    "GreenCertificate",
    "EnergyToken",
    "CommunityCredit",
  ],
  services: [
    "CommunityCredit",
  ],
  credits: [
    "CommunityCredit",
  ],
  reservations: [
    "SharedAssetNFT",
    "CommunityDAO",
    "AccessManager",
  ],
  inspector: [
    "QRVerificationNode",
    "AccessManager",
  ],
  onboarding: [
    "AccessManager",
  ],
};
