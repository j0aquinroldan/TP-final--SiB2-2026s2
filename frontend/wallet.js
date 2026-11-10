import { BrowserProvider, Contract, formatEther, parseEther } from "https://cdn.jsdelivr.net/npm/ethers@6.13.4/+esm";
import { CONFIG, ADDRESSES, ABI } from "./contracts.js";

export { Contract, formatEther, parseEther };
export const state = { account: null, signer: null, contracts: {} };

export const setStatus = (msg) => (document.getElementById("status").textContent = msg);

export async function connect() {
  if (!window.ethereum) throw new Error("Instalá MetaMask");
  if (Object.values(ADDRESSES).some((a) => /^0x0+$/.test(a)))
    throw new Error("Pegá las direcciones desplegadas en contracts.js");

  let provider = new BrowserProvider(window.ethereum);
  await provider.send("eth_requestAccounts", []);
  if (Number((await provider.getNetwork()).chainId) !== CONFIG.chainId) {
    await provider.send("wallet_switchEthereumChain", [{ chainId: "0x" + CONFIG.chainId.toString(16) }]);
    provider = new BrowserProvider(window.ethereum);
  }
  state.signer = await provider.getSigner();
  state.account = await state.signer.getAddress();
  for (const name of ["EnergyToken", "EnergyMarket"])
    state.contracts[name] = new Contract(ADDRESSES[name], ABI[name], state.signer);

  window.ethereum.on?.("accountsChanged", () => location.reload());
  window.ethereum.on?.("chainChanged", () => location.reload());
}

// Envía una transacción, espera confirmación, muestra el estado y refresca la vista.
export async function sendTx(fn, onDone) {
  try {
    setStatus("Confirmá en MetaMask…");
    const tx = await fn();
    setStatus("Esperando confirmación…");
    await tx.wait();
    setStatus("✔ Listo");
    await onDone?.();
  } catch (e) {
    setStatus("✖ " + (e.reason || e.shortMessage || e.message));
  }
}
