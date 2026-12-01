import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { ABI, ADDRESSES, getAddressExplorerUrl } from "../contracts.js";
import { createMeterQrPayload } from "./qr.js";
import { revokeProducer } from "./roles.js";
import { executeTransaction } from "../transactions.js";
import { renderSectionContractsFooter } from "./contractLinks.js";

const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;

// --- Filtros del historial del mercado (estado a nivel módulo, como en dao.js) ---------------
// `scope` decide qué se lee de la cadena (índices del contrato vs. historial completo), así que
// cambiarlo re-renderiza todo. El resto son filtros client-side sobre lo ya cargado.
let historyScope = "mine";        // "mine" | "all"
let historyRole = "all";          // "all" | "seller" | "buyer"
let historyListingStatus = "all"; // "all" | "0" | "1" | "2"
let historyFrom = "";             // "YYYY-MM-DD"
let historyTo = "";

let historyMovements = [];

const LISTING_STATUS = [
  { label: "Activa", color: "#19a974" },
  { label: "Vendida", color: "#2563eb" },
  { label: "Cancelada", color: "#dc2626" },
];

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

const formatDate = (seconds) =>
  Number(seconds) > 0 ? new Date(Number(seconds) * 1000).toLocaleString() : "—";

/// Etiqueta heurística de procedencia. No es una prueba: EnergyToken es fungible, así que nadie
/// puede demostrar que *estos* kWh salieron de *ese* panel. Lo que sí está registrado on-chain es
/// que al publicar el vendedor era productor certificado y cuánta energía llevaba generada.
function originLabel(listing) {
  if (!listing) return { text: "—", title: "Sin datos de la oferta." };
  if (!listing.sellerCertified) {
    return {
      text: "Reventa",
      title: "Al publicar, el vendedor no era un productor certificado: revende kWh que compró.",
    };
  }
  if (listing.sellerGeneratedAtList >= listing.initialAmount) {
    return {
      text: "Origen primario",
      title: `Productor certificado al publicar, con ${listing.sellerGeneratedAtList} kWh generados (≥ los ${listing.initialAmount} kWh ofertados).`,
    };
  }
  return {
    text: "Mixto",
    title: `Productor certificado, pero llevaba ${listing.sellerGeneratedAtList} kWh generados y ofertó ${listing.initialAmount} kWh: parte es reventa.`,
  };
}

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

// --- Historial -------------------------------------------------------------------------------

/// Arma la lista de movimientos: una fila por compra registrada, más las ofertas que todavía no
/// tuvieron ninguna venta (para que una oferta cancelada o sin compradores no quede invisible).
function buildMovements(trades, listingById, me) {
  const movements = trades.map((trade) => {
    const listingId = Number(trade.listingId);
    return {
      kind: "Compra",
      key: `t${Number(trade.tradeId)}`,
      label: `#${Number(trade.tradeId)}`,
      listingId,
      seller: trade.seller,
      buyer: trade.buyer,
      amount: trade.amount,
      pricePerKwh: trade.pricePerKwh,
      totalPaid: trade.totalPaid,
      timestamp: Number(trade.timestamp),
      listing: listingById.get(listingId),
    };
  });

  for (const listing of listingById.values()) {
    if (Number(listing.tradeCount) > 0) continue;
    if (historyScope === "mine" && listing.seller.toLowerCase() !== me.toLowerCase()) continue;
    movements.push({
      kind: Number(listing.status) === 2 ? "Cancelada" : "Publicación",
      key: `l${listing.id}`,
      label: "—",
      listingId: listing.id,
      seller: listing.seller,
      buyer: null,
      amount: listing.initialAmount,
      pricePerKwh: listing.pricePerKwh,
      totalPaid: null,
      timestamp: Number(listing.createdAt),
      listing,
    });
  }

  return movements.sort((a, b) => b.timestamp - a.timestamp);
}

/// Filtros que no dependen del estado de la oferta: se aplican también para contar por estado.
function matchesBaseFilters(movement, me) {
  const mine = me.toLowerCase();
  const isSeller = movement.seller.toLowerCase() === mine;
  const isBuyer = Boolean(movement.buyer) && movement.buyer.toLowerCase() === mine;

  if (historyRole === "seller" && !isSeller) return false;
  if (historyRole === "buyer" && !isBuyer) return false;

  if (historyFrom) {
    const from = new Date(`${historyFrom}T00:00:00`).getTime() / 1000;
    if (movement.timestamp < from) return false;
  }
  if (historyTo) {
    const to = new Date(`${historyTo}T23:59:59`).getTime() / 1000;
    if (movement.timestamp > to) return false;
  }

  return true;
}

function matchesStatusFilter(movement) {
  if (historyListingStatus === "all") return true;
  return Number(movement.listing?.status ?? -1) === Number(historyListingStatus);
}

function historyRowsHtml(movements, me) {
  const mine = me.toLowerCase();
  return movements.map((movement) => {
    const listing = movement.listing;
    const statusIndex = Number(listing?.status ?? 0);
    const status = LISTING_STATUS[statusIndex] || { label: "—", color: "#64748b" };
    const origin = originLabel(listing);
    const generatorLink = listing?.generatorAtList && listing.generatorAtList !== ethers.ZeroAddress
      ? getAddressExplorerUrl(listing.generatorAtList)
      : null;
    const isSeller = movement.seller.toLowerCase() === mine;
    const isBuyer = Boolean(movement.buyer) && movement.buyer.toLowerCase() === mine;

    return `<tr>
      <td>${movement.label}</td>
      <td>#${movement.listingId}</td>
      <td>${movement.kind}</td>
      <td title="${escapeHtml(movement.seller)}">${short(movement.seller)}${isSeller ? " <strong>(Vos)</strong>" : ""}</td>
      <td title="${escapeHtml(movement.buyer || "")}">${movement.buyer ? `${short(movement.buyer)}${isBuyer ? " <strong>(Vos)</strong>" : ""}` : "—"}</td>
      <td>${movement.amount}</td>
      <td>${ethers.formatEther(movement.pricePerKwh)} CCREDIT</td>
      <td>${movement.totalPaid === null ? "—" : `${ethers.formatEther(movement.totalPaid)} CCREDIT`}</td>
      <td>${formatDate(movement.timestamp)}</td>
      <td><span style="color: ${status.color}; font-weight: bold;">${status.label}</span></td>
      <td title="${escapeHtml(origin.title)}">${generatorLink ? `<a href="${generatorLink}" target="_blank" rel="noopener">${origin.text}</a>` : origin.text}</td>
    </tr>`;
  }).join("");
}

function emptyHistoryMessage() {
  if (historyFrom || historyTo || historyListingStatus !== "all" || historyRole !== "all") {
    return "No hay operaciones que coincidan con los filtros seleccionados.";
  }
  return historyScope === "mine"
    ? "Todavía no compraste ni vendiste energía en el mercado."
    : "Todavía no hay operaciones registradas en el mercado del barrio.";
}

function renderHistorySection(me) {
  const base = historyMovements.filter((movement) => matchesBaseFilters(movement, me));
  const visible = base.filter(matchesStatusFilter);

  const counts = LISTING_STATUS.map(
    (_, index) => base.filter((movement) => Number(movement.listing?.status ?? -1) === index).length,
  );

  const rows = historyRowsHtml(visible, me);

  return `
    <section>
      <div class="history-filter-bar">
        <div>
          <h2 style="margin-bottom: .2rem;">Historial del mercado</h2>
          <p class="legend" style="margin: 0;">
            Cada compra queda registrada on-chain con comprador, cantidad, precio y fecha.
            Filtrá por alcance, rol, estado de la oferta o rango de fechas.
          </p>
        </div>
        <div class="history-filter-controls">
          <div class="history-filter-buttons" role="group" aria-label="Filtrar por alcance">
            <button type="button" id="market-scope-mine" class="${historyScope === "mine" ? "active" : ""}">Mis operaciones</button>
            <button type="button" id="market-scope-all" class="${historyScope === "all" ? "active" : ""}">Historial completo</button>
          </div>
          <select id="market-filter-role" class="history-status-select" aria-label="Filtrar por rol">
            <option value="all" ${historyRole === "all" ? "selected" : ""}>Todos los roles</option>
            <option value="seller" ${historyRole === "seller" ? "selected" : ""}>Vendí</option>
            <option value="buyer" ${historyRole === "buyer" ? "selected" : ""}>Compré</option>
          </select>
          <select id="market-filter-status" class="history-status-select" aria-label="Filtrar por estado de la oferta">
            <option value="all" ${historyListingStatus === "all" ? "selected" : ""}>Todos los estados (${base.length})</option>
            ${LISTING_STATUS.map((status, index) => `
              <option value="${index}" ${historyListingStatus === String(index) ? "selected" : ""}>${status.label} (${counts[index]})</option>
            `).join("")}
          </select>
        </div>
      </div>
      <div class="history-filter-controls" style="margin-bottom: .75rem;">
        <label class="legend" style="margin: 0;">Desde
          <input type="date" id="market-filter-from" class="history-status-select" value="${escapeHtml(historyFrom)}">
        </label>
        <label class="legend" style="margin: 0;">Hasta
          <input type="date" id="market-filter-to" class="history-status-select" value="${escapeHtml(historyTo)}">
        </label>
        <span class="legend" style="margin: 0;" id="market-history-count">Mostrando ${visible.length} de ${historyMovements.length} operaciones.</span>
      </div>
      <div style="overflow-x: auto;">
        <table>
          <thead>
            <tr>
              <th>#</th><th>Oferta</th><th>Tipo</th><th>Vendedor</th><th>Comprador</th>
              <th>kWh</th><th>Precio/kWh</th><th>Total</th><th>Fecha</th><th>Estado oferta</th><th>Origen</th>
            </tr>
          </thead>
          <tbody id="market-history-body">
            ${rows || `<tr><td colspan="11" style="text-align: center; color: #64748b;">${emptyHistoryMessage()}</td></tr>`}
          </tbody>
        </table>
      </div>
    </section>`;
}

/// Re-render local de la tabla: evita volver a leer la cadena al cambiar un filtro client-side.
function refreshHistoryTable(root, me) {
  const body = root.querySelector("#market-history-body");
  if (!body) return;

  const base = historyMovements.filter((movement) => matchesBaseFilters(movement, me));
  const visible = base.filter(matchesStatusFilter);

  body.innerHTML = historyRowsHtml(visible, me)
    || `<tr><td colspan="11" style="text-align: center; color: #64748b;">${emptyHistoryMessage()}</td></tr>`;

  const counter = root.querySelector("#market-history-count");
  if (counter) counter.textContent = `Mostrando ${visible.length} de ${historyMovements.length} operaciones.`;

  // Actualiza los contadores de las etiquetas sin reconstruir el select (no pierde el foco).
  const statusSelect = root.querySelector("#market-filter-status");
  if (statusSelect) {
    statusSelect.options[0].textContent = `Todos los estados (${base.length})`;
    LISTING_STATUS.forEach((status, index) => {
      const option = statusSelect.options[index + 1];
      if (option) {
        option.textContent = `${status.label} (${base.filter((m) => Number(m.listing?.status ?? -1) === index).length})`;
      }
    });
  }
}

function attachHistoryListeners(root, me, reload) {
  const local = () => refreshHistoryTable(root, me);

  const mineButton = root.querySelector("#market-scope-mine");
  const allButton = root.querySelector("#market-scope-all");
  // Cambiar el alcance cambia qué se lee de la cadena, así que acá sí se recarga.
  if (mineButton) mineButton.onclick = () => { historyScope = "mine"; reload(); };
  if (allButton) allButton.onclick = () => { historyScope = "all"; reload(); };

  const roleSelect = root.querySelector("#market-filter-role");
  if (roleSelect) roleSelect.onchange = () => { historyRole = roleSelect.value; local(); };

  const statusSelect = root.querySelector("#market-filter-status");
  if (statusSelect) statusSelect.onchange = () => { historyListingStatus = statusSelect.value; local(); };

  const fromInput = root.querySelector("#market-filter-from");
  if (fromInput) fromInput.onchange = () => { historyFrom = fromInput.value; local(); };

  const toInput = root.querySelector("#market-filter-to");
  if (toInput) toInput.onchange = () => { historyTo = toInput.value; local(); };
}

// --- Render principal ------------------------------------------------------------------------

export async function render(root) {
  const { EnergyToken: token, EnergyMarket: market, SolarGenerator: generator, CommunityCredit: credit } = window.state.contracts;
  const me = window.state.account;
  const verifierAddress = await token.verifier();
  const verifier = new ethers.Contract(verifierAddress, ABI.Verifier, window.state.signer);
  const [balance, certified, count, summary] = await Promise.all([
    token.balanceOf(me),
    verifier.isCertified(me),
    market.nextListingId(),
    market.marketSummary(me),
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
    const [generationSummary, milestoneStep] = await Promise.all([
      generator.generationSummary(me),
      generator.KWH_PER_MILESTONE(),
    ]);
    started = generationSummary.clockStartedAt > 0n;
    pending = generationSummary.pending;
    dripped = generationSummary.generated;
    drips = generationSummary.drips;
    milestones = generationSummary.milestones;
    kwhToNext = generationSummary.kwhToNext;
    lastDrip = generationSummary.lastDrip;
    kwhPerMilestone = milestoneStep;
  }

  // Ofertas: se leen todas porque cada operación del historial necesita el estado y la
  // procedencia de la oferta que le dio origen.
  const rawListings = await Promise.all([...Array(Number(count)).keys()].map((id) => market.listings(id)));
  const listingById = new Map();
  rawListings.forEach((listing, id) => {
    listingById.set(id, {
      id,
      seller: listing.seller,
      status: Number(listing.status),
      sellerCertified: listing.sellerCertified,
      amount: listing.amount,
      initialAmount: listing.initialAmount,
      pricePerKwh: listing.pricePerKwh,
      createdAt: listing.createdAt,
      closedAt: listing.closedAt,
      tradeCount: listing.tradeCount,
      generatorAtList: listing.generatorAtList,
      sellerGeneratedAtList: listing.sellerGeneratedAtList,
    });
  });
  const listings = [...listingById.values()].filter((listing) => listing.status === 0 && listing.amount > 0n);

  // Operaciones: con alcance "mis operaciones" se usan los índices del contrato en vez de
  // barrer todo el historial.
  let tradeIds;
  if (historyScope === "mine") {
    const [asSeller, asBuyer] = await Promise.all([market.tradesOfSeller(me), market.tradesOfBuyer(me)]);
    tradeIds = [...new Set([...asSeller, ...asBuyer].map(Number))].sort((a, b) => a - b);
  } else {
    tradeIds = [...Array(Number(await market.tradeCount())).keys()];
  }
  const trades = await Promise.all(tradeIds.map(async (id) => {
    const trade = await market.getTrade(id);
    return {
      tradeId: id,
      listingId: trade.listingId,
      seller: trade.seller,
      timestamp: trade.timestamp,
      buyer: trade.buyer,
      amount: trade.amount,
      pricePerKwh: trade.pricePerKwh,
      totalPaid: trade.totalPaid,
    };
  }));
  historyMovements = buildMovements(trades, listingById, me);

  const rows = listings.map((listing) => {
    const isMine = listing.seller.toLowerCase() === me.toLowerCase();
    return `<tr${isMine ? ' class="my-listing" style="background:rgba(25,169,116,.12)"' : ""}>
    <td>#${listing.id}</td>
    <td title="${escapeHtml(listing.seller)}">${short(listing.seller)}${isMine ? ' <strong style="color:#19a974">(Vos)</strong>' : ""}</td>
    <td>${listing.amount}</td>
    <td>${ethers.formatEther(listing.pricePerKwh)} CCREDIT</td>
    <td>${isMine
      ? `<button data-cancel="${listing.id}">Cancelar</button>`
      : `<div class="buy-controls">
           <input type="number" min="1" max="${listing.amount}" step="1" value="${listing.amount}"
                  id="q${listing.id}" data-buy-input="${listing.id}" aria-describedby="buy-hint-${listing.id}">
           <button data-buy="${listing.id}">Comprar</button>
           <small class="buy-hint" id="buy-hint-${listing.id}" role="status">Máximo ${listing.amount} kWh.</small>
         </div>`}</td>
  </tr>`;
  }).join("");

  root.innerHTML = `
    <section>
      <p class="eyebrow">Saldo on-chain</p>
      <div class="dashboard-grid">
        <div class="metric"><span>EnergyTokens disponibles</span><strong>${balance.toString()} kWh</strong></div>
        <div class="metric"><span>Estado del productor</span><strong>${certified ? "Certificado" : "No certificado"}</strong></div>
        <div class="metric"><span>Ofertas activas</span><strong>${listings.length}</strong></div>
      </div>
    </section>
    <section>
      <h2>Mi actividad en el mercado</h2>
      <div class="dashboard-grid">
        <div class="metric"><span>kWh vendidos</span><strong>${summary.soldKwh.toString()} kWh</strong></div>
        <div class="metric"><span>kWh comprados</span><strong>${summary.boughtKwh.toString()} kWh</strong></div>
        <div class="metric"><span>CCREDIT ganados</span><strong>${ethers.formatEther(summary.earned)}</strong></div>
        <div class="metric"><span>CCREDIT gastados</span><strong>${ethers.formatEther(summary.spent)}</strong></div>
      </div>
      <p class="legend">
        Publicaste ${summary.listingsCreated.toString()} oferta(s), ${summary.activeListings.toString()} activa(s).
        Participaste en ${summary.tradesAsSeller.toString()} venta(s) y ${summary.tradesAsBuyer.toString()} compra(s).
      </p>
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
    </section>
    ${renderHistorySection(me)}`;

  if (!certified) renderMeterQr(root, me);

  const panelEnergy = document.getElementById("panel-energy") || root.closest("section") || root;
  renderSectionContractsFooter(panelEnergy, "energy", {
    extraContracts: verifierAddress ? [{ key: "TokenVerifier", name: `Verifier (${verifierAddress.slice(0, 6)}…${verifierAddress.slice(-4)})`, address: verifierAddress }] : [],
  });

  const amount = (selector) => BigInt(root.querySelector(selector).value || 0);
  const refresh = () => render(root);

  attachHistoryListeners(root, me, refresh);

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
        description: "Se registrará una oferta P2P con la cantidad y el precio indicados, junto con la traza de procedencia de la energía.",
        details: [
          { label: "Cantidad", value: `${quantity} kWh` },
          { label: "Precio", value: `${root.querySelector("#sellPrice").value || "0"} CCREDIT por kWh` },
        ],
        createTransaction: () => market.createListing(quantity, price),
        onConfirmed: refresh,
      });
    };
  }

  // Validación de la cantidad a comprar. La oferta no puede vender más kWh de los que le quedan,
  // así que el botón se bloquea antes de pedir una firma que la cadena iba a rechazar igual.
  const buyFields = new Map();
  listings.forEach((listing) => {
    const input = root.querySelector(`[data-buy-input="${listing.id}"]`);
    const button = root.querySelector(`[data-buy="${listing.id}"]`);
    const hint = root.querySelector(`#buy-hint-${listing.id}`);
    if (!input || !button || !hint) return;

    const showError = (message) => {
      button.disabled = Boolean(message);
      input.classList.toggle("input-error", Boolean(message));
      hint.classList.toggle("buy-hint-error", Boolean(message));
      hint.textContent = message || `Máximo ${listing.amount} kWh.`;
    };

    const validate = () => {
      // Un <input type="number"> devuelve "" ante texto inválido ("1e5", "-", "1.5"…).
      const raw = input.value.trim();
      if (!/^\d+$/.test(raw)) {
        showError("Ingresá una cantidad entera de kWh.");
        return false;
      }
      const quantity = BigInt(raw);
      if (quantity === 0n) {
        showError("La cantidad mínima es 1 kWh.");
        return false;
      }
      if (quantity > listing.amount) {
        showError(`La oferta #${listing.id} solo tiene ${listing.amount} kWh disponibles.`);
        return false;
      }
      showError("");
      return true;
    };

    input.oninput = validate;
    buyFields.set(listing.id, { validate, showError });
    validate();
  });

  root.querySelectorAll("[data-buy]").forEach((button) => {
    button.onclick = async () => {
      const listing = listings.find((item) => item.id === Number(button.dataset.buy));
      const field = buyFields.get(listing.id);
      if (field && !field.validate()) return;
      const quantity = amount(`#q${listing.id}`);

      // Otra compra pudo haber vaciado la oferta desde que se renderizó la tabla: se revalida
      // contra la cadena para no mandar una transacción condenada a revertir.
      const fresh = await market.listings(listing.id);
      if (Number(fresh.status) !== 0 || fresh.amount < quantity) {
        field?.showError(
          Number(fresh.status) !== 0
            ? `La oferta #${listing.id} ya no está activa. Actualizando la tabla…`
            : `La oferta #${listing.id} ahora solo tiene ${fresh.amount} kWh. Actualizando la tabla…`,
        );
        await refresh();
        return;
      }

      const total = quantity * listing.pricePerKwh;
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
        description: "Pagarás con CCREDIT al vendedor y recibirás los EnergyTokens indicados. La operación queda registrada en el historial del mercado.",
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
      description: "Retirarás la oferta de energía de la tabla activa. Queda registrada como cancelada en el historial.",
      details: [{ label: "Oferta", value: `#${button.dataset.cancel}` }, { label: "Contrato", value: "EnergyMarket" }],
      createTransaction: () => market.cancelListing(button.dataset.cancel),
      onConfirmed: refresh,
    });
  });
}
