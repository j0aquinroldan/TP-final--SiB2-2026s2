import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { executeTransaction } from "../transactions.js";
import { renderSectionContractsFooter } from "./contractLinks.js";

let proposalRefreshTimer = null;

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

export async function initDAOModule(state) {
    const proposalsContainer = document.getElementById("proposals-container");
    if (!proposalsContainer) return;

    proposalsContainer.innerHTML = "<p>Cargando propuestas de la blockchain...</p>";

    try {
        const CommunityDAO = state.contracts?.CommunityDAO;

        if (!CommunityDAO) {
            throw new Error("Configurá la nueva dirección de CommunityDAO en frontend/contracts.js.");
        }

        // 1. Obtenemos el total de propuestas desde el contrato
        const proposalCountBig = await CommunityDAO.proposalCount();
        const count = Number(proposalCountBig);

        const proposals = [];
        
        // 2. Iteramos del 1 hasta el proposalCount para traer cada propuesta y su estado real
        for (let i = 1; i <= count; i++) {
            const prop = await CommunityDAO.proposals(i);
            const stateStr = await CommunityDAO.getState(i); // Consulta si está Active, Canceled, Executed, etc.
            
            proposals.push({
                id: Number(prop.id),
                proposer: prop.proposer,
                description: prop.description,
                voteCount: Number(prop.voteCount),
                deadline: Number(prop.deadline),
                executed: prop.executed,
                canceled: prop.canceled,
                status: stateStr
            });
        }
        const block = await state.provider.getBlock("latest");
        if (!block) throw new Error("No se pudo leer el último bloque de la red.");
        const chainTimestamp = Number(block.timestamp);

        // 3. Renderizamos el panel con formulario para crear y listado de propuestas
        let html = `
            <div style="margin-bottom: 20px; padding: 15px; background: #f9f9f9; border-radius: 8px; border: 1px solid #ddd;">
                <h4 style="margin-top: 0; color: #1b5e20;">Crear Nueva Propuesta Comunitaria</h4>
                <input type="text" id="input-proposal-desc" placeholder="Describe tu propuesta (ej: Paneles en la plaza principal)..." style="width: 100%; padding: 8px; margin-bottom: 8px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box;" />
                <button id="btn-create-proposal" style="background: #2e7d32; color: white; padding: 8px 14px; border: none; border-radius: 4px; cursor: pointer; font-weight: bold;">
                    Publicar Propuesta On-Chain
                </button>
            </div>
            <div style="display: flex; flex-direction: column; gap: 10px;">
        `;

        if (proposals.length === 0) {
            html += `<p>No hay propuestas registradas en la DAO todavía.</p>`;
        } else {
            // Mostramos de la más reciente a la más antigua
            for (let i = proposals.length - 1; i >= 0; i--) {
                const p = proposals[i];
                const deadlineDate = new Date(p.deadline * 1000).toLocaleString();

                let statusBadge = "🟢 Activa";
                if (p.status === "Canceled") statusBadge = "🔴 Cancelada";
                else if (p.status === "Executed") statusBadge = "🔵 Ejecutada";
                else if (p.status === "Succeeded") statusBadge = "🏆 Aprobada (Lista para ejecutar)";
                else if (p.status === "Defeated") statusBadge = "❌ Rechazada (No alcanzó quórum)";

                html += `
                    <div style="border: 1px solid #ddd; padding: 15px; border-radius: 6px; background: #fff;">
                        <h4 style="margin-top: 0;">Propuesta #${p.id}: ${escapeHtml(p.description)}</h4>
                        <p style="margin: 4px 0;"><strong>Creador:</strong> <small>${escapeHtml(p.proposer)}</small></p>
                        <p style="margin: 4px 0;"><strong>Votos Base:</strong> ${p.voteCount} / 2 (Quórum mínimo)</p>
                        <p style="margin: 4px 0;"><strong>Cierre de votación:</strong> ${deadlineDate}</p>
                        <p class="proposal-countdown" ${p.status === "Active" ? `data-active="true" data-deadline="${p.deadline}"` : ""} style="margin: 4px 0;"><strong>Tiempo restante:</strong> ${p.status === "Active" ? formatCountdown(p.deadline - chainTimestamp) : "Votación finalizada"}</p>
                        <p style="margin: 4px 0;"><small>Estado: <strong>${statusBadge}</strong></small></p>
                        
                        <div style="margin-top: 10px; display: flex; gap: 8px;">
                            ${p.status === "Active" ? `
                                <button class="btn btn-vote" data-id="${p.id}" style="background: #2e7d32; color: white; padding: 6px 12px; border: none; border-radius: 4px; cursor: pointer;">
                                    Emitir mi Voto
                                </button>` : ``}
                            ${p.status === "Succeeded" ? `
                                <button class="btn btn-execute" data-id="${p.id}" style="background: #0277bd; color: white; padding: 6px 12px; border: none; border-radius: 4px; cursor: pointer;">
                                    Ejecutar
                                </button>` : ``}
                        </div>
                    </div>
                `;
            }
        }

        html += '</div>';
        proposalsContainer.innerHTML = html;
        if (proposalRefreshTimer) clearInterval(proposalRefreshTimer);
        const hasActiveProposals = proposals.some((proposal) => proposal.status === "Active");
        proposalRefreshTimer = hasActiveProposals
            ? setInterval(() => refreshProposalCountdowns(state), 3000)
            : null;
        renderSectionContractsFooter(document.getElementById("panel-governance") || proposalsContainer.closest("section"), "governance");

        // 4. Listener para crear nueva propuesta
        const btnCreate = document.getElementById("btn-create-proposal");
        if (btnCreate) {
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
                        createTransaction: () => CommunityDAO.createProposal(description),
                        onConfirmed: () => initDAOModule(state),
                    });
                } catch (err) {
                    console.error("Error al crear propuesta:", err);
                    alert("No se pudo crear la propuesta: " + (err.reason || "Verifica si posees el rol de consumidor en el AccessManager"));
                    btnCreate.innerText = "Publicar Propuesta On-Chain";
                    btnCreate.disabled = false;
                }
            };
        }

        // 5. Listeners para los botones de votación
        document.querySelectorAll(".btn-vote").forEach(button => {
            button.addEventListener("click", async (e) => {
                const proposalId = e.target.getAttribute("data-id");
                await castRealVote(state, proposalId);
            });
        });

        // 6. Listeners para ejecutar propuestas aprobadas
        document.querySelectorAll(".btn-execute").forEach(button => {
            button.addEventListener("click", async (e) => {
                const proposalId = e.target.getAttribute("data-id");
                await executeRealProposal(state, proposalId);
            });
        });

    } catch (error) {
        console.error("Error al cargar propuestas:", error);
        proposalsContainer.textContent = error?.message || "Error al conectar con el contrato de la DAO on-chain.";
        proposalsContainer.style.color = "red";
    }
}

async function refreshProposalCountdowns(state) {
    const countdowns = document.querySelectorAll('.proposal-countdown[data-active="true"]');
    if (countdowns.length === 0) return;
    try {
        const block = await state.provider.getBlock("latest");
        if (!block) throw new Error("No se pudo leer el último bloque de la red.");
        const timestamp = Number(block.timestamp);
        const expired = Array.from(countdowns).some((item) => Number(item.dataset.deadline) <= timestamp);
        if (expired) {
            clearInterval(proposalRefreshTimer);
            proposalRefreshTimer = null;
            await initDAOModule(state);
            return;
        }
        for (const item of countdowns) {
            item.innerHTML = `<strong>Tiempo restante:</strong> ${formatCountdown(Number(item.dataset.deadline) - timestamp)}`;
        }
    } catch (error) {
        console.error("No se pudo actualizar la cuenta regresiva de propuestas:", error);
    }
}

async function castRealVote(state, proposalId) {
    const CommunityDAO = state.contracts.CommunityDAO;
    await executeTransaction({
        title: "Emitir voto",
        description: "Tu voto de miembro se registrará una sola vez para esta propuesta.",
        details: [
            { label: "Propuesta", value: `#${proposalId}` },
            { label: "Contrato", value: "CommunityDAO.vote()" },
        ],
        createTransaction: () => CommunityDAO.vote(proposalId),
        onConfirmed: () => initDAOModule(state),
    });
}

async function executeRealProposal(state, proposalId) {
    const CommunityDAO = state.contracts.CommunityDAO;
    await executeTransaction({
        title: "Ejecutar propuesta aprobada",
        description: "Se ejecutará en blockchain la acción aprobada por la comunidad.",
        details: [
            { label: "Propuesta", value: `#${proposalId}` },
            { label: "Contrato", value: "CommunityDAO.executeProposal()" },
        ],
        createTransaction: () => CommunityDAO.executeProposal(proposalId),
        onConfirmed: () => initDAOModule(state),
    });
}