// ÚNICO lugar a tocar después de cada deploy en Remix: pegar las direcciones.
export const CONFIG = { chainId: 11155111 }; // 11155111 = Sepolia

export const ADDRESSES = {
  Mockverifier: "0x7cA6355300dc52b8E05C62970a3f302d2d38cB7E",
  EnergyToken:  "0x71A1E0264a65caCeea5498998F037C3A175129eA",
  EnergyMarket: "0xdf0fA6F825e78ee3c73cFd3D4325EAf815638766",
};

// ABIs mínimos (solo lo que usa la dApp). Si cambiás una firma en Solidity, actualizala acá.
export const ABI = {
  EnergyToken: [
    "function balanceOf(address) view returns (uint256)",
    "function allowance(address,address) view returns (uint256)",
    "function verifier() view returns (address)",
    "function mint(uint256)",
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
  // Lo cumplen MockVerifier y el futuro QRVerificationNode
  Verifier: ["function isCertified(address) view returns (bool)"],
};
