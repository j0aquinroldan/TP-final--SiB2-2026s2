import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { ADDRESSES, ABI } from "../contracts.js"; // Importamos por si acaso se necesita instanciar de forma independiente

let contract = null;
let userAccount = null;

export async function initServicesModule(arg1, arg2) {
    console.log("Inicializando módulo de Servicios Barriales y Banco de Tiempo...");
    
    // Compatibilidad flexible: si arg1 es el objeto state o si son (provider, signer)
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

    // 1. Cargar saldo del usuario
    await updateBalance();

    // 2. Cargar listado de servicios publicados
    await loadServices();

    // 3. Configurar formulario de publicación (si no se ha configurado antes)
    const form = document.getElementById("publish-service-form");
    if (form && !form.dataset.listenerAttached) {
        form.dataset.listenerAttached = "true";
        form.addEventListener("submit", handlePublishService);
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
        escrowTableBody.innerHTML = "<tr><td colspan='6' style='text-align: center; color: #64748b;'>Cargando custodias...</td></tr>";
    }

    try {
        const counter = await contract.serviceCounter();
        const total = Number(counter);

        if (total === 0) {
            container.innerHTML = "<p class='legend'>No hay habilidades o servicios publicados todavía. ¡Sé el primero en publicar uno!</p>";
            if (escrowTableBody) {
                escrowTableBody.innerHTML = "<tr><td colspan='6' style='text-align: center; color: #64748b;'>No hay contrataciones activas.</td></tr>";
            }
            return;
        }

        container.innerHTML = "";
        let escrowHtml = "";
        let activeEscrowsFound = false;

        // Estados del enum ServiceStatus: 0 = Available, 1 = InProgress, 2 = Completed, 3 = Cancelled
        const statusNames = ["Disponible", "En Progreso (Custodia)", "Completado", "Cancelado"];
        const statusColors = ["#19a974", "#d97706", "#2563eb", "#dc2626"];

        for (let i = 1; i <= total; i++) {
            const s = await contract.services(i);
            const id = Number(s.id);
            const provider = s.provider;
            const category = s.category;
            const description = s.description;
            const price = ethers.formatUnits(s.price, 18); // Asumiendo 18 decimales estándar
            const status = Number(s.status);
            const client = s.client;

            const isMyService = provider.toLowerCase() === userAccount.toLowerCase();
            const isMyClientContract = client.toLowerCase() === userAccount.toLowerCase();

            // 1. Renderizar tarjeta en la grilla si está disponible o en curso
            if (status === 0 || status === 1) {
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
                }

                card.innerHTML = `
                    <div>
                        <span class="eyebrow">${category}</span>
                        <h4 style="margin: 0.3rem 0; font-size: 1rem;">${description}</h4>
                        <p style="font-size: 0.85rem; color: #64748b; margin-bottom: 0.5rem;">Proveedor: ${provider.substring(0, 6)}...${provider.substring(38)}</p>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 0.5rem; border-top: 1px solid #eedf4; padding-top: 0.5rem;">
                        <strong>${price} CCREDIT</strong>
                        ${actionButtonHtml}
                    </div>
                `;
                container.appendChild(card);
            }

            // 2. Filtrar para el panel de Custodias (Escrow) si el usuario es cliente o proveedor involucrado
            if (status === 1 || status === 2) {
                if (isMyService || isMyClientContract) {
                    activeEscrowsFound = true;
                    const roleText = isMyClientContract ? "Cliente" : "Proveedor";
                    
                    let escrowAction = "";
                    if (status === 1) {
                        escrowAction = `<button onclick="window.completeServiceAction(${id})" style="background: #19a974; padding: 0.3rem 0.6rem; font-size: 0.8rem;">Confirmar Fin</button>`;
                    } else {
                        escrowAction = `<span style="color: #19a974; font-weight: bold;">Liberado ✓</span>`;
                    }

                    escrowHtml += `
                        <tr>
                            <td>#${id}</td>
                            <td>${category}: ${description}</td>
                            <td><span style="background: #e8f1f8; color: #1769aa; padding: 2px 6px; border-radius: 4px; font-size: 0.8rem;">${roleText}</span></td>
                            <td>${price} CCREDIT</td>
                            <td><span style="color: ${statusColors[status]}; font-weight: bold;">${statusNames[status]}</span></td>
                            <td>${escrowAction}</td>
                        </tr>
                    `;
                }
            }
        }

        if (container.innerHTML === "") {
            container.innerHTML = "<p class='legend'>No hay servicios disponibles en este momento.</p>";
        }

        if (escrowTableBody) {
            escrowTableBody.innerHTML = activeEscrowsFound ? escrowHtml : "<tr><td colspan='6' style='text-align: center; color: #64748b;'>No tienes contrataciones en custodia actualmente.</td></tr>";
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

    try {
        const price = ethers.parseUnits(priceInput, 18);
        console.log("Publicando servicio...", { category, description, priceInput });

        const tx = await contract.publishService(category, description, price);
        alert("Transacción enviada. Esperando confirmación...");
        await tx.wait();

        alert("¡Servicio publicado con éxito!");
        document.getElementById("publish-service-form").reset();
        
        await updateBalance(); // Actualiza tu saldo (por si descuenta algo o para refrescar)
        await loadServices();  // Recarga la grilla y la tabla de custodias
        
    } catch (err) {
        console.error("Error al publicar servicio:", err);
        alert("Error al publicar el servicio: " + (err.reason || err.message));
    }
}

// Funciones globales expuestas al objeto window para los botones dinámicos de la tabla y grilla
window.hireServiceAction = async function(serviceId) {
    try {
        // 1. Obtener precio del servicio
        const service = await contract.services(serviceId);
        const price = service.price;

        console.log(`Aprobando y contratando servicio #${serviceId} por ${price.toString()} wei...`);

        const contractAddress = await contract.getAddress();
        const allowance = await contract.allowance(userAccount, contractAddress);

        if (allowance < price) {
            alert("Se requiere aprobar los tokens CCREDIT para la custodia temporal. Se abrirá MetaMask para firmar la aprobación.");
            const approveTx = await contract.approve(contractAddress, price);
            await approveTx.wait();
        }

        const tx = await contract.hireService(serviceId);
        alert("Contratación en proceso de custodia. Esperando confirmación...");
        await tx.wait();

        alert("¡Servicio contratado con éxito! Fondos retenidos en custodia temporal.");
        await updateBalance();
        await loadServices();
    } catch (err) {
        console.error("Error al contratar servicio:", err);
        alert("Error al contratar: " + (err.reason || err.message));
    }
};

window.completeServiceAction = async function(serviceId) {
    try {
        console.log(`Confirmando finalización del servicio #${serviceId}...`);
        const tx = await contract.completeService(serviceId);
        alert("Transacción enviada. Liberando fondos al proveedor...");
        await tx.wait();

        alert("¡Servicio finalizado y fondos liberados automáticamente al proveedor!");
        await updateBalance();
        await loadServices();
    } catch (err) {
        console.error("Error al completar servicio:", err);
        alert("Error al completar servicio: " + (err.reason || err.message));
    }
};

window.cancelServiceAction = async function(serviceId) {
    try {
        console.log(`Cancelando el servicio #${serviceId}...`);
        const tx = await contract.cancelService(serviceId);
        alert("Transacción enviada. Esperando confirmación de cancelación...");
        await tx.wait();

        alert("¡Servicio cancelado con éxito!");
        
        await updateBalance();
        await loadServices();  // Hace que el servicio cancelado desaparezca de la grilla de activos
        
    } catch (err) {
        console.error("Error al cancelar servicio:", err);
        alert("Error al cancelar: " + (err.reason || err.message));
    }
};