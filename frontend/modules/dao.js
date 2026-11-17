// frontend/modules/dao.js

export async function initDAOModule(state) {
    const proposalsContainer = document.getElementById("proposals-container");
    if (!proposalsContainer) return;

    proposalsContainer.innerHTML = "<p>Cargando propuestas de la DAO...</p>";

    try {
        // Aca se puede hacer la llamada real al contrato CommunityDAO usando state.contracts o state.signer
        // const daoContract = new ethers.Contract(ADDRESSES.CommunityDAO, DAO_ABI, state.signer);
        // const proposals = await daoContract.getAllProposals();

        // Simulación visual:
        const mockProposals = [
            { id: 1, description: "Instalación de paneles solares comunitarios en plaza principal", votes: 4, active: true },
            { id: 2, description: "Adquisición de cortacésped eléctrico para la biblioteca de herramientas", votes: 2, active: true }
        ];

        if (mockProposals.length === 0) {
            proposalsContainer.innerHTML = "<p>No hay propuestas activas en este momento.</p>";
            return;
        }

        let html = '<div style="display: flex; flex-direction: column; gap: 10px;">';
        
        mockProposals.forEach(prop => {
            html += `
                <div style="border: 1px solid #ddd; padding: 15px; border-radius: 6px; background: #fff;">
                    <h4>Propuesta #${prop.id}: ${prop.description}</h4>
                    <p><strong>Votos Base acumulados:</strong> ${prop.votes} / 3 (Quórum)</p>
                    <button class="btn btn-vote" data-id="${prop.id}" style="background: #2e7d32; color: white; padding: 8px 14px; border: none; border-radius: 4px; cursor: pointer;">
                        Emitir mi Voto Base (1 Voto)
                    </button>
                </div>
            `;
        });

        html += '</div>';
        proposalsContainer.innerHTML = html;

        // Listener para los botones de votación
        document.querySelectorAll(".btn-vote").forEach(button => {
            button.addEventListener("click", async (e) => {
                const proposalId = e.target.getAttribute("data-id");
                await castVote(state, proposalId);
            });
        });

    } catch (error) {
        console.error("Error al cargar propuestas:", error);
        proposalsContainer.innerHTML = "<p style='color: red;'>Error al conectar con el contrato de la DAO.</p>";
    }
}

async function castVote(state, proposalId) {
    try {
        alert(`Enviando transacción de voto para la propuesta #${proposalId}...`);
        // Lógica de contrato real:
        // const tx = await state.contracts.CommunityDAO.vote(proposalId);
        // await tx.wait();
        alert("¡Voto registrado con éxito! (1 Miembro = 1 Voto aplicado)");
    } catch (error) {
        console.error("Error al votar:", error);
        alert("No se pudo emitir el voto (es posible que ya hayas votado en esta propuesta).");
    }
}