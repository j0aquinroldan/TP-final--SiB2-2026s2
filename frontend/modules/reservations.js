import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { ADDRESSES, ABI } from "../contracts.js";
import { executeTransaction } from "../transactions.js";
import { renderSectionContractsFooter } from "./contractLinks.js";
import { initDAOModule } from "./dao.js";

const QR_TYPE = "shared-asset";
const QR_VERSION = 1;
let state = null;
let scanner = null;
let scannerHandled = false;

function slotForTimestamp(timestamp, duration) {
    return Math.floor(timestamp / duration);
}

function nextSlot(duration) {
    return Math.floor(Date.now() / 1000 / duration) + 1;
}

function dateTimeLocalForSlot(slotId, duration) {
    const date = new Date(Number(slotId) * Number(duration) * 1000);
    const offset = date.getTimezoneOffset() * 60000;
    return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function formatSlot(slotId, duration) {
    return new Date(Number(slotId) * Number(duration) * 1000).toLocaleString();
}

function formatDuration(seconds) {
    if (seconds % 86400 === 0) return `${seconds / 86400} día${seconds / 86400 === 1 ? "" : "s"}`;
    if (seconds % 3600 === 0) return `${seconds / 3600} hora${seconds / 3600 === 1 ? "" : "s"}`;
    if (seconds % 60 === 0) return `${seconds / 60} minuto${seconds / 60 === 1 ? "" : "s"}`;
    return `${seconds} segundos`;
}

function getDeviceHash(identifier) {
    return ethers.solidityPackedKeccak256(["string"], [identifier.trim()]);
}

function assetFromTuple(asset) {
    return {
        id: Number(asset.assetId),
        type: Number(asset.assetType),
        uri: asset.assetUri,
        deviceHash: asset.deviceHash,
        duration: Number(asset.slotDuration),
    };
}

function qrPayload(asset) {
    return JSON.stringify({
        type: QR_TYPE,
        version: QR_VERSION,
        chainId: 11155111,
        contract: ADDRESSES.SharedAsset,
        assetId: asset.id,
        deviceHash: asset.deviceHash,
    });
}

function parseQr(raw) {
    let payload;
    try {
        payload = JSON.parse(raw);
    } catch {
        throw new Error("El QR no contiene un payload JSON válido.");
    }
    if (!payload || payload.type !== QR_TYPE || payload.version !== QR_VERSION ||
        !ethers.isAddress(payload.contract) || !payload.deviceHash ||
        !/^0x[0-9a-fA-F]{64}$/.test(payload.deviceHash)) {
        throw new Error("El QR no corresponde a un activo compartido válido.");
    }
    if (payload.contract.toLowerCase() !== ADDRESSES.SharedAsset.toLowerCase()) {
        throw new Error("El QR pertenece a otro contrato SharedAsset.");
    }
    return payload;
}

export async function initReservationsModule(nextState) {
    state = nextState;
    const container = document.getElementById("reservations-container");
    if (!container || !state?.contracts?.SharedAsset) return;
    await renderReservations(container);
    attachCreateAssetForm();
    checkAssetProposalSupport();
    attachScanner();
    renderSectionContractsFooter(document.getElementById("panel-reservations"), "reservations");
}

function checkAssetProposalSupport() {
    const status = document.getElementById("create-asset-proposal-status");
    if (!status || !state?.contracts?.CommunityDAO || !state?.contracts?.SharedAsset) return;

    let daoSupportsActions = false;
    let sharedAssetSupportsCreate = false;
    try {
        daoSupportsActions = state.contracts.CommunityDAO.interface.hasFunction("createProposalWithAction");
        sharedAssetSupportsCreate = state.contracts.SharedAsset.interface.hasFunction("createAsset");
    } catch (error) {
        console.error("No se pudo validar la compatibilidad ABI:", error);
    }

    if (!daoSupportsActions) {
        status.textContent = "La CommunityDAO desplegada no tiene createProposalWithAction. Redeployá la DAO actualizada antes de crear activos.";
        status.className = "transaction-error";
    } else if (!sharedAssetSupportsCreate) {
        status.textContent = "El SharedAssetNFT desplegado no tiene createAsset.";
        status.className = "transaction-error";
    } else {
        status.textContent = "Contratos compatibles. Podés crear una propuesta de activo.";
        status.className = "legend";
    }
}

async function loadAssets() {
    const total = Number(await state.contracts.SharedAsset.nextAssetId());
    const assets = [];
    for (let id = 1; id <= total; id++) {
        const raw = await state.contracts.SharedAsset.assets(id);
        if (Number(raw.assetId) !== 0) assets.push(assetFromTuple(raw));
    }
    return assets;
}

async function renderReservations(container) {
    container.innerHTML = "<p class='legend'>Cargando activos compartidos...</p>";
    try {
        const assets = await loadAssets();
        container.innerHTML = "";
        if (assets.length === 0) {
            container.innerHTML = "<p class='legend'>No hay activos registrados todavía. Creá una propuesta DAO para agregar uno.</p>";
        }
        for (const asset of assets) renderAssetCard(container, asset);
        populateAssetSelect(assets);
    } catch (error) {
        console.error("Error al cargar activos compartidos:", error);
        container.innerHTML = `<p class="transaction-error">No se pudieron cargar los activos: ${error.shortMessage || error.message}</p>`;
    }
}

function renderAssetCard(container, asset) {
    const card = document.createElement("article");
    card.className = "metric";
    card.style.background = "#fff";
    card.innerHTML = `
        <span class="eyebrow">Activo #${asset.id}</span>
        <h3>${asset.type === 0 ? "OPEN · Uso comunitario" : "INVESTMENT"}</h3>
        <p class="legend">Duración de slot: ${formatDuration(asset.duration)}</p>
        <p><code>${asset.deviceHash}</code></p>
        <div id="asset-qr-${asset.id}" style="margin: .75rem 0;"></div>
        <div style="display:flex; gap:.5rem; flex-wrap:wrap;">
            <button type="button" class="reserve-asset-button">Reservar este activo</button>
            <button type="button" class="secondary generate-asset-qr">Regenerar QR</button>
        </div>
    `;
    card.querySelector(".reserve-asset-button").addEventListener("click", () => {
        document.getElementById("reservation-asset").value = String(asset.id);
        document.getElementById("reservation-qr-hash").value = "";
        document.getElementById("reservation-slot-date").value = dateTimeLocalForSlot(nextSlot(asset.duration), asset.duration);
        document.getElementById("reservation-slot-date").focus();
    });
    card.querySelector(".generate-asset-qr").addEventListener("click", () => generateQr(asset));
    container.appendChild(card);
    generateQr(asset);
}

function populateAssetSelect(assets) {
    const select = document.getElementById("reservation-asset");
    if (!select) return;
    select.innerHTML = assets.map((asset) =>
        `<option value="${asset.id}">#${asset.id} · ${asset.type === 0 ? "OPEN" : "INVESTMENT"}</option>`
    ).join("");
    if (!select.dataset.listenerAttached) {
        select.dataset.listenerAttached = "true";
        select.addEventListener("change", () => {
            document.getElementById("reservation-qr-hash").value = "";
        });
    }
}

function generateQr(asset) {
    const target = document.getElementById(`asset-qr-${asset.id}`);
    if (!target || !window.QRCode) {
        alert("No se pudo cargar el generador QR.");
        return;
    }
    target.innerHTML = "";
    new window.QRCode(target, { text: qrPayload(asset), width: 180, height: 180 });
}

function attachCreateAssetForm() {
    const form = document.getElementById("create-asset-proposal-form");
    if (!form || form.dataset.listenerAttached) return;
    form.dataset.listenerAttached = "true";
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const status = document.getElementById("create-asset-proposal-status");
        const uri = document.getElementById("asset-uri").value.trim();
        const identifier = document.getElementById("asset-device-identifier").value.trim();
        const durationValue = Number(document.getElementById("asset-slot-duration").value);
        const durationUnit = Number(document.getElementById("asset-slot-unit").value);
        const duration = durationValue * durationUnit;
        if (!uri || !identifier || !durationValue || !duration) {
            if (status) status.textContent = "Completá una URI, un identificador legible y una duración válida.";
            return;
        }
        try {
            if (!state.contracts.CommunityDAO.interface.hasFunction("createProposalWithAction")) {
                throw new Error("La CommunityDAO desplegada no incluye createProposalWithAction. Redeployá la DAO actualizada.");
            }
            if (!state.contracts.SharedAsset.interface.hasFunction("createAsset")) {
                throw new Error("El SharedAssetNFT desplegado no incluye createAsset.");
            }
            const hash = getDeviceHash(identifier);
            const data = state.contracts.SharedAsset.interface.encodeFunctionData("createAsset", [
                0, uri, hash, duration, 0, 0, 0, 0
            ]);
            await executeTransaction({
                title: "Proponer activo compartido",
                description: "La DAO ejecutará el alta solamente después de alcanzar el quórum.",
                details: [
                    { label: "Device hash", value: hash },
                    { label: "Identificador", value: identifier },
                    { label: "Slot", value: formatDuration(duration) }
                ],
                createTransaction: () => state.contracts.CommunityDAO.createProposalWithAction(
                    `Registrar activo compartido: ${uri}`, ADDRESSES.SharedAsset, 0, data
                ),
                onConfirmed: async () => {
                    form.reset();
                    updateDeviceHashPreview();
                    await renderReservations(document.getElementById("reservations-container"));
                    await initDAOModule(state);
                }
            });
        } catch (error) {
            console.error("Error al crear propuesta de activo:", error);
            if (status) {
                status.textContent = error?.shortMessage || error?.reason || error?.message || "No se pudo crear la propuesta.";
                status.className = "transaction-error";
            }
        }
    });
    document.getElementById("asset-device-identifier").addEventListener("input", updateDeviceHashPreview);
    updateDeviceHashPreview();
}

function updateDeviceHashPreview() {
    const identifier = document.getElementById("asset-device-identifier")?.value.trim();
    const preview = document.getElementById("asset-device-hash-preview");
    if (!preview) return;
    preview.textContent = identifier
        ? `Hash que se registrará: ${getDeviceHash(identifier)}`
        : "El hash se calculará automáticamente a partir del identificador.";
}

function attachScanner() {
    const start = document.getElementById("start-asset-scanner");
    const stop = document.getElementById("stop-asset-scanner");
    if (start && !start.dataset.listenerAttached) {
        start.dataset.listenerAttached = "true";
        start.addEventListener("click", startAssetScanner);
    }
    if (stop && !stop.dataset.listenerAttached) {
        stop.dataset.listenerAttached = "true";
        stop.addEventListener("click", () => stopAssetScanner("Cámara cerrada."));
    }
}

async function startAssetScanner() {
    if (!window.isSecureContext || !window.Html5Qrcode) {
        setScannerStatus("El escaneo requiere HTTPS y el lector QR cargado.");
        return;
    }
    if (scanner) return;
    scannerHandled = false;
    const reader = document.getElementById("asset-qr-reader");
    reader.hidden = false;
    document.getElementById("start-asset-scanner").style.display = "none";
    document.getElementById("stop-asset-scanner").style.display = "inline-block";
    scanner = new window.Html5Qrcode("asset-qr-reader");
    try {
        await scanner.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 250, height: 250 } }, handleAssetQr, () => {});
        setScannerStatus("Apuntá la cámara al QR del activo.");
    } catch (error) {
        console.error("No se pudo iniciar el lector de activos:", error);
        await stopAssetScanner("No se pudo acceder a la cámara.");
    }
}

async function handleAssetQr(decodedText) {
    if (scannerHandled) return;
    scannerHandled = true;
    try {
        const payload = parseQr(decodedText.trim());
        const assetId = Number(await state.contracts.SharedAsset.assetIdByDeviceHash(payload.deviceHash));
        if (!assetId) throw new Error("El activo del QR no está registrado en esta red.");
        document.getElementById("reservation-asset").value = String(assetId);
        document.getElementById("reservation-qr-hash").value = payload.deviceHash;
        setScannerStatus(`Activo #${assetId} identificado. Elegí un slot y reservá.`);
    } catch (error) {
        scannerHandled = false;
        setScannerStatus(error.message);
    }
    await stopAssetScanner();
}

async function stopAssetScanner(message = "") {
    if (scanner) {
        try { await scanner.stop(); } catch (error) { console.error(error); }
        try { scanner.clear(); } catch (error) { console.error(error); }
        scanner = null;
    }
    const reader = document.getElementById("asset-qr-reader");
    if (reader) reader.hidden = true;
    const start = document.getElementById("start-asset-scanner");
    const stop = document.getElementById("stop-asset-scanner");
    if (start) start.style.display = "inline-block";
    if (stop) stop.style.display = "none";
    if (message) setScannerStatus(message);
}

function setScannerStatus(message) {
    const status = document.getElementById("asset-qr-status");
    if (status) status.textContent = message;
}

export async function reserveSelectedAsset() {
    const assetId = Number(document.getElementById("reservation-asset").value);
    const selected = (await loadAssets()).find((asset) => asset.id === assetId);
    if (!selected) return;
    const dateInput = document.getElementById("reservation-slot-date").value;
    if (!dateInput) {
        alert("Elegí la fecha y hora de inicio de la reserva.");
        return;
    }
    const slotId = slotForTimestamp(new Date(dateInput).getTime() / 1000, selected.duration);
    if (!slotId || Number.isNaN(slotId)) return;
    document.getElementById("reservation-slot").value = String(slotId);
    const byHash = document.getElementById("reservation-qr-hash").value.trim();
    const available = await state.contracts.SharedAsset.isSlotAvailable(assetId, slotId);
    if (!available) {
        alert("Ese slot ya está ocupado.");
        return;
    }
    await executeTransaction({
        title: "Reservar activo comunitario",
        description: "La reserva requiere que seas un vecino registrado y que el slot esté libre.",
        details: [
            { label: "Activo", value: `#${assetId}` },
            { label: "Inicio", value: formatSlot(slotId, selected.duration) }
        ],
        createTransaction: () => byHash
            ? state.contracts.SharedAsset.reserveByHash(byHash, slotId)
            : state.contracts.SharedAsset.reserve(assetId, slotId),
        onConfirmed: () => renderReservations(document.getElementById("reservations-container"))
    });
}

export async function cancelSelectedReservation() {
    const assetId = Number(document.getElementById("reservation-asset").value);
    const slotId = Number(document.getElementById("reservation-slot").value);
    if (!assetId || !slotId) return;
    await executeTransaction({
        title: "Cancelar reserva",
        description: "Solo se puede cancelar antes de que comience el slot.",
        details: [{ label: "Reserva", value: `Activo #${assetId}, slot ${slotId}` }],
        createTransaction: () => state.contracts.SharedAsset.cancelReservation(assetId, slotId),
        onConfirmed: () => renderReservations(document.getElementById("reservations-container"))
    });
}

