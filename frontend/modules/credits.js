import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { ADDRESSES, CONFIG } from "../contracts.js";
import { executeTransaction } from "../transactions.js";
import { renderSectionContractsFooter } from "./contractLinks.js";
import { refreshServicesCreditBalance } from "./services.js";

let contract = null;
let userAccount = null;
let provider = null;
let tokensPerEth = 0n;
let purchaseReady = false;

export async function initCreditsModule(state) {
  contract = state.contracts.CommunityCredit;
  userAccount = state.account;
  provider = state.provider;

  const form = document.getElementById("purchase-credits-form");
  if (form && !form.dataset.listenerAttached) {
    form.dataset.listenerAttached = "true";
    form.addEventListener("submit", handlePurchase);
  }

  const amountInput = document.getElementById("purchase-credits-amount");
  if (amountInput && !amountInput.dataset.listenerAttached) {
    amountInput.dataset.listenerAttached = "true";
    amountInput.addEventListener("input", updateEstimate);
  }

  setPurchaseReady(false);
  try {
    const network = await provider.getNetwork();
    if (Number(network.chainId) !== CONFIG.chainId) {
      throw new Error("Conectá MetaMask a Sepolia para consultar CommunityCredit.");
    }

    const code = await provider.getCode(ADDRESSES.CommunityCredit);
    if (code === "0x") {
      throw new Error("No hay un contrato desplegado en la dirección configurada para CommunityCredit.");
    }

    await updatePurchaseInfo();
    setPurchaseReady(true);
    document.getElementById("purchase-credits-status").textContent = "";
  } catch (error) {
    console.error("No se pudo validar CommunityCredit:", error);
    setPurchaseUnavailable(error);
  }
}

async function updatePurchaseInfo() {
  const [name, symbol, decimals, accessManager, balance, rate, totalSupply, maxSupply] = await Promise.all([
    contract.name(),
    contract.symbol(),
    contract.decimals(),
    contract.accessManager(),
    contract.balanceOf(userAccount),
    contract.TOKENS_PER_ETH(),
    contract.totalSupply(),
    contract.maxSupply(),
  ]);

  const decimalPlaces = Number(decimals);
  if (name !== "Community Credit") throw new Error(`El token reporta un nombre inesperado: "${name}".`);
  if (symbol !== "CCREDIT") throw new Error(`El token reporta un símbolo inesperado: "${symbol}".`);
  if (decimalPlaces !== 18) throw new Error(`El token reporta ${decimalPlaces} decimales; se esperaban 18.`);
  if (rate !== 10_000n) {
    throw new Error("El tipo de cambio del contrato no coincide con el esperado (10.000 CCREDIT por ETH).");
  }
  if (accessManager.toLowerCase() !== ADDRESSES.AccessManager.toLowerCase()) {
    throw new Error("El CommunityCredit desplegado referencia otro AccessManager.");
  }
  if (totalSupply > maxSupply) {
    throw new Error("El supply actual de CommunityCredit supera el máximo configurado.");
  }

  tokensPerEth = rate;

  document.getElementById("purchase-credits-balance").textContent =
    `${Number(ethers.formatUnits(balance, decimalPlaces)).toFixed(2)} CCREDIT`;
  document.getElementById("purchase-credits-rate").textContent =
    `${ethers.formatUnits(rate, 0)} CCREDIT / ETH`;
  document.getElementById("purchase-credits-supply").textContent =
    `${Number(ethers.formatUnits(maxSupply - totalSupply, decimalPlaces)).toLocaleString("es-AR")} CCREDIT`;

  renderSectionContractsFooter(document.getElementById("panel-credits"), "credits");
  updateEstimate();
}

function updateEstimate() {
  const input = document.getElementById("purchase-credits-amount");
  const estimate = document.getElementById("purchase-credits-estimate");
  if (!input || !estimate) return;

  if (!purchaseReady) {
    estimate.textContent = "No se pudo validar el contrato. La compra está bloqueada.";
    return;
  }
  if (!input.value || !input.checkValidity()) {
    estimate.textContent = "Ingresá un monto para estimar los CCREDIT que recibirás.";
    return;
  }

  const ethAmount = ethers.parseUnits(input.value, 18);
  const tokenAmount = ethAmount * tokensPerEth;
  estimate.textContent = `Recibirás aproximadamente ${ethers.formatUnits(tokenAmount, 18)} CCREDIT.`;
}

async function handlePurchase(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const amountInput = document.getElementById("purchase-credits-amount");
  const status = document.getElementById("purchase-credits-status");
  if (!purchaseReady) {
    status.textContent = "La compra está bloqueada porque no se pudo validar el contrato CommunityCredit.";
    return;
  }
  if (!form.reportValidity()) return;

  let ethAmount;
  try {
    ethAmount = ethers.parseUnits(amountInput.value, 18);
  } catch (error) {
    console.error("Monto ETH inválido para comprar CCREDIT:", error);
    status.textContent = "Ingresá un monto de ETH válido con hasta 18 decimales.";
    return;
  }
  if (ethAmount <= 0n) {
    status.textContent = "El monto debe ser mayor a cero.";
    return;
  }

  const tokenAmount = ethAmount * tokensPerEth;
  const purchased = await executeTransaction({
    title: "Comprar CommunityCredit",
    description: "Enviarás ETH al contrato CommunityCredit y recibirás CCREDIT al tipo de cambio fijo.",
    details: [
      { label: "ETH enviado", value: `${ethers.formatEther(ethAmount)} ETH` },
      { label: "CCREDIT estimados", value: `${ethers.formatUnits(tokenAmount, 18)} CCREDIT` },
    ],
    createTransaction: () => contract.buyTokens({ value: ethAmount }),
    onConfirmed: async () => {
      try {
        await Promise.all([
          updatePurchaseInfo(),
          refreshServicesCreditBalance(),
        ]);
      } catch (error) {
        console.error("La compra se confirmó, pero no se pudo actualizar el panel:", error);
        setPurchaseUnavailable(error);
        document.getElementById("purchase-credits-status").textContent =
          "La transacción se confirmó, pero no se pudo validar el contrato después de la compra. No realices otra compra hasta verificar la dirección desplegada.";
      }
    },
  });

  if (purchased) {
    amountInput.value = "";
    if (purchaseReady) status.textContent = "Compra confirmada.";
    updateEstimate();
  }
}

function setPurchaseReady(ready) {
  purchaseReady = ready;
  const submitButton = document.querySelector("#purchase-credits-form button[type='submit']");
  if (submitButton) submitButton.disabled = !ready;
  updateEstimate();
}

function setPurchaseUnavailable(error) {
  setPurchaseReady(false);
  document.getElementById("purchase-credits-balance").textContent = "No disponible";
  document.getElementById("purchase-credits-rate").textContent = "No disponible";
  document.getElementById("purchase-credits-supply").textContent = "No disponible";

  const details = error?.shortMessage || error?.message || "Error desconocido";
  document.getElementById("purchase-credits-status").textContent =
    `No se pudo validar CommunityCredit en ${ADDRESSES.CommunityCredit}: ${details} La compra quedó bloqueada.`;
}
