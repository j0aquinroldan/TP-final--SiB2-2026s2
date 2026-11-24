import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { ADDRESSES, CONFIG } from "../contracts.js";
import { executeTransaction } from "../transactions.js";
import { renderSectionContractsFooter } from "./contractLinks.js";
import { initDAOModule } from "./dao.js";

const SLOTS_TO_SHOW = 8;
const REFRESH_INTERVAL_MS = 5000;
const MAX_LOG_BLOCK_SPAN = 9000;
const ASSET_QR_TYPE = "shared-asset";
const ASSET_QR_VERSION = 1;
const ZERO_ADDRESS = ethers.ZeroAddress;
let state = null;
let refreshTimer = null;
let refreshing = false;
let selectedAssetId = null;
let scanner = null;
let scannerHandled = false;
let eventCacheIdentity = "";
let nextEventScanBlock = null;
const reservationEventSlots = new Map();

function formatReservationHistoryError(error) {
    const details = [
        error?.message,
        error?.shortMessage,
        error?.info?.error?.message,
        error?.error?.message,
    ].filter(Boolean).join(" ");
    if (/range\s+\d+\s+exceeds limit of 10000/i.test(details)) {
        return "El proveedor RPC rechazó la consulta del historial por su límite de rango. Verificá el bloque de inicio configurado o intentá con otro proveedor RPC.";
    }
    return "No se pudo consultar el historial de reservas en la red. Revisá la conexión e intentá nuevamente.";
}

async function queryReservationEvents(fromBlock, toBlock, filter) {
    const events = [];
    for (let startBlock = fromBlock; startBlock <= toBlock; startBlock += MAX_LOG_BLOCK_SPAN) {
        const endBlock = Math.min(startBlock + MAX_LOG_BLOCK_SPAN - 1, toBlock);
        const rangeEvents = await state.contracts.SharedAssetNFT.queryFilter(filter, startBlock, endBlock);
        events.push(...rangeEvents);
    }
    return events;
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

function formatCountdown(seconds) {
    const remaining = Math.max(0, seconds);
    const hours = Math.floor(remaining / 3600);
    const minutes = Math.floor((remaining % 3600) / 60);
    const secs = remaining % 60;
    return [hours, minutes, secs].map((value) => String(value).padStart(2, "0")).join(":");
}

function assetFromTuple(asset) {
    let metadata = { name: `Activo #${asset.assetId}`, description: "" };
    try {
        const parsed = JSON.parse(asset.assetUri);
        if (parsed && typeof parsed === "object") {
            metadata = {
                name: String(parsed.name || metadata.name),
                description: String(parsed.description || ""),
            };
        } else {
            metadata.description = asset.assetUri;
        }
    } catch {
        metadata.description = asset.assetUri;
    }

    return {
        id: Number(asset.assetId),
        type: Number(asset.assetType),
        name: metadata.name,
        description: metadata.description,
        deviceHash: asset.deviceHash,
        duration: Number(asset.slotDuration),
    };
}

async function getChainTimestamp() {
    const block = await state.provider.getBlock("latest");
    if (!block) throw new Error("No se pudo leer el último bloque de la red.");
    return Number(block.timestamp);
}

async function loadAssets() {
    const contract = state.contracts.SharedAssetNFT;
    const total = Number(await contract.nextAssetId());
    const assets = [];
    for (let id = 1; id <= total; id++) {
        const raw = await contract.assets(id);
        if (Number(raw.assetId) !== 0) assets.push(assetFromTuple(raw));
    }
    return assets;
}

export async function initReservationsModule(nextState) {
    state = nextState;
    const assetsContainer = document.getElementById("reservations-container");
    if (!assetsContainer) return;

    attachCreateAssetForm();
    attachAssetQrControls();
    renderSectionContractsFooter(document.getElementById("panel-reservations"), "reservations");

    if (refreshTimer) clearInterval(refreshTimer);
    if (!state?.contracts?.SharedAssetNFT) {
        assetsContainer.textContent = "Configurá la dirección nueva de SharedAssetNFT en frontend/contracts.js para ver activos y reservar.";
        document.getElementById("my-reservations-container").textContent = "";
        document.getElementById("create-asset-proposal-status").textContent =
            state?.contracts?.CommunityDAO
                ? "Configurá la dirección nueva de SharedAssetNFT antes de proponer un activo."
                : "Configurá las direcciones nuevas de CommunityDAO y SharedAssetNFT antes de proponer un activo.";
        return;
    }

    await renderReservations();
    refreshTimer = setInterval(() => renderReservations(), REFRESH_INTERVAL_MS);
}

async function renderReservations() {
    if (refreshing || !state?.contracts?.SharedAssetNFT) return;
    refreshing = true;
    const assetsContainer = document.getElementById("reservations-container");
    const reservationsContainer = document.getElementById("my-reservations-container");
    if (!assetsContainer || !reservationsContainer) {
        refreshing = false;
        return;
    }

    assetsContainer.textContent = "Cargando espacios y herramientas...";
    try {
        const [assets, timestamp] = await Promise.all([loadAssets(), getChainTimestamp()]);
        assetsContainer.replaceChildren();
        if (assets.length === 0) {
            assetsContainer.textContent = "Todavía no hay espacios ni herramientas registrados.";
        } else {
            for (const asset of assets) {
                await renderAssetCard(assetsContainer, asset, timestamp);
            }
        }
        await renderMyReservations(reservationsContainer, timestamp);
    } catch (error) {
        console.error("Error al cargar los activos compartidos:", error);
        assetsContainer.textContent = `No se pudieron cargar los activos: ${error?.shortMessage || error?.message || error}`;
    } finally {
        refreshing = false;
    }
}

async function renderAssetCard(container, asset, timestamp) {
    const card = document.createElement("article");
    card.className = "metric asset-card";
    card.id = `asset-card-${asset.id}`;
    card.dataset.assetId = String(asset.id);
    if (asset.id === selectedAssetId) card.classList.add("asset-card-selected");
    const title = document.createElement("h3");
    title.textContent = asset.name;
    const description = document.createElement("p");
    description.textContent = asset.description || "Sin descripción.";
    const details = document.createElement("p");
    details.className = "legend";
    details.textContent = `Activo #${asset.id} · Slot de ${formatDuration(asset.duration)}`;
    card.append(title, description, details);
    const qrButton = document.createElement("button");
    qrButton.type = "button";
    qrButton.className = "secondary";
    qrButton.textContent = "Mostrar QR";
    qrButton.addEventListener("click", () => showAssetQr(asset));
    card.appendChild(qrButton);

    const activeCount = Number(await state.contracts.SharedAssetNFT.activeReservations(asset.id, state.account));
    const activeLabel = document.createElement("p");
    activeLabel.className = "legend";
    activeLabel.textContent = `Tus reservas activas para este activo: ${activeCount}/2`;
    card.appendChild(activeLabel);

    if (asset.type !== 0) {
        const unavailable = document.createElement("p");
        unavailable.className = "legend";
        unavailable.textContent = "Este activo no admite reservas de uso comunitario.";
        card.appendChild(unavailable);
        container.appendChild(card);
        return;
    }

    const grid = document.createElement("div");
    grid.style.display = "grid";
    grid.style.gap = ".4rem";
    const currentSlot = Math.floor(timestamp / asset.duration);
    const slotIds = Array.from({ length: SLOTS_TO_SHOW }, (_, index) => currentSlot + index + 2);
    const availability = await Promise.all(slotIds.map((slotId) =>
        state.contracts.SharedAssetNFT.isSlotAvailable(asset.id, slotId)
    ));
    for (let index = 0; index < slotIds.length; index++) {
        const slotId = slotIds[index];
        const row = document.createElement("div");
        row.style.display = "flex";
        row.style.justifyContent = "space-between";
        row.style.alignItems = "center";
        row.style.gap = ".5rem";
        const label = document.createElement("span");
        label.textContent = formatSlot(slotId, asset.duration);
        const available = availability[index];
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = available ? "Reservar" : "Ocupado";
        button.disabled = !available;
        button.addEventListener("click", () => reserveAsset(asset, slotId));
        row.append(label, button);
        grid.appendChild(row);
    }
    card.appendChild(grid);
    container.appendChild(card);
}

async function renderMyReservations(container, timestamp) {
    const summary = document.getElementById("active-reservations-summary");
    container.replaceChildren();
    if (!state.account) {
        container.textContent = "Conectá tu wallet para consultar tus reservas.";
        return;
    }

    try {
        const identity = `${state.contracts.SharedAssetNFT.target.toLowerCase()}:${state.account.toLowerCase()}`;
        if (eventCacheIdentity !== identity) {
            eventCacheIdentity = identity;
            nextEventScanBlock = Number(CONFIG.reservationEventsFromBlock);
            reservationEventSlots.clear();
        }
        const latestBlock = await state.provider.getBlockNumber();
        if (nextEventScanBlock <= latestBlock) {
            const filter = state.contracts.SharedAssetNFT.filters.AssetReserved(null, null, state.account);
            const events = await queryReservationEvents(
                nextEventScanBlock,
                latestBlock,
                filter
            );
            for (const event of events) {
                const assetId = Number(event.args.assetId);
                const slotId = Number(event.args.slotId);
                reservationEventSlots.set(`${assetId}:${slotId}`, { assetId, slotId });
            }
            nextEventScanBlock = latestBlock + 1;
        }

        const assets = await loadAssets();
        const assetById = new Map(assets.map((asset) => [asset.id, asset]));
        let visibleCount = 0;
        for (const { assetId, slotId } of reservationEventSlots.values()) {
            const raw = await state.contracts.SharedAssetNFT.getReservation(assetId, slotId);
            const reservation = raw.reserver ? raw : raw[0];
            if (!reservation || reservation.reserver === ZERO_ADDRESS) continue;

            const asset = assetById.get(assetId);
            if (!asset) continue;
            const start = slotId * asset.duration;
            const end = (slotId + 1) * asset.duration;
            let status;
            if (reservation.completed) status = "Completada";
            else if (timestamp < start) status = "Reservada";
            else if (timestamp < end) status = "En curso";
            else status = "Finalizada";

            const card = document.createElement("article");
            card.className = "metric";
            const title = document.createElement("h4");
            title.textContent = `${asset.name} · Slot ${slotId}`;
            const stateLine = document.createElement("p");
            stateLine.textContent = `Estado: ${status}`;
            const timeLine = document.createElement("p");
            timeLine.className = "legend";
            if (timestamp < start) {
                timeLine.textContent = `Comienza en ${formatCountdown(start - timestamp)} · ${formatSlot(slotId, asset.duration)}`;
            } else if (timestamp < end) {
                timeLine.textContent = `Finaliza en ${formatCountdown(end - timestamp)}`;
            } else {
                timeLine.textContent = `Finalizó el ${formatSlot(slotId + 1, asset.duration)}`;
            }
            card.append(title, stateLine, timeLine);

            if (!reservation.completed && timestamp < start) {
                addReservationAction(card, "Cancelar", "cancelReservation", assetId, slotId);
            } else if (!reservation.completed && timestamp < end) {
                addReservationAction(card, "Completar", "completeReservation", assetId, slotId);
            }
            container.appendChild(card);
            visibleCount++;
        }

        if (summary) summary.textContent = "El máximo es de 2 reservas activas por activo.";
        if (visibleCount === 0) container.textContent = "No hay reservas vigentes ni completadas para esta wallet.";
    } catch (error) {
        console.error("Error al consultar el historial de reservas:", error);
        if (summary) summary.textContent = "";
        container.textContent = formatReservationHistoryError(error);
    }
}

function attachAssetQrControls() {
    const startButton = document.getElementById("start-asset-scanner");
    const stopButton = document.getElementById("stop-asset-scanner");
    const closeQrButton = document.getElementById("close-asset-qr");
    if (startButton && !startButton.dataset.listenerAttached) {
        startButton.dataset.listenerAttached = "true";
        startButton.addEventListener("click", startAssetScanner);
    }
    if (stopButton && !stopButton.dataset.listenerAttached) {
        stopButton.dataset.listenerAttached = "true";
        stopButton.addEventListener("click", () => stopAssetScanner("Cámara cerrada."));
    }
    if (closeQrButton && !closeQrButton.dataset.listenerAttached) {
        closeQrButton.dataset.listenerAttached = "true";
        closeQrButton.addEventListener("click", () => {
            document.getElementById("asset-qr-display").hidden = true;
        });
    }
}

function assetQrPayload(asset) {
    return JSON.stringify({
        type: ASSET_QR_TYPE,
        version: ASSET_QR_VERSION,
        chainId: CONFIG.chainId,
        contract: ADDRESSES.SharedAssetNFT,
        assetId: asset.id,
        deviceHash: asset.deviceHash,
    });
}

function parseAssetQr(raw) {
    let payload;
    try {
        payload = JSON.parse(raw);
    } catch {
        throw new Error("El QR no contiene un código de activo válido.");
    }
    if (!payload || payload.type !== ASSET_QR_TYPE || payload.version !== ASSET_QR_VERSION ||
        Number(payload.chainId) !== CONFIG.chainId || !ethers.isAddress(payload.contract) ||
        !/^0x[0-9a-fA-F]{64}$/.test(payload.deviceHash || "") ||
        !Number.isSafeInteger(Number(payload.assetId)) || Number(payload.assetId) < 1) {
        throw new Error("El QR no corresponde a un activo compartido válido.");
    }
    if (payload.contract.toLowerCase() !== ADDRESSES.SharedAssetNFT.toLowerCase()) {
        throw new Error("El QR pertenece a otro contrato SharedAssetNFT.");
    }
    return payload;
}

function showAssetQr(asset) {
    const target = document.getElementById("asset-qr-code");
    const display = document.getElementById("asset-qr-display");
    if (!window.QRCode) {
        setAssetQrStatus("No se pudo cargar el generador de códigos QR.");
        return;
    }
    target.replaceChildren();
    document.getElementById("asset-qr-title").textContent = `QR: ${asset.name} (#${asset.id})`;
    display.hidden = false;
    new window.QRCode(target, {
        text: assetQrPayload(asset),
        width: 192,
        height: 192,
        correctLevel: window.QRCode.CorrectLevel.M,
    });
    display.scrollIntoView({ behavior: "smooth", block: "center" });
}

async function startAssetScanner() {
    if (!state?.contracts?.SharedAssetNFT) {
        setAssetQrStatus("El contrato SharedAssetNFT no está configurado.");
        return;
    }
    if (!window.isSecureContext || !window.Html5Qrcode) {
        setAssetQrStatus("El escaneo requiere HTTPS y el lector QR cargado.");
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
        await scanner.start(
            { facingMode: "environment" },
            { fps: 10, qrbox: { width: 250, height: 250 } },
            handleAssetQr,
            () => {}
        );
        setAssetQrStatus("Apuntá la cámara al QR de una herramienta o espacio.");
    } catch (error) {
        console.error("No se pudo iniciar el lector de QR de activos:", error);
        await stopAssetScanner("No se pudo acceder a la cámara.");
    }
}

async function handleAssetQr(decodedText) {
    if (scannerHandled) return;
    scannerHandled = true;
    try {
        const payload = parseAssetQr(decodedText.trim());
        const assets = await loadAssets();
        const asset = assets.find((item) =>
            item.id === Number(payload.assetId) &&
            item.deviceHash.toLowerCase() === payload.deviceHash.toLowerCase()
        );
        if (!asset) throw new Error("El activo del QR no está registrado en este contrato.");

        const card = document.getElementById(`asset-card-${asset.id}`);
        if (!card) throw new Error("No se encontró el activo en la lista actual.");
        document.querySelectorAll(".asset-card-selected").forEach((item) =>
            item.classList.remove("asset-card-selected")
        );
        selectedAssetId = asset.id;
        card.classList.add("asset-card-selected");
        card.scrollIntoView({ behavior: "smooth", block: "center" });
        await stopAssetScanner();
        setAssetQrStatus(`Activo identificado: ${asset.name} (#${asset.id}). Elegí uno de sus slots disponibles.`);
    } catch (error) {
        scannerHandled = false;
        setAssetQrStatus(error?.message || "No se pudo identificar el activo del QR.");
    }
}

async function stopAssetScanner(message = "") {
    if (scanner) {
        try {
            await scanner.stop();
        } catch (error) {
            console.error("No se pudo detener el lector QR de activos:", error);
        }
        try {
            scanner.clear();
        } catch (error) {
            console.error("No se pudo limpiar el lector QR de activos:", error);
        }
        scanner = null;
    }
    const reader = document.getElementById("asset-qr-reader");
    if (reader) reader.hidden = true;
    const startButton = document.getElementById("start-asset-scanner");
    const stopButton = document.getElementById("stop-asset-scanner");
    if (startButton) startButton.style.display = "inline-block";
    if (stopButton) stopButton.style.display = "none";
    if (message) setAssetQrStatus(message);
}

function setAssetQrStatus(message) {
    const status = document.getElementById("asset-qr-status");
    if (status) status.textContent = message;
}

function addReservationAction(card, label, method, assetId, slotId) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", async () => {
        await executeTransaction({
            title: label === "Cancelar" ? "Cancelar reserva" : "Completar reserva",
            description: label === "Cancelar"
                ? "La reserva se cancelará antes del inicio del slot."
                : "Se marcará como completado el uso del activo.",
            details: [{ label: "Reserva", value: `Activo #${assetId}, slot ${slotId}` }],
            createTransaction: () => state.contracts.SharedAssetNFT[method](assetId, slotId),
            onConfirmed: renderReservations,
        });
    });
    card.appendChild(button);
}

async function reserveAsset(asset, slotId) {
    try {
        const timestamp = await getChainTimestamp();
        const currentSlot = Math.floor(timestamp / asset.duration);
        if (slotId < currentSlot + 2) {
            throw new Error("Solo se pueden reservar slots desde dos intervalos después del actual.");
        }
        const available = await state.contracts.SharedAssetNFT.isSlotAvailable(asset.id, slotId);
        if (!available) throw new Error("Ese slot ya está ocupado.");

        await executeTransaction({
            title: "Reservar espacio o herramienta",
            description: "La disponibilidad se verifica nuevamente antes de enviar la transacción.",
            details: [
                { label: "Activo", value: `${asset.name} (#${asset.id})` },
                { label: "Inicio", value: formatSlot(slotId, asset.duration) },
            ],
            createTransaction: async () => {
                const latestTimestamp = await getChainTimestamp();
                if (slotId < Math.floor(latestTimestamp / asset.duration) + 2) {
                    throw new Error("El slot ya no cumple el requisito de anticipación. Elegí otro slot.");
                }
                if (!(await state.contracts.SharedAssetNFT.isSlotAvailable(asset.id, slotId))) {
                    throw new Error("Slot is already reserved");
                }
                return state.contracts.SharedAssetNFT.reserve(asset.id, slotId);
            },
            onConfirmed: renderReservations,
        });
    } catch (error) {
        console.error("No se pudo reservar el slot:", error);
        const message = error?.reason || error?.shortMessage || error?.message || "No se pudo reservar el slot.";
        const status = document.getElementById("status");
        if (status) {
            status.textContent = message;
            status.className = "transaction-error";
        }
    }
}

function randomDeviceHash() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return `0x${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function attachCreateAssetForm() {
    const form = document.getElementById("create-asset-proposal-form");
    if (!form || form.dataset.listenerAttached) return;
    form.dataset.listenerAttached = "true";
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const status = document.getElementById("create-asset-proposal-status");
        const name = document.getElementById("asset-name").value.trim();
        const description = document.getElementById("asset-description").value.trim();
        const duration = Number(document.getElementById("asset-slot-duration").value);
        if (!name || !description || !duration) {
            status.textContent = "Completá el nombre, la descripción y una duración válida.";
            status.className = "transaction-error";
            return;
        }
        if (!state?.contracts?.CommunityDAO || !state?.contracts?.SharedAssetNFT) {
            status.textContent = "Configurá las direcciones nuevas de CommunityDAO y SharedAssetNFT.";
            status.className = "transaction-error";
            return;
        }

        try {
            const assetUri = JSON.stringify({ name, description });
            const deviceHash = randomDeviceHash();
            const calldata = state.contracts.SharedAssetNFT.interface.encodeFunctionData("createAsset", [
                0, assetUri, deviceHash, duration, 0, 0, 0, 0,
            ]);
            const proposalDescription = `Proponer espacio o herramienta: ${name} — ${description}`;
            await executeTransaction({
                title: "Proponer espacio o herramienta",
                description: "La propuesta requiere el quórum de la DAO antes de ejecutar el alta.",
                details: [
                    { label: "Nombre", value: name },
                    { label: "Duración de slot", value: formatDuration(duration) },
                    { label: "Contrato", value: "CommunityDAO.createProposalWithAction()" },
                ],
                createTransaction: () => state.contracts.CommunityDAO.createProposalWithAction(
                    proposalDescription, ADDRESSES.SharedAssetNFT, 0, calldata
                ),
                onConfirmed: async () => {
                    form.reset();
                    await initDAOModule(state);
                    await renderReservations();
                },
            });
        } catch (error) {
            console.error("No se pudo crear la propuesta del activo:", error);
            status.textContent = error?.reason || error?.shortMessage || error?.message || "No se pudo crear la propuesta.";
            status.className = "transaction-error";
        }
    });
}
