import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { ADDRESSES, ABI } from "../contracts.js";
import { executeTransaction } from "../transactions.js";
import { renderSectionContractsFooter } from "./contractLinks.js";

let contract = null;
let userAccount = null;
let historyFilterMode = "mine";   // "mine" | "all"
let historyRoleFilter = "all";    // "all" | "provider" | "client"
let historyStatusFilter = "all";  // "all" | "1" | "2" | "3" | "4"

function shortAddr(addr) {
    if (!addr || addr === ethers.ZeroAddress) return "-";
    return `${addr.substring(0, 6)}...${addr.substring(addr.length - 4)}`;
}

export async function initServicesModule(arg1, arg2) {
    if (arg1 && arg1.contracts && arg1.contracts.CommunityCredit) {
        contract = arg1.contracts.CommunityCredit;
        userAccount = arg1.account;
    } else if (arg1 && arg2) {
        // Por si se le pasa provider y signer directamente
        const signer = arg2;
        userAccount = await signer.getAddress();
        contract = new ethers.Contract(ADDRESSES.CommunityCredit, ABI.CommunityCredit, signer);
    }

    if (!contract || !userAccount) {
        console.error("No se pudo inicializar el contrato CommunityCredit o la cuenta de usuario.");
        return;
    }

    setupHistoryFilterControls();
    // Cargar saldo del usuario
    await updateBalance();

    // Cargar listado de servicios publicados
    await loadServices();

    // Configurar formulario de publicación (si no se ha configurado antes)
    const form = document.getElementById("publish-service-form");
    if (form && !form.dataset.listenerAttached) {
        form.dataset.listenerAttached = "true";
        form.addEventListener("submit", handlePublishService);
    }
}

export async function refreshServicesCreditBalance() {
    await updateBalance();
}

function setupHistoryFilterControls() {
    const btnMine = document.getElementById("filter-my-services");
    const btnAll = document.getElementById("filter-all-services");
    const roleSelect = document.getElementById("filter-service-role");
    const statusSelect = document.getElementById("filter-service-status");

    if (btnMine && !btnMine.dataset.listenerAttached) {
        btnMine.dataset.listenerAttached = "true";
        btnMine.addEventListener("click", async () => {
            historyFilterMode = "mine";
            btnMine.classList.add("active");
            if (btnAll) btnAll.classList.remove("active");
            await loadServices();
        });
    }

    if (btnAll && !btnAll.dataset.listenerAttached) {
        btnAll.dataset.listenerAttached = "true";
        btnAll.addEventListener("click", async () => {
            historyFilterMode = "all";
            btnAll.classList.add("active");
            if (btnMine) btnMine.classList.remove("active");
            await loadServices();
        });
    }

    if (roleSelect && !roleSelect.dataset.listenerAttached) {
        roleSelect.dataset.listenerAttached = "true";
        roleSelect.addEventListener("change", async (e) => {
            historyRoleFilter = e.target.value;
            await loadServices();
        });
    }

    if (statusSelect && !statusSelect.dataset.listenerAttached) {
        statusSelect.dataset.listenerAttached = "true";
        statusSelect.addEventListener("change", async (e) => {
            historyStatusFilter = e.target.value;
            await loadServices();
        });
    }
}

async function updateBalance() {
    try {
        const balanceDiv = document.getElementById("ccredit-balance");
        if (!balanceDiv) return;

        const rawBalance = await contract.balanceOf(userAccount);
        const decimals = await contract.decimals();
        const formatted = ethers.formatUnits(rawBalance, decimals);
        
        // Redondeamos a 2 decimales
        const normalizedBalance = Number(formatted).toFixed(2);

        balanceDiv.innerText = `${normalizedBalance} CCREDIT`;
        renderSectionContractsFooter(document.getElementById("panel-services"), "services");
    } catch (err) {
        console.error("Error al obtener saldo de CCREDIT:", err);
    }
}

async function loadServices() {
    const container = document.getElementById("services-container");
    const escrowTableBody = document.getElementById("escrow-list-body");
    if (!container) return;

    container.innerHTML = "<p class='legend'>Cargando servicios del barrio...</p>";
    if (escrowTableBody) {
        escrowTableBody.innerHTML = "<tr><td colspan='7' style='text-align: center; color: #64748b;'>Cargando historial y custodias...</td></tr>";
    }

    try {
        const counter = await contract.serviceCounter();
        const total = Number(counter);
        const decimals = await contract.decimals();

        if (total === 0) {
            container.innerHTML = "<p class='legend'>No hay habilidades o servicios publicados todavía. ¡Sé el primero en publicar uno!</p>";
            if (escrowTableBody) {
                escrowTableBody.innerHTML = "<tr><td colspan='7' style='text-align: center; color: #64748b;'>No hay registros de servicios todavía.</td></tr>";
            }
            return;
        }

        container.innerHTML = "";
        let historyHtml = "";
        let historyRowsCount = 0;

        // 0: Available, 1: InProgress, 2: PendingClientConfirmation, 3: Completed, 4: Cancelled
        const statusNames = [
            "Disponible",
            "En Progreso (Custodia)",
            "Esperando Conf. Cliente",
            "Completado",
            "Cancelado"
        ];
        const statusColors = ["#19a974", "#d97706", "#7c3aed", "#2563eb", "#dc2626"];

        for (let i = 1; i <= total; i++) {
            const s = await contract.services(i);
            const id = Number(s.id);
            const provider = s.provider;
            const category = s.category;
            const description = s.description;
            const price = ethers.formatUnits(s.price, decimals);
            const status = Number(s.status);
            const client = s.client;

            const isMyService = provider.toLowerCase() === userAccount.toLowerCase();
            const isMyClientContract = client && client.toLowerCase() === userAccount.toLowerCase();

            // 1. Grilla de servicios disponibles / en curso
            if (status === 0 || status === 1 || status === 2) {
                const card = document.createElement("div");
                card.className = "metric";
                card.style.background = "#fff";
                card.style.display = "flex";
                card.style.flexDirection = "column";
                card.style.justifyContent = "space-between";

                let actionButtonHtml = "";
                if (status === 0) {
                    if (isMyService) {
                        actionButtonHtml = `
                            <div style="display: flex; gap: 0.5rem; align-items: center;">
                                <span style="font-size: 0.8rem; color: #64748b; font-weight: bold;">(Tu publicación)</span>
                                <button onclick="window.cancelServiceAction(${id})" style="background: #dc2626; padding: 0.3rem 0.5rem; font-size: 0.75rem;">Cancelar</button>
                            </div>
                        `;
                    } else {
                        actionButtonHtml = `<button onclick="window.hireServiceAction(${id})" style="padding: 0.4rem 0.6rem; font-size: 0.85rem;">Contratar (${price} CC)</button>`;
                    }
                } else if (status === 1) {
                    actionButtonHtml = `<span style="font-size: 0.8rem; color: #d97706; font-weight: bold;">En Custodia</span>`;
                } else if (status === 2) {
                    actionButtonHtml = `<span style="font-size: 0.8rem; color: #7c3aed; font-weight: bold;">Pendiente de Cliente</span>`;
                }

                card.innerHTML = `
                    <div>
                        <span class="eyebrow">${category}</span>
                        <h4 style="margin: 0.3rem 0; font-size: 1rem;">${description}</h4>
                        <p style="font-size: 0.85rem; color: #64748b; margin-bottom: 0.5rem;" title="${provider}">Proveedor: ${shortAddr(provider)}</p>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 0.5rem; border-top: 1px solid #e6edf5; padding-top: 0.5rem;">
                        <strong>${price} CCREDIT</strong>
                        ${actionButtonHtml}
                    </div>
                `;
                container.appendChild(card);
            }

            // 2. Historial y Custodias (filtrado por alcance, rol y estado)
            const isInvolved = isMyService || isMyClientContract;
            const matchesScopeFilter =
                historyFilterMode === "all"
                    ? status >= 1
                    : status >= 1 && isInvolved;

            const matchesRoleFilter =
                historyRoleFilter === "all" ||
                (historyRoleFilter === "provider" && isMyService) ||
                (historyRoleFilter === "client" && isMyClientContract);

            const matchesStatusFilter =
                historyStatusFilter === "all" || status === Number(historyStatusFilter);

            if (matchesScopeFilter && matchesRoleFilter && matchesStatusFilter) {
                historyRowsCount++;
                let actionHtml = `<span style="color: #64748b; font-size: 0.8rem;">-</span>`;

                if (status === 1) {
                    if (isMyService) {
                        actionHtml = `
                            <button onclick="window.providerCompleteServiceAction(${id})" style="background: #d97706; padding: 0.3rem 0.6rem; font-size: 0.8rem;">
                                Marcar Terminado
                            </button>`;
                    } else if (isMyClientContract) {
                        actionHtml = `
                            <button onclick="window.refundServiceAction(${id})" style="background: #dc2626; padding: 0.3rem 0.6rem; font-size: 0.8rem;">
                                Reembolsar
                            </button>`;
                    }
                } else if (status === 2) {
                    if (isMyClientContract) {
                        actionHtml = `
                            <div style="display: flex; gap: 0.35rem; flex-wrap: wrap;">
                                <button onclick="window.clientConfirmServiceAction(${id})" style="background: #19a974; padding: 0.3rem 0.6rem; font-size: 0.8rem;">
                                    Confirmar y Liberar
                                </button>
                                <button onclick="window.refundServiceAction(${id})" style="background: #dc2626; padding: 0.3rem 0.5rem; font-size: 0.75rem;">
                                    Reembolsar
                                </button>
                            </div>`;
                    } else if (isMyService) {
                        actionHtml = `<span style="color: #7c3aed; font-size: 0.8rem; font-weight: bold;">Esperando cliente...</span>`;
                    }
                } else if (status === 3) {
                    actionHtml = `<span style="color: #19a974; font-weight: bold;">Liberado ✓</span>`;
                } else if (status === 4) {
                    actionHtml = `<span style="color: #dc2626; font-size: 0.8rem;">Cancelado / Reembolsado</span>`;
                }

                historyHtml += `
                    <tr>
                        <td>#${id}</td>
                        <td>${category}: ${description}</td>
                        <td title="${provider}">${shortAddr(provider)}${isMyService ? " <strong>(Vos)</strong>" : ""}</td>
                        <td title="${client}">${shortAddr(client)}${isMyClientContract ? " <strong>(Vos)</strong>" : ""}</td>
                        <td>${price} CCREDIT</td>
                        <td><span style="color: ${statusColors[status]}; font-weight: bold;">${statusNames[status]}</span></td>
                        <td>${actionHtml}</td>
                    </tr>
                `;
            }
        }

        if (container.innerHTML === "") {
            container.innerHTML = "<p class='legend'>No hay servicios disponibles en este momento.</p>";
        }

        if (escrowTableBody) {
            let emptyMsg = "No tenés servicios contratados o en custodia actualmente.";
            if (historyStatusFilter !== "all" || historyRoleFilter !== "all") {
                emptyMsg = "No hay servicios que coincidan con los filtros seleccionados.";
            } else if (historyFilterMode === "all") {
                emptyMsg = "No hay servicios contratados o finalizados en el barrio todavía.";
            }

            escrowTableBody.innerHTML = historyRowsCount > 0
                ? historyHtml
                : `<tr><td colspan='7' style='text-align: center; color: #64748b;'>${emptyMsg}</td></tr>`;
        }
    } catch (err) {
        console.error("Error al cargar servicios:", err);
        container.innerHTML = "<p class='legend' style='color: red;'>Error al cargar el listado de servicios.</p>";
    }
}

async function handlePublishService(e) {
    e.preventDefault();
    const category = document.getElementById("service-category").value;
    const description = document.getElementById("service-description").value.trim();
    const priceInput = document.getElementById("service-price").value;

    if (!category || !description || !priceInput) return;

    const decimals = await contract.decimals();
    const price = ethers.parseUnits(priceInput, decimals);

    await executeTransaction({
        title: "Publicar servicio barrial",
        description: "Se registrará una nueva publicación de tu habilidad o servicio en el contrato CommunityCredit.",
        details: [
            { label: "Categoría", value: category },
            { label: "Descripción", value: description },
            { label: "Precio", value: `${priceInput} CCREDIT` }
        ],
        createTransaction: () => contract.publishService(category, description, price),
        onConfirmed: async () => {
            document.getElementById("publish-service-form").reset();
            await updateBalance();
            await loadServices();
        }
    });
}

// Funciones globales expuestas al objeto window para los botones dinámicos de la tabla y grilla
window.hireServiceAction = async function(serviceId) {
    const service = await contract.services(serviceId);
    const price = service.price;
    const decimals = await contract.decimals();
    const contractAddress = await contract.getAddress();
    const allowance = await contract.allowance(userAccount, contractAddress);

    if (allowance < price) {
        const approved = await executeTransaction({
            title: "Autorizar CCREDIT",
            description: "Debés autorizar al contrato CommunityCredit a mover el monto necesario para contratar el servicio.",
            details: [
                { label: "Servicio", value: `#${serviceId}` },
                { label: "Monto", value: `${ethers.formatUnits(price, decimals)} CCREDIT` }
            ],
            createTransaction: () => contract.approve(contractAddress, price)
        });
        if (!approved) return;
    }

    await executeTransaction({
        title: "Contratar servicio",
        description: "Se contratará el servicio y se bloquearán los CCREDIT en custodia hasta la doble confirmación.",
        details: [
            { label: "Servicio", value: `#${serviceId}` },
            { label: "Monto retenido", value: `${ethers.formatUnits(price, decimals)} CCREDIT` }
        ],
        createTransaction: () => contract.hireService(serviceId),
        onConfirmed: async () => {
            await updateBalance();
            await loadServices();
        }
    });
};

window.providerCompleteServiceAction = async function(serviceId) {
    await executeTransaction({
        title: "Marcar servicio como terminado (Proveedor)",
        description: "Informarás que terminaste el trabajo. Luego el cliente deberá confirmar para liberar los fondos.",
        details: [{ label: "Servicio", value: `#${serviceId}` }],
        createTransaction: () => contract.markServiceCompletedByProvider(serviceId),
        onConfirmed: async () => {
            await updateBalance();
            await loadServices();
        }
    });
};

window.clientConfirmServiceAction = async function(serviceId) {
    await executeTransaction({
        title: "Confirmar finalización y liberar fondos (Cliente)",
        description: "Confirmás que el servicio se completó y liberás los CCREDIT en custodia hacia el proveedor.",
        details: [{ label: "Servicio", value: `#${serviceId}` }],
        createTransaction: () => contract.confirmServiceCompletionByClient(serviceId),
        onConfirmed: async () => {
            await updateBalance();
            await loadServices();
        }
    });
};

window.refundServiceAction = async function(serviceId) {
    await executeTransaction({
        title: "Reembolsar servicio en custodia",
        description: "Se cancelará el servicio en curso y se devolverán los CCREDIT retenidos a tu wallet de cliente.",
        details: [{ label: "Servicio", value: `#${serviceId}` }],
        createTransaction: () => contract.refundServiceByClient(serviceId),
        onConfirmed: async () => {
            await updateBalance();
            await loadServices();
        }
    });
};

window.cancelServiceAction = async function(serviceId) {
    await executeTransaction({
        title: "Cancelar publicación",
        description: "Se cancelará la publicación de este servicio y dejará de aparecer entre las opciones disponibles.",
        details: [{ label: "Servicio", value: `#${serviceId}` }],
        createTransaction: () => contract.cancelService(serviceId),
        onConfirmed: async () => {
            await updateBalance();
            await loadServices();
        }
    });
};