// ÚNICO lugar a tocar después de cada deploy en Remix: pegar las direcciones.
export const CONFIG = { chainId: 11155111 }; // 11155111 = Sepolia

export const ADDRESSES = {
  Mockverifier: "0x7cA6355300dc52b8E05C62970a3f302d2d38cB7E",// hay que sacarlo
  EnergyToken:  "0xF3CF6bDD059fE088bc131EEC2eE636c87296A25C",
  EnergyMarket: "0xc9F46FBA814F919e3E5cbe9502f57dc7926aeb49",
  AccessManager: "0x1143d28aa49FE0E95c4326B3a19E940c9DA5eC5f",
  QRVerificationNode: "", // Completar después de desplegar QRVerificationNode.
  SolarGenerator: "0x41EcE5dD6dFb75Dd007db80F555a93387CE6be60",
};

// ABIs mínimos (solo lo que usa la dApp). Si cambiás una firma en Solidity, actualizala acá.
export const ABI = {
  EnergyToken: [
    "function balanceOf(address) view returns (uint256)",
    "function allowance(address,address) view returns (uint256)",
    "function verifier() view returns (address)",
    "function burn(uint256)",
    "function approve(address,uint256) returns (bool)",
  ],
  EnergyMarket: [
    "function nextListingId() view returns (uint256)",
    "function listings(uint256) view returns (address seller, uint256 amount, uint256 pricePerKwh)",
    "function createListing(uint256,uint256) returns (uint256)",
    "function buy(uint256,uint256) payable",
    "function cancelListing(uint256)",
  ],
  // Lo cumplen MockVerifier y QRVerificationNode
  Verifier: ["function isCertified(address) view returns (bool)"],
  QRVerificationNode: [
    "function isCertified(address) view returns (bool)",
    "function certifyDevice(address producer, bytes32 deviceHash)",
    "function deviceOf(address producer) view returns (bytes32)",
    "function devices(bytes32 deviceHash) view returns (address producer, bool certified)",
  ],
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
    "function assignInspector(address account) external",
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