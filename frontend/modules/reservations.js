import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { ADDRESSES, CONFIG } from "../contracts.js";
import { executeTransaction } from "../transactions.js";
import { renderSectionContractsFooter } from "./contractLinks.js";
import { initDAOModule } from "./dao.js";

const REFRESH_INTERVAL_MS = 5000;
const RECORDS_PAGE_SIZE = 100;
const ASSET_QR_TYPE = "shared-asset";
const ASSET_QR_VERSION = 1;
const ZERO_ADDRESS = ethers.ZeroAddress;
let state = null;
let refreshTimer = null;
let refreshing = false;
let selectedAssetId = null;
let scanner = null;
let scannerHandled = false;
const selectedSlotDates = new Map();
const reservationTimeElements = new Map();
// Filtros del historial (mismo esquema que services.js)
let historyScope = "mine";      // "mine" | "all"
let historyStatusFilter = "all"; // "all" | "reserved" | "inprogress" | "finished" | "completed" | "cancelled"
let historyAssetFilter = "all";  // "all" | id de activo
let historyFrom = "";            // yyyy-mm-dd
let historyTo = "";
let lastHistoryData = null;      // { records, assets, timestamp } del último refresco
const STATUS_LABELS = {
    reserved: "Reservada",
    inprogress: "En curso",
    finished: "Finalizada",
    completed: "Completada",
    cancelled: "Cancelada",
};

const STATUS_CLASS_BY_LABEL = Object.fromEntries(Object.entries(STATUS_LABELS).map(([k, v]) => [v, k]));

function statusBadge(label) {
    const badge = document.createElement("span");
    badge.className = `status-badge status-${STATUS_CLASS_BY_LABEL[label] || "reserved"}`;
    badge.textContent = label;
    return badge;
}

function formatReservationHistoryError() {
    return "No se pudo consultar el historial de reservas en la red. Revisá la conexión e intentá nuevamente.";
}

function recordFromTuple(raw) {
    return {
        id: Number(raw.id),
        assetId: Number(raw.assetId),
        slotId: Number(raw.slotId),
        reserver: raw.reserver,
        contractStatus: Number(raw.status), // 0 Reserved, 1 Completed, 2 Cancelled
        createdAt: Number(raw.createdAt),
        closedAt: Number(raw.closedAt),
    };
}

async function loadAllPages(fetchPage, total) {
    const records = [];
    for (let offset = 0; offset < total; offset += RECORDS_PAGE_SIZE) {
        const page = await fetchPage(offset, RECORDS_PAGE_SIZE);
        records.push(...page.map(recordFromTuple));
    }
    return records;
}

async function loadMyRecords() {
    if (!state.account) return [];
    const contract = state.contracts.SharedAssetNFT;
    const total = Number(await contract.reservationRecordCountOf(state.account));
    return loadAllPages((offset, limit) => contract.getReservationRecordsOf(state.account, offset, limit), total);
}

async function loadAllRecords() {
    const contract = state.contracts.SharedAssetNFT;
    const total = Number(await contract.reservationRecordCount());
    return loadAllPages((offset, limit) => contract.getReservationRecords(offset, limit), total);
}

/// Estado visible de un registro. Reservada/En curso/Finalizada dependen de la hora, por eso se derivan acá.
function derivedStatus(record, asset, timestamp) {
    if (record.contractStatus === 2) return "cancelled";
    if (record.contractStatus === 1) return "completed";
    if (!asset) return "reserved";
    const start = record.slotId * asset.duration;
    const end = (record.slotId + 1) * asset.duration;
    if (timestamp < start) return "reserved";
    return timestamp < end ? "inprogress" : "finished";
}

function formatSlot(slotId, duration) {
    return new Date(Number(slotId) * Number(duration) * 1000).toLocaleString();
}

function dateTimeLocalForTimestamp(timestamp) {
    const date = new Date(Number(timestamp) * 1000);
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return localDate.toISOString().slice(0, 16);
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
    setupReservationHistoryFilters();
    renderSectionContractsFooter(document.getElementById("panel-reservations"), "reservations");

    if (refreshTimer) clearInterval(refreshTimer);
    if (!state?.contracts?.SharedAssetNFT) {
        setContainerMessage(assetsContainer, "Configurá la dirección nueva de SharedAssetNFT en frontend/contracts.js para ver activos y reservar.");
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

function setContainerMessage(container, text) {
    const message = document.createElement("p");
    message.className = "legend";
    message.style.cssText = "grid-column: 1 / -1; margin: .75rem 0 1.5rem;";
    message.textContent = text;
    container.replaceChildren(message);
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

    if (!assetsContainer.dataset.renderSignature) {
        setContainerMessage(assetsContainer, "Cargando espacios y herramientas...");
    }
    try {
        const [assets, timestamp, maxAdvance] = await Promise.all([
            loadAssets(),
            getChainTimestamp(),
            state.contracts.SharedAssetNFT.MAX_ADVANCE(),
        ]);
        const assetsWithCounts = await Promise.all(assets.map(async (asset) => ({
            ...asset,
            activeCount: Number(await state.contracts.SharedAssetNFT.activeReservations(asset.id, state.account)),
        })));
        const assetSignature = JSON.stringify(assetsWithCounts.map((asset) => [
            asset.id, asset.type, asset.name, asset.description, asset.deviceHash, asset.duration, asset.activeCount,
        ]));
        if (assetsContainer.dataset.renderSignature !== assetSignature) {
            delete assetsContainer.dataset.renderSignature;
            assetsContainer.replaceChildren();
            if (assetsWithCounts.length === 0) {
                setContainerMessage(assetsContainer, "Todavía no hay espacios ni herramientas registrados.");
            } else {
                for (const asset of assetsWithCounts) {
                    await renderAssetCard(assetsContainer, asset, timestamp, Number(maxAdvance));
                }
            }
            assetsContainer.dataset.renderSignature = assetSignature;
        } else {
            await refreshSelectedSlotCards(assetsWithCounts, timestamp, Number(maxAdvance));
        }
        const [myRecords, allRecords] = await Promise.all([
            loadMyRecords(),
            historyScope === "all" ? loadAllRecords() : Promise.resolve(null),
        ]);
        await renderMyReservations(reservationsContainer, timestamp, assetsWithCounts, myRecords);
        lastHistoryData = {
            records: historyScope === "all" ? allRecords : myRecords,
            assets: assetsWithCounts,
            timestamp,
        };
        renderReservationHistory();
    } catch (error) {
        console.error("Error al cargar los activos compartidos:", error);
        if (!assetsContainer.dataset.renderSignature) {
            setContainerMessage(assetsContainer, `No se pudieron cargar los activos: ${error?.shortMessage || error?.message || error}`);
        }
    } finally {
        refreshing = false;
    }
}

async function renderAssetCard(container, asset, timestamp, maxAdvance) {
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

    const activeLabel = document.createElement("p");
    activeLabel.className = "legend";
    activeLabel.textContent = `Tus reservas activas para este activo: ${asset.activeCount}/2`;
    card.appendChild(activeLabel);

    if (asset.type !== 0) {
        const unavailable = document.createElement("p");
        unavailable.className = "legend";
        unavailable.textContent = "Este activo no admite reservas de uso comunitario.";
        card.appendChild(unavailable);
        container.appendChild(card);
        return;
    }

    const currentSlot = Math.floor(timestamp / asset.duration);
    const firstAllowedSlot = currentSlot + 2;
    const lastAllowedSlot = Math.floor((timestamp + maxAdvance) / asset.duration);
    const picker = document.createElement("div");
    picker.style.display = "grid";
    picker.style.gap = ".4rem";
    const label = document.createElement("label");
    label.textContent = "Elegí fecha y hora del slot";
    label.style.display = "grid";
    label.style.gap = ".35rem";
    const input = document.createElement("input");
    input.type = "datetime-local";
    input.style.width = "min(18rem, 100%)";
    input.step = String(asset.duration);
    input.required = true;
    input.setAttribute("aria-label", `Fecha y hora para reservar ${asset.name}`);
    const status = document.createElement("p");
    status.className = "legend slot-availability";
    const reserveButton = document.createElement("button");
    reserveButton.type = "button";
    reserveButton.className = "reserve-slot-button";
    reserveButton.textContent = "Reservar este slot";
    reserveButton.disabled = true;
    label.appendChild(input);
    picker.append(label, status, reserveButton);
    card.appendChild(picker);

    if (firstAllowedSlot > lastAllowedSlot) {
        input.disabled = true;
        status.textContent = "No hay slots reservables dentro del límite de anticipación del contrato.";
    } else {
        input.min = dateTimeLocalForTimestamp(firstAllowedSlot * asset.duration);
        input.max = dateTimeLocalForTimestamp(lastAllowedSlot * asset.duration);
        input.value = selectedSlotDates.get(asset.id) || "";
        input.addEventListener("input", () => {
            selectedSlotDates.set(asset.id, input.value);
            reserveButton.disabled = true;
            status.textContent = "Comprobá la disponibilidad de la fecha elegida.";
        });
        input.addEventListener("change", () =>
            updateSelectedSlotAvailability(asset, input, status, reserveButton, maxAdvance)
        );
        reserveButton.addEventListener("click", () =>
            reserveAsset(asset, Number(input.dataset.slotId), maxAdvance)
        );
        if (input.value) {
            await updateSelectedSlotAvailability(asset, input, status, reserveButton, maxAdvance);
        } else {
            status.textContent = `Elegí una fecha entre ${formatSlot(firstAllowedSlot, asset.duration)} y ${formatSlot(lastAllowedSlot, asset.duration)}.`;
        }
    }

    container.appendChild(card);
}

async function refreshSelectedSlotCards(assets, timestamp, maxAdvance) {
    const updates = [];
    for (const asset of assets) {
        if (asset.type !== 0) continue;
        const card = document.getElementById(`asset-card-${asset.id}`);
        const input = card?.querySelector('input[type="datetime-local"]');
        const status = card?.querySelector(".slot-availability");
        const reserveButton = card?.querySelector(".reserve-slot-button");
        if (!input || !status || !reserveButton) continue;

        const firstAllowedSlot = Math.floor(timestamp / asset.duration) + 2;
        const lastAllowedSlot = Math.floor((timestamp + maxAdvance) / asset.duration);
        if (firstAllowedSlot > lastAllowedSlot) {
            input.disabled = true;
            status.textContent = "No hay slots reservables dentro del límite de anticipación del contrato.";
            reserveButton.disabled = true;
            continue;
        }
        input.disabled = false;
        if (document.activeElement !== input) {
            input.min = dateTimeLocalForTimestamp(firstAllowedSlot * asset.duration);
            input.max = dateTimeLocalForTimestamp(lastAllowedSlot * asset.duration);
        }
        if (!selectedSlotDates.has(asset.id)) continue;
        updates.push(updateSelectedSlotAvailability(asset, input, status, reserveButton, maxAdvance));
    }
    await Promise.all(updates);
}

async function renderMyReservations(container, timestamp, assets, myRecords) {
    const summary = document.getElementById("active-reservations-summary");
    if (!state.account) {
        if (container.textContent !== "Conectá tu wallet para consultar tus reservas.") {
            setContainerMessage(container, "Conectá tu wallet para consultar tus reservas.");
        }
        delete container.dataset.renderSignature;
        reservationTimeElements.clear();
        return;
    }

    try {
        const identity = `${state.contracts.SharedAssetNFT.target.toLowerCase()}:${state.account.toLowerCase()}`;
        if (container.dataset.identity !== identity) {
            container.dataset.identity = identity;
            delete container.dataset.renderSignature;
            reservationTimeElements.clear();
        }

        const assetById = new Map(assets.map((asset) => [asset.id, asset]));
        const reservations = [];
        for (const record of myRecords) {
            // Las canceladas solo aparecen en el historial.
            if (record.contractStatus === 2) continue;
            const { assetId, slotId } = record;
            const reservation = { completed: record.contractStatus === 1 };

            const asset = assetById.get(assetId);
            if (!asset) continue;
            const start = slotId * asset.duration;
            const end = (slotId + 1) * asset.duration;
            const status = reservation.completed
                ? "Completada"
                : timestamp < start
                    ? "Reservada"
                    : timestamp < end
                        ? "En curso"
                        : "Finalizada";
            let timeLabel;
            if (timestamp < start) {
                timeLabel = `Comienza en ${formatCountdown(start - timestamp)} · ${formatSlot(slotId, asset.duration)}`;
            } else if (timestamp < end) {
                timeLabel = `Finaliza en ${formatCountdown(end - timestamp)}`;
            } else {
                timeLabel = `Finalizó el ${formatSlot(slotId + 1, asset.duration)}`;
            }

            reservations.push({
                key: `${assetId}:${slotId}`,
                assetId,
                slotId,
                title: `${asset.name} · Slot ${slotId}`,
                status,
                timeLabel,
                action: !reservation.completed && timestamp < start
                    ? "cancelReservation"
                    : !reservation.completed && timestamp < end
                        ? "completeReservation"
                        : null,
            });
        }

        const signature = JSON.stringify([
            identity,
            reservations.map(({ key, title, status, action }) => [key, title, status, action]),
        ]);
        if (container.dataset.renderSignature !== signature) {
            container.replaceChildren();
            reservationTimeElements.clear();
            if (reservations.length === 0) {
                setContainerMessage(container, "No hay reservas vigentes ni completadas para esta wallet.");
            } else {
                for (const reservation of reservations) {
                    const card = document.createElement("article");
                    card.className = "metric";
                    card.dataset.reservationKey = reservation.key;
                    const title = document.createElement("h4");
                    title.textContent = reservation.title;
                    card.classList.add("reservation-card");
                    const stateLine = document.createElement("p");
                    stateLine.appendChild(statusBadge(reservation.status));
                    const timeLine = document.createElement("p");
                    timeLine.className = "legend";
                    timeLine.textContent = reservation.timeLabel;
                    card.append(title, stateLine, timeLine);
                    reservationTimeElements.set(reservation.key, timeLine);
                    if (reservation.action === "cancelReservation") {
                        addReservationAction(card, "Cancelar", reservation.action, reservation.assetId, reservation.slotId);
                    } else if (reservation.action === "completeReservation") {
                        addReservationAction(card, "Completar", reservation.action, reservation.assetId, reservation.slotId);
                    }
                    container.appendChild(card);
                }
            }
            container.dataset.renderSignature = signature;
        } else {
            for (const reservation of reservations) {
                const timeLine = reservationTimeElements.get(reservation.key);
                if (timeLine && timeLine.textContent !== reservation.timeLabel) {
                    timeLine.textContent = reservation.timeLabel;
                }
            }
        }
        if (summary && summary.textContent !== "El máximo es de 2 reservas activas por activo.") {
            summary.textContent = "El máximo es de 2 reservas activas por activo.";
        }
    } catch (error) {
        console.error("Error al consultar el historial de reservas:", error);
        const message = formatReservationHistoryError(error);
        if (!container.dataset.renderSignature && container.textContent !== message) {
            setContainerMessage(container, message);
        }
        if (summary && summary.textContent !== message) summary.textContent = message;
    }
}

function setupReservationHistoryFilters() {
    const btnMine = document.getElementById("filter-my-reservations");
    const btnAll = document.getElementById("filter-all-reservations");
    const statusSelect = document.getElementById("filter-reservation-status");
    const assetSelect = document.getElementById("filter-reservation-asset");
    const fromInput = document.getElementById("filter-reservation-from");
    const toInput = document.getElementById("filter-reservation-to");

    const setScope = (scope) => async () => {
        historyScope = scope;
        btnMine?.classList.toggle("active", scope === "mine");
        btnAll?.classList.toggle("active", scope === "all");
        lastHistoryData = null;
        renderReservationHistory();
        await renderReservations();
    };
    const bind = (element, event, handler) => {
        if (!element || element.dataset.listenerAttached) return;
        element.dataset.listenerAttached = "true";
        element.addEventListener(event, handler);
    };
    bind(btnMine, "click", setScope("mine"));
    bind(btnAll, "click", setScope("all"));
    // Cambiar un filtro no consulta la red: solo vuelve a dibujar los datos ya cargados.
    bind(statusSelect, "change", (e) => { historyStatusFilter = e.target.value; renderReservationHistory(); });
    bind(assetSelect, "change", (e) => { historyAssetFilter = e.target.value; renderReservationHistory(); });
    bind(fromInput, "change", (e) => { historyFrom = e.target.value; renderReservationHistory(); });
    bind(toInput, "change", (e) => { historyTo = e.target.value; renderReservationHistory(); });
}

function shortAddress(address) {
    return address && address !== ZERO_ADDRESS ? `${address.slice(0, 6)}...${address.slice(-4)}` : "-";
}

function formatDateTime(timestamp) {
    return timestamp ? new Date(timestamp * 1000).toLocaleString() : "-";
}

/// Convierte un yyyy-mm-dd del input en un timestamp local (inicio o fin del día).
function dayBoundary(value, endOfDay) {
    if (!value) return null;
    const [year, month, day] = value.split("-").map(Number);
    const date = endOfDay ? new Date(year, month - 1, day, 23, 59, 59) : new Date(year, month - 1, day, 0, 0, 0);
    return Math.floor(date.getTime() / 1000);
}

function syncHistoryAssetOptions(assets) {
    const select = document.getElementById("filter-reservation-asset");
    if (!select) return;
    const signature = JSON.stringify(assets.map((asset) => [asset.id, asset.name]));
    if (select.dataset.signature === signature) return;
    select.dataset.signature = signature;
    select.replaceChildren(new Option("Todos los activos", "all"));
    for (const asset of assets) select.add(new Option(`#${asset.id} · ${asset.name}`, String(asset.id)));
    select.value = assets.some((asset) => String(asset.id) === historyAssetFilter) ? historyAssetFilter : "all";
    if (select.value === "all") historyAssetFilter = "all";
}

function renderReservationHistory() {
    const body = document.getElementById("reservation-history-body");
    const counter = document.getElementById("reservation-history-count");
    if (!body) return;

    const emptyRow = (text) => {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 8;
        cell.style.textAlign = "center";
        cell.style.color = "#64748b";
        cell.textContent = text;
        row.appendChild(cell);
        body.replaceChildren(row);
    };

    if (!state?.account && historyScope === "mine") {
        if (counter) counter.textContent = "";
        emptyRow("Conectá tu wallet para consultar tus reservas.");
        return;
    }
    if (!lastHistoryData) {
        if (counter) counter.textContent = "";
        emptyRow("Cargando historial...");
        return;
    }

    const { records, assets, timestamp } = lastHistoryData;
    syncHistoryAssetOptions(assets);
    const assetById = new Map(assets.map((asset) => [asset.id, asset]));
    const from = dayBoundary(historyFrom, false);
    const to = dayBoundary(historyTo, true);

    const rows = records
        .map((record) => {
            const asset = assetById.get(record.assetId);
            return { record, asset, status: derivedStatus(record, asset, timestamp) };
        })
        .filter(({ record, status }) =>
            (historyStatusFilter === "all" || status === historyStatusFilter) &&
            (historyAssetFilter === "all" || String(record.assetId) === historyAssetFilter) &&
            (from === null || record.createdAt >= from) &&
            (to === null || record.createdAt <= to))
        .sort((a, b) => b.record.id - a.record.id);

    if (counter) counter.textContent = `Mostrando ${rows.length} de ${records.length} reservas.`;
    if (rows.length === 0) {
        emptyRow(records.length === 0
            ? "No hay reservas registradas todavía."
            : "Ninguna reserva coincide con los filtros elegidos.");
        return;
    }

    const me = state.account?.toLowerCase();
    const fragment = document.createDocumentFragment();
    for (const { record, asset, status } of rows) {
        const row = document.createElement("tr");
        const mine = me && record.reserver.toLowerCase() === me;
        const cells = [
            String(record.id),
            asset ? `${asset.name} (#${asset.id})` : `Activo #${record.assetId}`,
            asset ? formatSlot(record.slotId, asset.duration) : `Slot ${record.slotId}`,
            `${shortAddress(record.reserver)}${mine ? " (Vos)" : ""}`,
            STATUS_LABELS[status],
            formatDateTime(record.createdAt),
            formatDateTime(record.closedAt),
        ];
        for (const text of cells) {
            const cell = document.createElement("td");
            if (text === STATUS_LABELS[status]) cell.appendChild(statusBadge(text));
            else cell.textContent = text;
            row.appendChild(cell);
        }
        const actionCell = document.createElement("td");
        if (mine && asset) {
            if (status === "reserved") {
                addReservationAction(actionCell, "Cancelar", "cancelReservation", record.assetId, record.slotId);
            } else if (status === "inprogress") {
                addReservationAction(actionCell, "Completar", "completeReservation", record.assetId, record.slotId);
            }
        }
        row.appendChild(actionCell);
        fragment.appendChild(row);
    }
    body.replaceChildren(fragment);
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

async function updateSelectedSlotAvailability(asset, input, status, reserveButton, maxAdvance) {
    const selectedTimestamp = new Date(input.value).getTime() / 1000;
    if (!input.value || !Number.isFinite(selectedTimestamp)) {
        reserveButton.disabled = true;
        input.dataset.slotId = "";
        if (status.textContent !== "Elegí una fecha y hora válidas.") {
            status.textContent = "Elegí una fecha y hora válidas.";
        }
        return;
    }

    try {
        const timestamp = await getChainTimestamp();
        const slotId = Math.floor(selectedTimestamp / asset.duration);
        const currentSlot = Math.floor(timestamp / asset.duration);
        if (slotId < currentSlot + 2) {
            reserveButton.disabled = true;
            input.dataset.slotId = "";
            const message = "Elegí un slot desde dos intervalos después del actual.";
            if (status.textContent !== message) status.textContent = message;
            return;
        }
        if (slotId * asset.duration > timestamp + maxAdvance) {
            reserveButton.disabled = true;
            input.dataset.slotId = "";
            const message = "La fecha supera el límite de anticipación del contrato.";
            if (status.textContent !== message) status.textContent = message;
            return;
        }

        const snappedValue = dateTimeLocalForTimestamp(slotId * asset.duration);
        if (input.value !== snappedValue) input.value = snappedValue;
        selectedSlotDates.set(asset.id, input.value);
        input.dataset.slotId = String(slotId);
        const available = await state.contracts.SharedAssetNFT.isSlotAvailable(asset.id, slotId);
        const message = available
            ? `Disponible: ${formatSlot(slotId, asset.duration)}`
            : `Ese slot ya está ocupado: ${formatSlot(slotId, asset.duration)}`;
        if (status.textContent !== message) status.textContent = message;
        if (reserveButton.disabled === available) reserveButton.disabled = !available;
    } catch (error) {
        console.error("No se pudo consultar la disponibilidad del slot:", error);
        reserveButton.disabled = true;
        input.dataset.slotId = "";
        const message = "No se pudo consultar la disponibilidad. Revisá la conexión e intentá nuevamente.";
        if (status.textContent !== message) status.textContent = message;
    }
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

async function reserveAsset(asset, slotId, maxAdvance) {
    try {
        if (!Number.isSafeInteger(slotId) || slotId < 1) {
            throw new Error("Elegí primero una fecha y hora válidas.");
        }
        const timestamp = await getChainTimestamp();
        const currentSlot = Math.floor(timestamp / asset.duration);
        if (slotId < currentSlot + 2) {
            throw new Error("Elegí un slot desde dos intervalos después del actual.");
        }
        if (slotId * asset.duration > timestamp + maxAdvance) {
            throw new Error("La fecha supera el límite de anticipación del contrato.");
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
                if (slotId * asset.duration > latestTimestamp + maxAdvance) {
                    throw new Error("La fecha ya supera el límite de anticipación del contrato.");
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
