import { CONFIG } from "./contracts.js";

const backdrop = () => document.getElementById("transaction-modal-backdrop");

function etherscanTxUrl(hash) {
  const base = CONFIG.chainId === 11155111
    ? "https://sepolia.etherscan.io"
    : "https://etherscan.io";
  return `${base}/tx/${hash}`;
}

export function confirmTransaction({ title, description, details = [] }) {
  const modal = backdrop();
  if (!modal) return Promise.resolve(false);

  document.getElementById("transaction-modal-title").textContent = title;
  document.getElementById("transaction-modal-description").textContent = description;
  document.getElementById("transaction-modal-details").innerHTML = details
    .map((detail) => `<div><strong>${detail.label}:</strong> ${detail.value}</div>`)
    .join("");
  document.getElementById("transaction-modal-status").textContent = "";
  document.getElementById("transaction-modal-status").className = "";
  document.getElementById("transaction-modal-confirm").disabled = false;
  document.getElementById("transaction-modal-confirm").textContent = "Firmar con MetaMask";
  document.getElementById("transaction-modal-confirm").style.display = "";
  document.getElementById("transaction-modal-cancel").textContent = "Cancelar";
  modal.hidden = false;

  return new Promise((resolve) => {
    const cancel = document.getElementById("transaction-modal-cancel");
    const confirm = document.getElementById("transaction-modal-confirm");

    const finish = (accepted) => {
      cancel.onclick = null;
      confirm.onclick = null;
      modal.hidden = true;
      resolve(accepted);
    };

    cancel.onclick = () => finish(false);
    confirm.onclick = () => {
      confirm.disabled = true;
      confirm.textContent = "Procesando...";
      resolve(true);
    };
  });
}

export async function executeTransaction({ title, description, details = [], createTransaction, onConfirmed }) {
  const accepted = await confirmTransaction({ title, description, details });
  if (!accepted) return false;

  const status = document.getElementById("status");
  const modalStatus = document.getElementById("transaction-modal-status");
  const modal = backdrop();
  const cancel = document.getElementById("transaction-modal-cancel");
  const confirm = document.getElementById("transaction-modal-confirm");
  confirm.style.display = "none";
  cancel.textContent = "Cerrar";
  cancel.onclick = () => { modal.hidden = true; };
  if (status) status.className = "";

  try {
    if (window.ethereum) {
      const currentChainId = await window.ethereum.request({ method: "eth_chainId" });
      if (parseInt(currentChainId, 16) !== CONFIG.chainId) {
        throw new Error("Cambiá MetaMask a la red Sepolia antes de firmar esta operación.");
      }
    }
    if (modalStatus) {
      modalStatus.textContent = "Esperando tu firma en MetaMask...";
      modalStatus.className = "";
    }
    if (status) status.textContent = "Esperando firma en MetaMask...";

    const transaction = await createTransaction();
    if (modalStatus) modalStatus.textContent = "Transacción enviada. Esperando confirmación on-chain...";
    if (status) status.textContent = "Esperando confirmación on-chain...";

    const receipt = await transaction.wait();
    const hash = receipt?.hash || transaction.hash;
    const link = etherscanTxUrl(hash);

    if (modalStatus) {
      modalStatus.innerHTML = `<span class="transaction-success"><strong>Transacción confirmada.</strong></span><br><a href="${link}" target="_blank" rel="noopener noreferrer">Ver en Etherscan</a>`;
      modalStatus.className = "transaction-success";
    }
    if (status) {
      status.innerHTML = `Transacción confirmada. <a href="${link}" target="_blank" rel="noopener noreferrer">Ver en Etherscan</a>`;
    }

    if (onConfirmed) await onConfirmed();
    return true;
  } catch (error) {
    console.error("Error en transacción:", error);
    const message = error?.reason || error?.shortMessage || error?.message || "La transacción no pudo completarse.";
    if (modalStatus) {
      modalStatus.textContent = message;
      modalStatus.className = "transaction-error";
    }
    if (status) {
      status.textContent = message;
      status.className = "transaction-error";
    }
    return false;
  }
}
