import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { ADDRESSES, ACCESS_MANAGER_ABI, getAddressExplorerUrl } from "../contracts.js";
import { executeTransaction } from "../transactions.js";
import { renderSectionContractsFooter } from "./contractLinks.js";

const COUNTDOWN_INTERVAL_MS = 3000;
// Cada cuántos ticks de la cuenta regresiva se revisa si alguna propuesta cambió de estado
// (por ejemplo, porque otro vecino votó y se alcanzó el quórum).
const STATE_POLL_EVERY_TICKS = 4;

// Firmas de las acciones que la DAO puede ejecutar, para codificar y mostrar el calldata.
const DAO_ACTIONS_ABI = [
    "function assignInspector(address account)",
    "function revokeInspector(address account)",
    "function setQrVerifier(address newVerifier)",
    "function setDaoContract(address newDaoContract)",
    "function createAsset(uint8 assetType,string assetUri,bytes32 deviceHash,uint256 slotDuration,uint256 fractionSupply,uint256 fractionPrice,uint256 walletCap,uint256 saleDeadline)",
];
const daoActionsInterface = new ethers.Interface(DAO_ACTIONS_ABI);

const STATUS_FILTERS = [
    { value: "open", label: "En curso (activas y aprobadas)", match: (p) => p.status === "Active" || p.status === "Succeeded" },
    { value: "active", label: "En votación", match: (p) => p.status === "Active" },
    { value: "succeeded", label: "Aprobadas, listas para ejecutar", match: (p) => p.status === "Succeeded" },
    { value: "executed", label: "Ejecutadas", match: (p) => p.status === "Executed" },
    { value: "defeated", label: "Rechazadas (sin quórum)", match: (p) => p.status === "Defeated" },
    { value: "canceled", label: "Canceladas", match: (p) => p.status === "Canceled" },
    { value: "all", label: "Todas (historial completo)", match: () => true },
];

const STATUS_BADGES = {
    Active: "🟢 En votación",
    Succeeded: "✅ Aprobada (quórum alcanzado)",
    Executed: "🔵 Ejecutada",
    Defeated: "❌ Rechazada (no alcanzó quórum)",
    Canceled: "🔴 Cancelada",
};

let proposalRefreshTimer = null;
let countdownTicks = 0;
let statusFilter = "open";
let onlyMineFilter = false;
let lastRenderedStates = new Map();

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
    })[character]);
}

function formatCountdown(seconds) {
    const remaining = Math.max(0, seconds);
    const minutes = Math.floor(remaining / 60);
    const secs = remaining % 60;
    return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function isSameAddress(a, b) {
    return Boolean(a) && Boolean(b) && a.toLowerCase() === b.toLowerCase();
}

async function getChainTimestamp(state) {
    const block = await state.provider.getBlock("latest");
    if (!block) throw new Error("No se pudo leer el último bloque de la red.");
    return Number(block.timestamp);
}

function describeAction(action) {
    if (!action || action.target === ethers.ZeroAddress) return null;
    const described = {
        target: action.target,
        value: action.value.toString(),
        data: action.data,
        summary: "Llamada on-chain sin decodificar",
    };
    try {
        const parsed = daoActionsInterface.parseTransaction({ data: action.data });
        if (parsed) {
            const args = parsed.args.map((arg) => String(arg));
            described.function = parsed.name;
            described.arguments = args;
            described.summary = `${parsed.name}(${args.join(", ")})`;
        }
    } catch {
        // La propuesta apunta a una función que la DApp no conoce: se muestra el calldata crudo.
    }
    if (isSameAddress(action.target, ADDRESSES.AccessManager)) {
        described.contract = "CommunityAccessManager";
    } else if (isSameAddress(action.target, ADDRESSES.SharedAssetNFT)) {
        described.contract = "SharedAssetNFT";
    }
    return described;
}

async function loadProposals(state) {
    const CommunityDAO = state.contracts.CommunityDAO;
    const [proposalCountBig, quorumBig] = await Promise.all([
        CommunityDAO.proposalCount(),
        CommunityDAO.MIN_QUORUM(),
    ]);
    const count = Number(proposalCountBig);
    const quorum = Number(quorumBig);

    const proposals = [];
    for (let id = 1; id <= count; id++) {
        const [raw, status, action, hasVoted] = await Promise.all([
            CommunityDAO.proposals(id),
            CommunityDAO.getState(id),
            CommunityDAO.proposalActions(id),
            state.account ? CommunityDAO.hasMemberVoted(id, state.account) : Promise.resolve(false),
        ]);
        proposals.push({
            id: Number(raw.id),
            proposer: raw.proposer,
            description: raw.description,
            voteCount: Number(raw.voteCount),
            deadline: Number(raw.deadline),
            executed: raw.executed,
            canceled: raw.canceled,
            status,
            action: describeAction(action),
            hasVoted,
            isMine: isSameAddress(raw.proposer, state.account),
        });
    }
    return { proposals, quorum };
}

export async function initDAOModule(state) {
    const proposalsContainer = document.getElementById("proposals-container");
    if (!proposalsContainer) return;

    if (!proposalsContainer.dataset.rendered) {
        proposalsContainer.innerHTML = "<p>Cargando propuestas de la blockchain...</p>";
    }

    try {
        const CommunityDAO = state.contracts?.CommunityDAO;
        if (!CommunityDAO) {
            throw new Error("Configurá la nueva dirección de CommunityDAO en frontend/contracts.js.");
        }

        const [{ proposals, quorum }, chainTimestamp] = await Promise.all([
            loadProposals(state),
            getChainTimestamp(state),
        ]);

        lastRenderedStates = new Map(proposals.map((proposal) => [proposal.id, proposal.status]));
        const filter = STATUS_FILTERS.find((item) => item.value === statusFilter) || STATUS_FILTERS[0];
        const visible = proposals.filter((proposal) =>
            filter.match(proposal) && (!onlyMineFilter || proposal.isMine)
        );

        proposalsContainer.style.color = "";
        proposalsContainer.innerHTML = `
            ${renderForms()}
            ${renderFilters(proposals, visible.length)}
            <div style="display: flex; flex-direction: column; gap: 10px;">
                ${visible.length === 0
                    ? `<p>${escapeHtml(emptyMessage(proposals.length))}</p>`
                    : visible
                        .slice()
                        .sort((a, b) => b.id - a.id)
                        .map((proposal) => renderProposalCard(proposal, quorum, chainTimestamp))
                        .join("")}
            </div>
        `;
        proposalsContainer.dataset.rendered = "true";

        attachFilterListeners(state);
        attachCreateProposalListener(state);
        attachInspectorProposalListener(state);
        attachProposalActionListeners(state, visible, quorum);
        scheduleRefresh(state, proposals);

        renderSectionContractsFooter(
            document.getElementById("panel-governance") || proposalsContainer.closest("section"),
            "governance"
        );
    } catch (error) {
        console.error("Error al cargar propuestas:", error);
        delete proposalsContainer.dataset.rendered;
        proposalsContainer.textContent = error?.message || "Error al conectar con el contrato de la DAO on-chain.";
        proposalsContainer.style.color = "red";
    }
}

function emptyMessage(totalProposals) {
    if (totalProposals === 0) return "No hay propuestas registradas en la DAO todavía.";
    if (onlyMineFilter) return "No tenés propuestas con ese estado. Cambiá el filtro para ver el resto del historial.";
    return "No hay propuestas con ese estado. Cambiá el filtro para ver el resto del historial.";
}

function renderForms() {
    return `
        <div style="display: grid; gap: 12px; margin-bottom: 20px;">
            <div style="padding: 15px; background: #f9f9f9; border-radius: 8px; border: 1px solid #ddd;">
                <h4 style="margin-top: 0; color: #1b5e20;">Crear Nueva Propuesta Comunitaria</h4>
                <input type="text" id="input-proposal-desc" placeholder="Describe tu propuesta (ej: Paneles en la plaza principal)..." style="width: 100%; padding: 8px; margin-bottom: 8px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box;" />
                <button id="btn-create-proposal" style="background: #2e7d32; color: white; padding: 8px 14px; border: none; border-radius: 4px; cursor: pointer; font-weight: bold;">
                    Publicar Propuesta On-Chain
                </button>
            </div>

            <div style="padding: 15px; background: #f4f8fc; border-radius: 8px; border: 1px solid #d6e4f0;">
                <h4 style="margin-top: 0; color: #0277bd;">Inspectores Técnicos</h4>
                <p class="legend" style="margin: 0 0 8px;">
                    El alta y la baja de inspectores no tienen administrador: cualquier vecino registrado
                    puede proponer la wallet de un candidato (sea propia o de un tercero) y, al alcanzar
                    el quórum, la propuesta se ejecuta con una firma. La DAO llama a
                    <code>assignInspector()</code> o <code>revokeInspector()</code> en el
                    <code>CommunityAccessManager</code>.
                </p>
                <form id="propose-inspector-form" style="display: grid; gap: 8px;">
                    <label style="display: grid; gap: 4px;">
                        <span>Acción a proponer</span>
                        <select id="input-inspector-action" style="padding: 8px; border: 1px solid #ccc; border-radius: 4px;">
                            <option value="assignInspector">Asignar el rol de Inspector Técnico</option>
                            <option value="revokeInspector">Revocar el rol de Inspector Técnico</option>
                        </select>
                    </label>
                    <input type="text" id="input-inspector-address" placeholder="Wallet del candidato (0x...)" style="width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box;" required />
                    <input type="text" id="input-inspector-reason" placeholder="Motivo o antecedentes (opcional)" style="width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box;" />
                    <div>
                        <button type="submit" style="background: #0277bd; color: white; padding: 8px 14px; border: none; border-radius: 4px; cursor: pointer; font-weight: bold;">
                            Proponer a la DAO
                        </button>
                    </div>
                    <p id="inspector-proposal-status" class="legend" style="margin: 0;"></p>
                </form>
            </div>
        </div>
    `;
}

function renderFilters(allProposals, visibleCount) {
    const counts = STATUS_FILTERS.reduce((accumulator, filter) => {
        accumulator[filter.value] = allProposals.filter((proposal) =>
            filter.match(proposal) && (!onlyMineFilter || proposal.isMine)
        ).length;
        return accumulator;
    }, {});

    return `
        <div style="display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 14px; padding: 10px 12px; background: #fff; border: 1px solid #e6edf5; border-radius: 8px;">
            <label style="display: flex; align-items: center; gap: 6px;">
                <strong>Estado:</strong>
                <select id="dao-filter-status" style="padding: 6px; border: 1px solid #cbd5e1; border-radius: 6px;">
                    ${STATUS_FILTERS.map((filter) => `
                        <option value="${filter.value}" ${filter.value === statusFilter ? "selected" : ""}>
                            ${escapeHtml(filter.label)} (${counts[filter.value]})
                        </option>
                    `).join("")}
                </select>
            </label>
            <label style="display: flex; align-items: center; gap: 6px;">
                <input type="checkbox" id="dao-filter-mine" ${onlyMineFilter ? "checked" : ""} />
                Solo las propuestas que yo propuse
            </label>
            <span class="legend">Mostrando ${visibleCount} de ${allProposals.length} propuestas.</span>
        </div>
    `;
}

function renderProposalCard(proposal, quorum, chainTimestamp) {
    const badge = STATUS_BADGES[proposal.status] || proposal.status;
    const deadlineDate = new Date(proposal.deadline * 1000).toLocaleString();
    const votingOpen = chainTimestamp < proposal.deadline && !proposal.executed && !proposal.canceled;
    const quorumReached = proposal.voteCount >= quorum;
    const proposerUrl = getAddressExplorerUrl(proposal.proposer);

    const countdown = proposal.status === "Active"
        ? `<p class="proposal-countdown" data-active="true" data-deadline="${proposal.deadline}" style="margin: 4px 0;"><strong>Tiempo restante:</strong> ${formatCountdown(proposal.deadline - chainTimestamp)}</p>`
        : `<p style="margin: 4px 0;"><strong>Tiempo restante:</strong> ${
            quorumReached && votingOpen
                ? "No aplica: el quórum ya se alcanzó y la propuesta puede ejecutarse ahora."
                : "Votación finalizada"
        }</p>`;

    const actionBlock = proposal.action
        ? `<p style="margin: 4px 0;"><strong>Acción on-chain:</strong> <code>${escapeHtml(proposal.action.summary)}</code>
             <br><small>Destino: ${escapeHtml(proposal.action.contract || "contrato externo")} · ${escapeHtml(proposal.action.target)}</small></p>`
        : "";

    const buttons = [];
    if (votingOpen && !proposal.hasVoted) {
        buttons.push(`<button class="btn btn-vote" data-id="${proposal.id}" style="background: #2e7d32; color: white; padding: 6px 12px; border: none; border-radius: 4px; cursor: pointer;">Emitir mi Voto</button>`);
    }
    if (proposal.status === "Succeeded") {
        buttons.push(`<button class="btn btn-execute" data-id="${proposal.id}" style="background: #0277bd; color: white; padding: 6px 12px; border: none; border-radius: 4px; cursor: pointer;">Ejecutar</button>`);
    }
    if (proposal.isMine && votingOpen && !quorumReached) {
        buttons.push(`<button class="btn btn-cancel-proposal" data-id="${proposal.id}" style="background: #b71c1c; color: white; padding: 6px 12px; border: none; border-radius: 4px; cursor: pointer;">Cancelar mi propuesta</button>`);
    }

    return `
        <div style="border: 1px solid #ddd; padding: 15px; border-radius: 6px; background: #fff;" data-proposal-card="${proposal.id}">
            <h4 style="margin-top: 0;">Propuesta #${proposal.id}: ${escapeHtml(proposal.description)}</h4>
            <p style="margin: 4px 0;"><strong>Creador:</strong>
                <small>${proposerUrl ? `<a href="${proposerUrl}" target="_blank" rel="noopener noreferrer">${escapeHtml(proposal.proposer)}</a>` : escapeHtml(proposal.proposer)}</small>
                ${proposal.isMine ? '<span style="background:#e8f5e9;color:#1b5e20;border-radius:4px;padding:1px 6px;font-size:.75rem;">la propuse yo</span>' : ""}
            </p>
            <p style="margin: 4px 0;"><strong>Votos Base:</strong> ${proposal.voteCount} / ${quorum} (Quórum mínimo)${quorumReached ? " ✅" : ""}</p>
            <p style="margin: 4px 0;"><strong>Cierre de votación:</strong> ${escapeHtml(deadlineDate)}</p>
            ${countdown}
            ${actionBlock}
            <p style="margin: 4px 0;"><small>Estado: <strong>${escapeHtml(badge)}</strong>${proposal.hasVoted ? " · ya emitiste tu voto" : ""}</small></p>
            <div style="margin-top: 10px; display: flex; gap: 8px; flex-wrap: wrap;">${buttons.join("")}</div>
        </div>
    `;
}

function attachFilterListeners(state) {
    const statusSelect = document.getElementById("dao-filter-status");
    if (statusSelect) {
        statusSelect.onchange = async () => {
            statusFilter = statusSelect.value;
            await initDAOModule(state);
        };
    }
    const mineCheckbox = document.getElementById("dao-filter-mine");
    if (mineCheckbox) {
        mineCheckbox.onchange = async () => {
            onlyMineFilter = mineCheckbox.checked;
            await initDAOModule(state);
        };
    }
}

function attachCreateProposalListener(state) {
    const btnCreate = document.getElementById("btn-create-proposal");
    if (!btnCreate) return;
    btnCreate.onclick = async () => {
        const descInput = document.getElementById("input-proposal-desc");
        const description = descInput.value.trim();
        if (!description) {
            alert("Por favor escribe una descripción para la propuesta.");
            return;
        }
        try {
            await executeTransaction({
                title: "Crear propuesta comunitaria",
                description: "Se publicará la propuesta en la DAO y quedará registrada en blockchain.",
                details: [
                    { label: "Descripción", value: description },
                    { label: "Contrato", value: "CommunityDAO.createProposal()" },
                ],
                createTransaction: () => state.contracts.CommunityDAO.createProposal(description),
                onConfirmed: async () => {
                    descInput.value = "";
                    await initDAOModule(state);
                },
            });
        } catch (err) {
            console.error("Error al crear propuesta:", err);
            alert("No se pudo crear la propuesta: " + (err.reason || "Verifica si posees el rol de consumidor en el AccessManager"));
        }
    };
}

function attachInspectorProposalListener(state) {
    const form = document.getElementById("propose-inspector-form");
    if (!form) return;
    form.onsubmit = async (event) => {
        event.preventDefault();
        const status = document.getElementById("inspector-proposal-status");
        const addressInput = document.getElementById("input-inspector-address");
        const reasonInput = document.getElementById("input-inspector-reason");
        const action = document.getElementById("input-inspector-action").value;
        const isRevocation = action === "revokeInspector";
        const candidate = addressInput.value.trim();
        const reason = reasonInput.value.trim();
        status.className = "legend";

        if (!ethers.isAddress(candidate)) {
            status.textContent = "Ingresá una dirección de wallet válida (0x...).";
            status.className = "transaction-error";
            return;
        }
        if (!ADDRESSES.AccessManager) {
            status.textContent = "Configurá la dirección de CommunityAccessManager en frontend/contracts.js.";
            status.className = "transaction-error";
            return;
        }

        const normalized = ethers.getAddress(candidate);
        try {
            const accessManager = new ethers.Contract(ADDRESSES.AccessManager, ACCESS_MANAGER_ABI, state.provider);
            const inspectorRole = await accessManager.INSPECTOR_ROLE();
            const alreadyInspector = await accessManager.hasRole(inspectorRole, normalized);
            if (!isRevocation && alreadyInspector) {
                status.textContent = "Esa wallet ya tiene el rol de inspector.";
                status.className = "transaction-error";
                return;
            }
            if (isRevocation && !alreadyInspector) {
                status.textContent = "Esa wallet no tiene el rol de inspector: no hay nada que revocar.";
                status.className = "transaction-error";
                return;
            }
        } catch (error) {
            // Si falla la lectura se deja seguir: el contrato valida igual al ejecutar la propuesta.
            console.error("No se pudo verificar el rol del candidato:", error);
        }

        const calldata = daoActionsInterface.encodeFunctionData(action, [normalized]);
        const description = isRevocation
            ? `Revocar el rol de Inspector Técnico a ${normalized}${reason ? ` — ${reason}` : ""}`
            : `Asignar Inspector Técnico a ${normalized}${reason ? ` — ${reason}` : ""}`;

        try {
            await executeTransaction({
                title: isRevocation ? "Proponer la baja de un inspector" : "Proponer inspector técnico",
                description: `La propuesta ejecutará ${action}() en el AccessManager cuando alcance el quórum.`,
                details: [
                    { label: isRevocation ? "Inspector" : "Candidato", value: normalized },
                    { label: "Destino", value: `CommunityAccessManager (${ADDRESSES.AccessManager})` },
                    { label: "Acción", value: `${action}(address)` },
                    { label: "Contrato", value: "CommunityDAO.createProposalWithAction()" },
                ],
                createTransaction: () => state.contracts.CommunityDAO.createProposalWithAction(
                    description,
                    ADDRESSES.AccessManager,
                    0,
                    calldata
                ),
                onConfirmed: async () => {
                    form.reset();
                    statusFilter = "open";
                    await initDAOModule(state);
                },
            });
        } catch (error) {
            console.error("No se pudo proponer al inspector:", error);
            status.textContent = error?.reason || error?.shortMessage || error?.message || "No se pudo crear la propuesta.";
            status.className = "transaction-error";
        }
    };
}

function attachProposalActionListeners(state, visibleProposals, quorum) {
    const byId = new Map(visibleProposals.map((proposal) => [proposal.id, proposal]));

    document.querySelectorAll(".btn-vote").forEach((button) => {
        button.addEventListener("click", () => castRealVote(state, Number(button.dataset.id)));
    });
    document.querySelectorAll(".btn-execute").forEach((button) => {
        button.addEventListener("click", () =>
            executeRealProposal(state, byId.get(Number(button.dataset.id)), quorum)
        );
    });
    document.querySelectorAll(".btn-cancel-proposal").forEach((button) => {
        button.addEventListener("click", () => cancelOwnProposal(state, Number(button.dataset.id)));
    });
}

function scheduleRefresh(state, proposals) {
    if (proposalRefreshTimer) clearInterval(proposalRefreshTimer);
    proposalRefreshTimer = null;
    countdownTicks = 0;
    const needsRefresh = proposals.some((proposal) => proposal.status === "Active" || proposal.status === "Succeeded");
    if (!needsRefresh) return;
    proposalRefreshTimer = setInterval(() => refreshProposals(state), COUNTDOWN_INTERVAL_MS);
}

async function refreshProposals(state) {
    try {
        const timestamp = await getChainTimestamp(state);
        const countdowns = document.querySelectorAll('.proposal-countdown[data-active="true"]');
        for (const item of countdowns) {
            item.innerHTML = `<strong>Tiempo restante:</strong> ${formatCountdown(Number(item.dataset.deadline) - timestamp)}`;
        }

        countdownTicks += 1;
        const expired = Array.from(countdowns).some((item) => Number(item.dataset.deadline) <= timestamp);
        if (!expired && countdownTicks % STATE_POLL_EVERY_TICKS !== 0) return;

        // Relee los estados on-chain: si alguien más votó y se alcanzó el quórum, la propuesta
        // pasa a "Succeeded" al instante y hay que volver a pintar los botones.
        const CommunityDAO = state.contracts.CommunityDAO;
        let changed = expired;
        if (!changed) {
            for (const [id, previousStatus] of lastRenderedStates) {
                if (previousStatus !== "Active" && previousStatus !== "Succeeded") continue;
                const status = await CommunityDAO.getState(id);
                if (status !== previousStatus) {
                    changed = true;
                    break;
                }
            }
            if (!changed) {
                const count = Number(await CommunityDAO.proposalCount());
                changed = count !== lastRenderedStates.size;
            }
        }

        if (changed) {
            clearInterval(proposalRefreshTimer);
            proposalRefreshTimer = null;
            await initDAOModule(state);
        }
    } catch (error) {
        console.error("No se pudo actualizar el estado de las propuestas:", error);
    }
}

async function castRealVote(state, proposalId) {
    await executeTransaction({
        title: "Emitir voto",
        description: "Tu voto de miembro se registrará una sola vez para esta propuesta. Si con tu voto se alcanza el quórum, la propuesta queda lista para ejecutarse sin esperar el cierre.",
        details: [
            { label: "Propuesta", value: `#${proposalId}` },
            { label: "Contrato", value: "CommunityDAO.vote()" },
        ],
        createTransaction: () => state.contracts.CommunityDAO.vote(proposalId),
        onConfirmed: () => initDAOModule(state),
    });
}

async function cancelOwnProposal(state, proposalId) {
    await executeTransaction({
        title: "Cancelar propuesta",
        description: "Solo podés cancelar tu propia propuesta mientras siga en votación y no haya alcanzado el quórum.",
        details: [
            { label: "Propuesta", value: `#${proposalId}` },
            { label: "Contrato", value: "CommunityDAO.cancelProposal()" },
        ],
        createTransaction: () => state.contracts.CommunityDAO.cancelProposal(proposalId),
        onConfirmed: () => initDAOModule(state),
    });
}

async function executeRealProposal(state, proposal, quorum) {
    if (!proposal) return;
    await executeTransaction({
        title: "Ejecutar propuesta aprobada",
        description: "La propuesta ya alcanzó el quórum: se ejecutará en blockchain la acción aprobada por la comunidad.",
        details: [
            { label: "Propuesta", value: `#${proposal.id}` },
            { label: "Votos", value: `${proposal.voteCount} / ${quorum}` },
            ...(proposal.action ? [{ label: "Acción", value: proposal.action.summary }] : []),
            { label: "Contrato", value: "CommunityDAO.executeProposal()" },
        ],
        createTransaction: () => state.contracts.CommunityDAO.executeProposal(proposal.id),
        onConfirmed: () => initDAOModule(state),
    });
}
