import { CONFIG } from "./contracts.js";

const backdrop = () => document.getElementById("transaction-modal-backdrop");

function etherscanTxUrl(hash) {
  const base = CONFIG.chainId === 11155111
    ? "https://sepolia.etherscan.io"
    : "https://etherscan.io";
  return `${base}/tx/${hash}`;
}

function contractErrorMessage(error) {
  const message = error?.reason
    || error?.shortMessage
    || error?.info?.error?.message
    || error?.error?.message
    || error?.message
    || "La transacción no pudo completarse.";
  const reasonMappings = [
    // CommunityDAO
    ["CommunityDAO: Member already voted", "Ya emitiste tu voto en esta propuesta: cada miembro vota una sola vez."],
    ["CommunityDAO: User is not a registered consumer", "Necesitás estar registrado como vecino consumidor para participar en la DAO."],
    ["CommunityDAO: Voting period has ended", "La votación de esta propuesta ya cerró."],
    ["CommunityDAO: Did not reach minimum quorum", "La propuesta todavía no alcanzó el quórum mínimo de votos."],
    ["CommunityDAO: Proposal already executed", "Esta propuesta ya fue ejecutada."],
    ["CommunityDAO: Proposal was canceled", "Esta propuesta fue cancelada por su autor."],
    ["CommunityDAO: Proposal already reached quorum", "La propuesta ya alcanzó el quórum: no se puede cancelar una propuesta aprobada."],
    ["CommunityDAO: Only proposer can cancel", "Solo quien creó la propuesta puede cancelarla."],
    ["CommunityDAO: Cannot cancel executed proposal", "No se puede cancelar una propuesta ya ejecutada."],
    ["CommunityDAO: Voting period ended", "La votación ya cerró: la propuesta no se puede cancelar."],
    ["CommunityDAO: Invalid proposal", "La propuesta indicada no existe en la DAO."],
    ["CommunityDAO: Invalid action target", "La propuesta apunta a una dirección de contrato inválida."],
    ["Acceso denegado: Solo la DAO puede ejecutar esto", "Esta acción solo puede ejecutarla la DAO a través de una propuesta aprobada."],
    ["La cuenta no es inspector", "Esa wallet no tiene el rol de inspector: no hay nada que revocar."],
    ["La cuenta no es productor", "Esa wallet no tiene el rol de productor: no hay nada que revocar."],
    ["Direccion de inspector invalida", "La dirección del inspector no es válida."],
    ["Ya estas registrado como consumidor", "Esta wallet ya está registrada como vecino consumidor."],
    // SharedAssetNFT y reservas
    ["Slot is already reserved", "Ese horario ya está reservado."],
    ["Reservation limit reached", "Ya tenés el máximo de 2 reservas activas para este activo."],
    ["Not a registered neighbor", "Tenés que estar registrado como vecino para realizar esta operación."],
    ["Slot is not in the future", "El slot seleccionado ya no está en el futuro."],
    ["Slot not started", "El slot todavía no comenzó."],
    ["Slot already ended", "El slot ya finalizó."],
    ["Reservation already completed", "Esta reserva ya fue completada."],
    ["Not reservation owner", "Solo quien reservó el slot puede realizar esta operación."],
    // EnergyMarket
    ["Listing not active", "Esa oferta ya no está activa: se vendió por completo o fue cancelada."],
    ["Listing not found", "La oferta indicada no existe en el mercado."],
    ["Not the seller", "Solo quien publicó la oferta puede cancelarla."],
    ["Invalid amount", "La cantidad de kWh no es válida: tiene que ser mayor a cero y no superar lo disponible en la oferta."],
    ["Amount is zero", "La cantidad tiene que ser mayor a cero."],
    ["Price is zero", "El precio por kWh tiene que ser mayor a cero."],
    ["Trade not found", "Esa operación no existe en el historial del mercado."],
  ];
  const normalizedMessage = String(message).toLowerCase();
  const match = reasonMappings.find(([reason]) => normalizedMessage.includes(reason.toLowerCase()));
  return match ? match[1] : message;
}

export function confirmTransaction({ title, description, details = [] }) {
  const modal = backdrop();
  if (!modal) return Promise.resolve(false);

  document.getElementById("transaction-modal-title").textContent = title;
  document.getElementById("transaction-modal-description").textContent = description;
  const detailsContainer = document.getElementById("transaction-modal-details");
  detailsContainer.replaceChildren();
  for (const detail of details) {
    const row = document.createElement("div");
    const label = document.createElement("strong");
    label.textContent = `${detail.label}: `;
    row.append(label, document.createTextNode(String(detail.value)));
    detailsContainer.appendChild(row);
  }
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
    const message = contractErrorMessage(error);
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
