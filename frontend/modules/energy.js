import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { ABI, ADDRESSES } from "../contracts.js";
import { createMeterQrPayload } from "./qr.js";
import { revokeProducer } from "./roles.js";

const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;
const simulationKey = (account) => `energy-meter-${account.toLowerCase()}`;
const defaultSimulation = () => ({
  active: true,
  productionRate: 2.4,
  consumptionRate: 1.1,
  generated: 0,
  consumed: 0,
  samples: Array.from({ length: 12 }, () => ({ generation: 0, consumption: 0 })),
  updatedAt: Date.now(),
});

let simulation = null;
let simulationAccount = null;
let simulationTimer = null;
let dashboardView = "meter";

function loadSimulation(account) {
  if (simulationAccount === account && simulation) return;
  simulationAccount = account;
  try {
    simulation = JSON.parse(localStorage.getItem(simulationKey(account))) || defaultSimulation();
  } catch (error) {
    console.error("No se pudo cargar la simulación del medidor:", error);
    simulation = defaultSimulation();
  }
}

function saveSimulation() {
  localStorage.setItem(simulationKey(simulationAccount), JSON.stringify(simulation));
}

function tickSimulation() {
  if (!simulation || !simulation.active) return;
  const elapsedHours = Math.max(0.01, (Date.now() - simulation.updatedAt) / 3600000);
  const generation = simulation.productionRate * elapsedHours;
  const consumption = simulation.consumptionRate * elapsedHours;
  simulation.generated += generation;
  simulation.consumed += consumption;
  simulation.samples.push({ generation, consumption });
  simulation.samples = simulation.samples.slice(-12);
  simulation.updatedAt = Date.now();
  saveSimulation();
}

function updateMeter(root) {
  const current = simulation.samples[simulation.samples.length - 1] || { generation: 0, consumption: 0 };
  const net = simulation.generated - simulation.consumed;
  const setText = (selector, value) => {
    const element = root.querySelector(selector);
    if (element) element.textContent = value;
  };
  setText("[data-meter-status]", simulation.active ? "Simulación activa" : "Simulación pausada");
  setText("[data-generated]", `${simulation.generated.toFixed(2)} kWh`);
  setText("[data-consumed]", `${simulation.consumed.toFixed(2)} kWh`);
  setText("[data-net]", `${net >= 0 ? "+" : ""}${net.toFixed(2)} kWh`);
  setText("[data-live-generation]", `${(current.generation * 60).toFixed(2)} kWh/h`);
  setText("[data-live-consumption]", `${(current.consumption * 60).toFixed(2)} kWh/h`);
  const max = Math.max(...simulation.samples.flatMap((sample) => [sample.generation, sample.consumption]), 0.01);
  const chart = root.querySelector("[data-meter-chart]");
  if (chart) {
    chart.innerHTML = simulation.samples.map((sample) => `
      <div class="bar-group" title="Generación: ${sample.generation.toFixed(2)} kWh | Consumo: ${sample.consumption.toFixed(2)} kWh">
        <div class="bar generation" style="height:${Math.max(2, sample.generation / max * 100)}%"></div>
        <div class="bar consumption" style="height:${Math.max(2, sample.consumption / max * 100)}%"></div>
      </div>`).join("");
  }
}

function updateUsage(root) {
  const consumed = simulation.consumed;
  const tokenized = Math.floor(consumed);
  const pending = consumed - tokenized;
  const setText = (selector, value) => {
    const element = root.querySelector(selector);
    if (element) element.textContent = value;
  };
  setText("[data-usage-consumed]", `${consumed.toFixed(2)} kWh`);
  setText("[data-usage-tokenized]", `${tokenized} kWh`);
  setText("[data-usage-pending]", `${pending.toFixed(2)} kWh`);
}

function renderTokenView(root, balance) {
  const tokenBalance = Number(balance);
  root.querySelector("[data-dashboard-content]").innerHTML = `
    <section>
      <p class="eyebrow">Lectura on-chain</p>
      <div class="dashboard-grid">
        <div class="metric"><span>EnergyTokens disponibles</span><strong>${tokenBalance} kWh</strong></div>
        <div class="metric"><span>Unidad del token</span><strong>1 kWh</strong></div>
        <div class="metric"><span>Origen de lectura</span><strong>Blockchain</strong></div>
      </div>
    </section>
    <section>
      <div class="meter-layout">
        <div>
          <p class="eyebrow">Saldo tokenizado</p>
          <div class="meter-ring"><div><strong>${tokenBalance}</strong><small>EnergyTokens</small></div></div>
        </div>
        <div>
          <h3>Qué representa este saldo</h3>
          <p>Cada EnergyToken equivale actualmente a 1 kWh disponible para consumir o intercambiar.</p>
          <p class="token-note">Esta lectura consulta directamente <code>balanceOf(wallet)</code>. No depende de la simulación ni de los datos guardados en este navegador.</p>
        </div>
      </div>
    </section>`;
}

function renderUsageView(root, balance) {
  updateUsage(root);
  root.querySelector("[data-dashboard-content]").innerHTML = `
    <section>
      <p class="eyebrow">Uso de energía</p>
      <div class="dashboard-grid">
        <div class="metric"><span>Consumo medido</span><strong data-usage-consumed>0 kWh</strong></div>
        <div class="metric"><span>Equivalente entero</span><strong data-usage-tokenized>0 kWh</strong></div>
        <div class="metric"><span>Fracción pendiente</span><strong data-usage-pending>0 kWh</strong></div>
        <div class="metric"><span>EnergyTokens reales</span><strong>${balance} kWh</strong></div>
      </div>
    </section>
    <section>
      <h3>Conversión entre uso y EnergyTokens</h3>
      <p>El medidor puede registrar decimales, pero el contrato actual solo puede representar kWh enteros porque <code>decimals()</code> devuelve 0.</p>
      <p class="token-note">Ejemplo: un consumo de 2.40 kWh equivale a 2 EnergyTokens y deja 0.40 kWh pendientes. Esa fracción no se puede quemar ni transferir como token con el contrato actual. El saldo de EnergyTokens reales se consulta on-chain en la pestaña correspondiente.</p>
    </section>`;
  updateUsage(root);
}

function renderDashboard(root, balance, certified, listingCount) {
  root.querySelector("[data-dashboard]").innerHTML = `
    <section>
      <p class="eyebrow">Resumen energético</p>
      <div class="dashboard-grid">
        <div class="metric"><span>EnergyTokens on-chain</span><strong>${balance} kWh</strong></div>
        <div class="metric"><span>Generación simulada</span><strong data-generated>0 kWh</strong></div>
        <div class="metric"><span>Consumo simulado</span><strong data-consumed>0 kWh</strong></div>
        <div class="metric"><span>Balance del medidor</span><strong data-net>0 kWh</strong></div>
        <div class="metric"><span>Ofertas activas</span><strong>${listingCount}</strong></div>
      </div>
    </section>
    <div class="dashboard-tabs" role="tablist">
      <button data-dashboard-tab="meter" class="${dashboardView === "meter" ? "active" : ""}">Medidor simulado</button>
      <button data-dashboard-tab="tokens" class="${dashboardView === "tokens" ? "active" : ""}">EnergyTokens</button>
      <button data-dashboard-tab="usage" class="${dashboardView === "usage" ? "active" : ""}">Uso de energía</button>
    </div>
    <div data-dashboard-content></div>
    <section data-meter-panel>
      <div class="meter-layout">
        <div>
          <p class="eyebrow">Medidor virtual</p>
          <div class="meter-ring"><div><strong data-meter-status>Simulación activa</strong><small>Lectura local</small></div></div>
          <div class="meter-controls">
            <label>Producción <input data-production-rate type="number" min="0" step="0.1" value="${simulation.productionRate}"> kW</label>
            <label>Consumo <input data-consumption-rate type="number" min="0" step="0.1" value="${simulation.consumptionRate}"> kW</label>
            <button data-toggle-meter>${simulation.active ? "Pausar" : "Reanudar"}</button>
            <button data-reset-meter>Reiniciar</button>
          </div>
          <p class="legend"><span>Producción actual: <b data-live-generation>0 kWh/h</b></span><span>Consumo actual: <b data-live-consumption>0 kWh/h</b></span></p>
        </div>
        <div>
          <h3>Últimas lecturas</h3>
          <div class="chart" data-meter-chart></div>
          <p class="legend"><span><i style="background:#19a974"></i>Generación</span><span><i style="background:#f59e0b"></i>Consumo</span></p>
        </div>
      </div>
      <p class="legend">La simulación es local y no acuña tokens ni ejecuta transacciones en la blockchain.</p>
    </section>
    <section>
      <h2>Mi cuenta</h2>
      <p><b>${balance}</b> kWh disponibles · ${certified ? "Productor certificado ✔" : "Consumidor (no certificado para producir)"}</p>
    </section>`;

  const meterPanel = root.querySelector("[data-meter-panel]");
  const content = root.querySelector("[data-dashboard-content]");
  content.appendChild(meterPanel);
  root.querySelectorAll("[data-dashboard-tab]").forEach((button) => {
    button.onclick = () => {
      dashboardView = button.dataset.dashboardTab;
      renderDashboard(root, balance, certified, listingCount);
    };
  });
  if (dashboardView === "tokens") {
    renderTokenView(root, balance);
  } else if (dashboardView === "usage") {
    renderUsageView(root, balance);
  } else {
    updateMeter(root);
  }
  const productionRate = root.querySelector("[data-production-rate]");
  if (!productionRate) return;
  productionRate.onchange = (event) => {
    simulation.productionRate = Math.max(0, Number(event.target.value) || 0);
    saveSimulation();
  };
  root.querySelector("[data-consumption-rate]").onchange = (event) => {
    simulation.consumptionRate = Math.max(0, Number(event.target.value) || 0);
    saveSimulation();
  };
  root.querySelector("[data-toggle-meter]").onclick = () => {
    simulation.active = !simulation.active;
    simulation.updatedAt = Date.now();
    saveSimulation();
    renderDashboard(root, balance, certified, listingCount);
  };
  root.querySelector("[data-reset-meter]").onclick = () => {
    simulation = defaultSimulation();
    saveSimulation();
    renderDashboard(root, balance, certified, listingCount);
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

// Actualiza en vivo la energía acumulada en el generador on-chain
async function refreshPending(root, generator, account) {
  try {
    const value = await generator.pendingEnergy(account);
    const label = root.querySelector("[data-pending]");
    if (label) label.textContent = value.toString();
    const claim = root.querySelector("#claim");
    if (claim) claim.disabled = value === 0n;
  } catch (error) {
    console.error("No se pudo leer la energía acumulada:", error);
  }
}

export async function render(root) {
  const { EnergyToken: token, EnergyMarket: market, SolarGenerator: generator } = window.state.contracts;
  const me = window.state.account;
  loadSimulation(me);
  const verifier = new ethers.Contract(await token.verifier(), ABI.Verifier, window.state.signer);
  const [balance, certified, count] = await Promise.all([
    token.balanceOf(me), verifier.isCertified(me), market.nextListingId(),
  ]);

  // Estado del generador on-chain (solo aplica a productores certificados)
  let started = false;
  let pending = 0n;
  if (certified) {
    started = (await generator.lastClaim(me)) > 0n;
    if (started) pending = await generator.pendingEnergy(me);
  }

  const all = await Promise.all([...Array(Number(count)).keys()].map((id) => market.listings(id)));
  const listings = all
    .map((listing, id) => ({ id, seller: listing.seller, amount: listing.amount, price: listing.pricePerKwh }))
    .filter((listing) => listing.amount > 0n);
  const rows = listings.map((listing) => `<tr>
    <td>#${listing.id}</td><td>${short(listing.seller)}</td><td>${listing.amount}</td><td>${ethers.formatEther(listing.price)} ETH</td>
    <td>${listing.seller.toLowerCase() === me.toLowerCase()
      ? `<button data-cancel="${listing.id}">Cancelar</button>`
      : `<input type="number" min="1" max="${listing.amount}" value="${listing.amount}" id="q${listing.id}"><button data-buy="${listing.id}">Comprar</button>`}</td>
  </tr>`).join("");

  root.innerHTML = `<div data-dashboard></div>
    ${certified ? `<section><h2>Producir y vender</h2>
      <p>${started
        ? `Generación solar simulada: <b data-pending>${pending}</b> kWh acumulados para reclamar.`
        : "Tu panel todavía no empezó a generar. Iniciá la generación para comenzar a acumular kWh."}</p>
      <button id="claim" ${started && pending === 0n ? "disabled" : ""}>${started ? "Reclamar energía" : "Iniciar generación"}</button>
      <div style="margin-top: .75rem;">
        <input id="sellAmt" type="number" min="1" placeholder="kWh">
        <input id="sellPrice" type="text" placeholder="ETH por kWh"><button id="sell">Publicar oferta</button>
      </div>
    </section>` : ""}
    <section><h2>Consumir</h2>
      <input id="burnAmt" type="number" min="1" placeholder="kWh"><button id="burn">Quemar</button>
    </section>
    ${certified ? `<section><h2>Salir del rol de productor</h2>
      <p>Se revocará el rol y se liberará el medidor para una futura certificación.</p>
      <button id="revoke-producer">Dejar de ser productor</button>
    </section>` : ""}
    <section><h2>Ofertas activas</h2>
      ${rows ? `<table><tr><th>ID</th><th>Vendedor</th><th>kWh</th><th>Precio/kWh</th><th></th></tr>${rows}</table>` : "<p>No hay ofertas.</p>"}
    </section>`;

  renderDashboard(root, balance, certified, listings.length);
  if (!certified) renderMeterQr(root, me);
  if (simulationTimer) clearInterval(simulationTimer);
  simulationTimer = setInterval(() => {
    tickSimulation();
    if (dashboardView === "meter") updateMeter(root);
    if (dashboardView === "usage") updateUsage(root);
    if (certified && started) refreshPending(root, generator, me);
  }, 3000);

  const done = () => render(root);
  const amount = (selector) => BigInt(root.querySelector(selector).value || 0);
  const send = (transaction) => sendTx(transaction, done);
  const claim = root.querySelector("#claim");
  if (claim) claim.onclick = () => send(() => generator.claimEnergy());
  root.querySelector("#burn").onclick = () => send(() => token.burn(amount("#burnAmt")));
  const revokeButton = root.querySelector("#revoke-producer");
  if (revokeButton) {
    revokeButton.onclick = async () => {
      if (window.confirm("¿Querés dejar de ser productor y liberar tu medidor?")) {
        await revokeProducer();
      }
    };
  }
  const sell = root.querySelector("#sell");
  if (sell) sell.onclick = () => send(async () => {
    const quantity = amount("#sellAmt");
    const price = ethers.parseEther(root.querySelector("#sellPrice").value || "0");
    if ((await token.allowance(me, ADDRESSES.EnergyMarket)) < quantity) await (await token.approve(ADDRESSES.EnergyMarket, quantity)).wait();
    return market.createListing(quantity, price);
  });
  root.querySelectorAll("[data-buy]").forEach((button) => button.onclick = () => send(() => {
    const listing = listings.find((item) => item.id === Number(button.dataset.buy));
    const quantity = amount(`#q${listing.id}`);
    return market.buy(listing.id, quantity, { value: quantity * listing.price });
  }));
  root.querySelectorAll("[data-cancel]").forEach((button) => button.onclick = () => send(() => market.cancelListing(button.dataset.cancel)));
}

async function sendTx(createTransaction, done) {
  const status = document.getElementById("status");
  try {
    if (status) status.textContent = "Procesando transacción...";
    const transaction = await createTransaction();
    await transaction.wait();
    if (status) status.textContent = "Transacción confirmada.";
    await done();
  } catch (error) {
    console.error("Error en la transacción:", error);
    if (status) status.textContent = error?.reason || "La transacción no pudo completarse.";
  }
}
