import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";

export async function initDAOModule(state) {
    const proposalsContainer = document.getElementById("proposals-container");
    if (!proposalsContainer) return;

    proposalsContainer.innerHTML = "<p>Cargando propuestas de la blockchain...</p>";

    try {
        const CommunityDAO = state.contracts?.CommunityDAO;

        if (!CommunityDAO) {
            throw new Error("El contrato CommunityDAO no está inicializado en state.contracts");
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
                        <h4 style="margin-top: 0;">Propuesta #${p.id}: ${p.description}</h4>
                        <p style="margin: 4px 0;"><strong>Creador:</strong> <small>${p.proposer}</small></p>
                        <p style="margin: 4px 0;"><strong>Votos Base:</strong> ${p.voteCount} / 3 (Quórum mínimo)</p>
                        <p style="margin: 4px 0;"><strong>Cierre de votación:</strong> ${deadlineDate}</p>
                        <p style="margin: 4px 0;"><small>Estado: <strong>${statusBadge}</strong></small></p>
                        
                        <div style="margin-top: 10px; display: flex; gap: 8px;">
                            ${p.status === "Active" ? `
                                <button class="btn btn-vote" data-id="${p.id}" style="background: #2e7d32; color: white; padding: 6px 12px; border: none; border-radius: 4px; cursor: pointer;">
                                    Emitir mi Voto
                                </` : ``}
                            ${p.status === "Succeeded" ? `
                                <button class="btn btn-execute" data-id="${p.id}" style="background: #0277bd; color: white; padding: 6px 12px; border: none; border-radius: 4px; cursor: pointer;">
                                    Ejecutar Propuesta
                                </button>` : ``}
                        </div>
                    </div>
                `;
            }
        }

        html += '</div>';
        proposalsContainer.innerHTML = html;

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
                    btnCreate.innerText = "Firmando en MetaMask...";
                    btnCreate.disabled = true;

                    const tx = await CommunityDAO.createProposal(description);
                    await tx.wait();

                    alert("¡Propuesta publicada con éxito en la DAO!");
                    await initDAOModule(state);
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
        proposalsContainer.innerHTML = "<p style='color: red;'>Error al conectar con el contrato de la DAO on-chain. Revisa la consola (F12).</p>";
    }
}

async function castRealVote(state, proposalId) {
    try {
        const CommunityDAO = state.contracts.CommunityDAO;
        alert(`Iniciando transacción de voto para la propuesta #${proposalId}... Confirma en MetaMask.`);

        const tx = await CommunityDAO.vote(proposalId);
        await tx.wait();

        alert("¡Voto registrado con éxito en la blockchain!");
        await initDAOModule(state);

    } catch (error) {
        console.error("Error al emitir voto:", error);
        let reason = error.reason || error.message || "Falla en la ejecución";
        if (reason.includes("already voted")) {
            alert("⚠️ Ya has emitido tu voto en esta propuesta anteriormente.");
        } else if (reason.includes("User is not a registered consumer")) {
            alert("⚠️ Tu billetera no cuenta con el rol de consumidor registrado en el AccessManager.");
        } else {
            alert("No se pudo emitir el voto: " + reason);
        }
    }
}

async function executeRealProposal(state, proposalId) {
    try {
        const CommunityDAO = state.contracts.CommunityDAO;
        alert(`Ejecutando propuesta #${proposalId}... Confirma en MetaMask.`);

        const tx = await CommunityDAO.executeProposal(proposalId);
        await tx.wait();

        alert("¡Propuesta ejecutada con éxito!");
        await initDAOModule(state);

    } catch (error) {
        console.error("Error al ejecutar propuesta:", error);
        alert("No se pudo ejecutar: " + (error.reason || error.message));
    }
}