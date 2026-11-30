import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { ABI, ADDRESSES } from "../contracts.js";
import { createMeterQrPayload } from "./qr.js";
import { revokeProducer } from "./roles.js";
import { executeTransaction } from "../transactions.js";
import { renderSectionContractsFooter } from "./contractLinks.js";

const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;

function renderMeterQr(root, account) {
  const section = document.createElement("section");
  section.innerHTML = `
    <h2>QR del medidor</h2>
    <p>Generá un QR con el identificador de este medidor y la wallet del productor.</p>
    <div class="meter-controls">
      <label>ID del medidor <input data-meter-id type="text" maxlength="64" value="MED-${account.slice(2, 8).toUpperCase()}"></label>
      <button data-generate-meter-qr>Generar QR</button>
    </div>
    <div data-meter-qr hidden></div>
    <p data-meter-qr-payload class="legend"></p>`;
  root.appendChild(section);

  const meterIdInput = section.querySelector("[data-meter-id]");
  const qrContainer = section.querySelector("[data-meter-qr]");
  const payloadLabel = section.querySelector("[data-meter-qr-payload]");
  section.querySelector("[data-generate-meter-qr]").onclick = () => {
    const meterId = meterIdInput.value.trim();
    if (!meterId) {
      payloadLabel.textContent = "Ingresá un ID de medidor.";
      return;
    }
    if (!window.QRCode) {
      payloadLabel.textContent = "No se pudo cargar el generador QR.";
      return;
    }
    const payload = createMeterQrPayload(account, meterId);
    qrContainer.innerHTML = "";
    new window.QRCode(qrContainer, {
      text: payload,
      width: 220,
      height: 220,
      correctLevel: window.QRCode.CorrectLevel.M,
    });
    qrContainer.hidden = false;
    payloadLabel.textContent = `QR listo para ${meterId}. Wallet: ${account}`;
  };
}

export async function render(root) {
  const { EnergyToken: token, EnergyMarket: market, SolarGenerator: generator, CommunityCredit: credit } = window.state.contracts;
  const me = window.state.account;
  const verifierAddress = await token.verifier();
  const verifier = new ethers.Contract(verifierAddress, ABI.Verifier, window.state.signer);
  const [balance, certified, count] = await Promise.all([
    token.balanceOf(me),
    verifier.isCertified(me),
    market.nextListingId(),
  ]);

  const indicator = document.getElementById("energy-indicator");
  if (indicator) {
    indicator.textContent = `${balance.toString()} kWh disponibles`;
    indicator.style.display = "inline-block";
  }

  // Registro de dripping del productor: lo que se fue generando y los hitos ya alcanzados.
  let started = false;
  let pending = 0n;
  let dripped = 0n;
  let drips = 0n;
  let milestones = 0n;
  let kwhToNext = 0n;
  let lastDrip = 0n;
  let kwhPerMilestone = 0n;
  if (certified) {
    const [summary, milestoneStep] = await Promise.all([
      generator.generationSummary(me),
      generator.KWH_PER_MILESTONE(),
    ]);
    started = summary.clockStartedAt > 0n;
    pending = summary.pending;
    dripped = summary.generated;
    drips = summary.drips;
    milestones = summary.milestones;
    kwhToNext = summary.kwhToNext;
    lastDrip = summary.lastDrip;
    kwhPerMilestone = milestoneStep;
  }

  const all = await Promise.all([...Array(Number(count)).keys()].map((id) => market.listings(id)));
  const listings = all
    .map((listing, id) => ({ id, seller: listing.seller, amount: listing.amount, price: listing.pricePerKwh }))
    .filter((listing) => listing.amount > 0n);

  const rows = listings.map((listing) => `<tr>
    <td>#${listing.id}</td>
    <td>${short(listing.seller)}</td>
    <td>${listing.amount}</td>
    <td>${ethers.formatEther(listing.price)} CCREDIT</td>
    <td>${listing.seller.toLowerCase() === me.toLowerCase()
      ? `<button data-cancel="${listing.id}">Cancelar</button>`
      : `<input type="number" min="1" max="${listing.amount}" value="${listing.amount}" id="q${listing.id}"><button data-buy="${listing.id}">Comprar</button>`}</td>
  </tr>`).join("");

  root.innerHTML = `
    <section>
      <p class="eyebrow">Saldo on-chain</p>
      <div class="dashboard-grid">
        <div class="metric"><span>EnergyTokens disponibles</span><strong>${balance.toString()} kWh</strong></div>
        <div class="metric"><span>Estado del productor</span><strong>${certified ? "Certificado" : "No certificado"}</strong></div>
        <div class="metric"><span>Ofertas activas</span><strong>${listings.length}</strong></div>
      </div>
    </section>
    ${certified ? `<section>
      <h2>Generación on-chain</h2>
      <p>${started ? `Energía acumulada pendiente: <b>${pending.toString()}</b> kWh.` : "El reloj de generación todavía no empezó."}</p>
      ${started ? `<div class="dashboard-grid">
        <div class="metric"><span>Generado (dripping)</span><strong>${dripped.toString()} kWh</strong></div>
        <div class="metric"><span>Tramos reclamados</span><strong>${drips.toString()}</strong></div>
        <div class="metric"><span>Hitos de ${kwhPerMilestone.toString()} kWh</span><strong>${milestones.toString()}</strong></div>
        <div class="metric"><span>Para el próximo hito</span><strong>${kwhToNext.toString()} kWh</strong></div>
      </div>
      <p class="legend">Cada reclamo registra on-chain la ventana generada (desde / hasta). Al completar un hito se habilita un GreenCertificate, que se reclama con botón desde la sección Certificados.${
        lastDrip > 0n ? ` Último tramo: ${new Date(Number(lastDrip) * 1000).toLocaleString()}.` : ""
      }</p>` : ""}
      <button id="claim" ${started && pending === 0n ? "disabled" : ""}>${started ? "Reclamar energía" : "Iniciar generación"}</button>
    </section>
    <section>
      <h2>Vender EnergyTokens</h2>
      <input id="sellAmt" type="number" min="1" placeholder="kWh">
      <input id="sellPrice" type="text" placeholder="CCREDIT por kWh">
      <button id="sell">Publicar oferta</button>
    </section>` : ""}
    <section>
      <h2>Consumir EnergyTokens</h2>
      <input id="burnAmt" type="number" min="1" placeholder="kWh"><button id="burn">Quemar</button>
    </section>
    ${certified ? `<section>
      <h2>Salir del rol de productor</h2>
      <p>Se revocará el rol y se liberará el medidor para una futura certificación.</p>
      <button id="revoke-producer">Dejar de ser productor</button>
    </section>` : ""}
    <section>
      <h2>Ofertas activas</h2>
      ${rows ? `<table><tr><th>ID</th><th>Vendedor</th><th>kWh</th><th>Precio/kWh</th><th></th></tr>${rows}</table>` : "<p>No hay ofertas.</p>"}
    </section>`;

  if (!certified) renderMeterQr(root, me);

  const panelEnergy = document.getElementById("panel-energy") || root.closest("section") || root;
  renderSectionContractsFooter(panelEnergy, "energy", {
    extraContracts: verifierAddress ? [{ key: "TokenVerifier", name: `Verifier (${verifierAddress.slice(0, 6)}…${verifierAddress.slice(-4)})`, address: verifierAddress }] : [],
  });

  const amount = (selector) => BigInt(root.querySelector(selector).value || 0);
  const refresh = () => render(root);

  const claim = root.querySelector("#claim");
  if (claim) {
    claim.onclick = () => executeTransaction({
      title: started ? "Reclamar energía" : "Iniciar generación",
      description: started
        ? "Se reclamará la energía acumulada on-chain y se acuñará en tu balance de EnergyTokens."
        : "Se iniciará el reloj de generación on-chain asociado al generador configurado.",
      details: started
        ? [{ label: "Pendiente", value: `${pending.toString()} kWh` }, { label: "Contrato", value: "SolarGenerator" }]
        : [{ label: "Contrato", value: "SolarGenerator" }, { label: "Resultado", value: "Inicia el reloj de generación" }],
      createTransaction: () => generator.claimEnergy(),
      onConfirmed: refresh,
    });
  }

  const burn = root.querySelector("#burn");
  burn.onclick = () => {
    const quantity = amount("#burnAmt");
    executeTransaction({
      title: "Consumir EnergyTokens",
      description: "Se quemarán los EnergyTokens indicados y disminuirá tu saldo disponible.",
      details: [{ label: "Cantidad", value: `${quantity} kWh` }, { label: "Contrato", value: "EnergyToken" }],
      createTransaction: () => token.burn(quantity),
      onConfirmed: refresh,
    });
  };

  const revokeButton = root.querySelector("#revoke-producer");
  if (revokeButton) {
    revokeButton.onclick = () => {
      if (window.confirm("¿Querés dejar de ser productor y liberar tu medidor?")) revokeProducer();
    };
  }

  const sell = root.querySelector("#sell");
  if (sell) {
    sell.onclick = async () => {
      const quantity = amount("#sellAmt");
      const price = ethers.parseEther(root.querySelector("#sellPrice").value || "0");
      if ((await token.allowance(me, ADDRESSES.EnergyMarket)) < quantity) {
        const approved = await executeTransaction({
          title: "Autorizar el mercado",
          description: "Se permitirá que EnergyMarket use la cantidad de tokens que vas a publicar en la oferta.",
          details: [
            { label: "Cantidad autorizada", value: `${quantity} kWh` },
            { label: "Contrato", value: "EnergyToken.approve()" },
          ],
          createTransaction: () => token.approve(ADDRESSES.EnergyMarket, quantity),
        });
        if (!approved) return;
      }
      await executeTransaction({
        title: "Publicar oferta de energía",
        description: "Se registrará una oferta P2P con la cantidad y el precio indicados.",
        details: [
          { label: "Cantidad", value: `${quantity} kWh` },
          { label: "Precio", value: `${root.querySelector("#sellPrice").value || "0"} CCREDIT por kWh` },
        ],
        createTransaction: () => market.createListing(quantity, price),
        onConfirmed: refresh,
      });
    };
  }

  root.querySelectorAll("[data-buy]").forEach((button) => {
    button.onclick = async () => {
      const listing = listings.find((item) => item.id === Number(button.dataset.buy));
      const quantity = amount(`#q${listing.id}`);
      const total = quantity * listing.price;
      const marketAddress = await market.getAddress();
      if ((await credit.allowance(me, marketAddress)) < total) {
        const approved = await executeTransaction({
          title: "Autorizar CCREDIT",
          description: "Se permitirá que EnergyMarket transfiera los CCREDIT necesarios para comprar energía.",
          details: [
            { label: "Monto autorizado", value: `${ethers.formatEther(total)} CCREDIT` },
            { label: "Contrato", value: "CommunityCredit.approve()" },
          ],
          createTransaction: () => credit.approve(marketAddress, total),
        });
        if (!approved) return;
      }

      await executeTransaction({
        title: "Comprar EnergyTokens",
        description: "Pagarás con CCREDIT al vendedor y recibirás los EnergyTokens indicados.",
        details: [
          { label: "Oferta", value: `#${listing.id}` },
          { label: "Cantidad", value: `${quantity} kWh` },
          { label: "Total", value: `${ethers.formatEther(total)} CCREDIT` },
        ],
        createTransaction: () => market.buy(listing.id, quantity),
        onConfirmed: refresh,
      });
    };
  });

  root.querySelectorAll("[data-cancel]").forEach((button) => {
    button.onclick = () => executeTransaction({
      title: "Cancelar oferta",
      description: "Retirarás la oferta de energía de la tabla activa.",
      details: [{ label: "Oferta", value: `#${button.dataset.cancel}` }, { label: "Contrato", value: "EnergyMarket" }],
      createTransaction: () => market.cancelListing(button.dataset.cancel),
      onConfirmed: refresh,
    });
  });
}
