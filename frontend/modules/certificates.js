import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { executeTransaction } from "../transactions.js";
import { renderSectionContractsFooter } from "./contractLinks.js";

export async function initCertificatesModule(state) {
    const galleryContainer = document.getElementById("nft-gallery-container");
    const benefitsContainer = document.getElementById("active-benefits-container");
    if (!galleryContainer || !benefitsContainer) return;

    galleryContainer.innerHTML = "<p>Verificando estado de energía y sincronizando tus hitos de GreenCertificates...</p>";

    try {
        const { GreenCertificate, EnergyToken } = state.contracts;
        const account = state.account;

        if (!GreenCertificate || !EnergyToken) {
            throw new Error("Contratos no inicializados en state.contracts");
        }

        // 1. Verificamos el balance total de kWh del usuario
        const balanceBig = await EnergyToken.balanceOf(account);
        const totalKwh = Number(balanceBig);
        
        const MILESTONE_STEP = 100; // Cada cuántos kWh se gana un NFT
        
        // Calcular cuántos hitos completos ha alcanzado (ej: 206 kWh = 2 hitos)
        const targetMilestonesCount = Math.floor(totalKwh / MILESTONE_STEP);

        // Progreso hacia el *siguiente* hito actual
        const currentMilestoneKwh = totalKwh % MILESTONE_STEP;
        const progressPercent = Math.min(100, Math.round((currentMilestoneKwh / MILESTONE_STEP) * 100));

        // 2. Verificamos cuántos NFTs ya tiene acuñados en su wallet
        const nftBalanceBig = await GreenCertificate.balanceOf(account);
        let nftBalance = Number(nftBalanceBig);

        // 3. AUTOMATIZACIÓN MULTI-HITO (El Guardián Off-Chain):
        // Si el usuario ha ganado más hitos de los NFTs que posee, los minteamos automáticamente uno por uno
        if (targetMilestonesCount > nftBalance) {
            const missingCertificates = targetMilestonesCount - nftBalance;
            
            for (let i = 0; i < missingCertificates; i++) {
                const milestoneIndex = nftBalance + i + 1;
                galleryContainer.innerHTML = `<p style="color: #2e7d32; font-weight: bold;">🎉 ¡Hito #${milestoneIndex} alcanzado! Emitiendo GreenCertificate automáticamente (${milestoneIndex * MILESTONE_STEP} kWh acumulados)...</p>`;
                
                const milestone = `Pionero Solar: Meta de ${milestoneIndex * MILESTONE_STEP} kWh limpios alcanzada`;
                const minted = await executeTransaction({
                    title: `Emitir GreenCertificate #${milestoneIndex}`,
                    description: "Alcanzaste un hito energético y se emitirá tu certificado ecológico como NFT.",
                    details: [
                        { label: "Hito", value: `${milestoneIndex * MILESTONE_STEP} kWh acumulados` },
                        { label: "Contrato", value: "GreenCertificate.claimGreenCertificate()" },
                    ],
                    createTransaction: () => GreenCertificate.claimGreenCertificate(milestone),
                });
                if (!minted) break;
            }
            
            // Actualizamos el balance final de NFTs tras el proceso
            const newBalanceBig = await GreenCertificate.balanceOf(account);
            nftBalance = Number(newBalanceBig);
        }

        // 4. Renderizar barra de progreso hacia el siguiente hito
        let html = `
            <div style="margin-bottom: 16px; padding: 12px; background: #fff; border-radius: 6px; border: 1px solid #c8e6c9;">
                <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                    <strong>Progreso hacia el Siguiente Hito (${(targetMilestonesCount + 1) * MILESTONE_STEP} kWh):</strong>
                    <span>${currentMilestoneKwh} / ${MILESTONE_STEP} kWh (${progressPercent}%)</span>
                </div>
                <div style="width: 100%; background: #e0e0e0; height: 10px; border-radius: 5px; overflow: hidden;">
                    <div style="width: ${progressPercent}%; background: #2e7d32; height: 100%;"></div>
                </div>
                <p style="margin: 8px 0 0 0; font-size: 0.9em; color: #555;">
                    🏆 Hitos totales completados: <strong>${targetMilestonesCount}</strong> | Energía total generada: <strong>${totalKwh} kWh</strong>
                </p>
            </div>
        `;

        // 5. Renderizar galería con todos los NFTs acumulados
        if (nftBalance > 0) {
            html += `<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; margin-top: 15px;">`;
            let benefitsHtml = `<ul style="list-style: none; padding: 0; margin: 0;">`;

            for (let i = 0; i < nftBalance; i++) {
                const tokenId = await GreenCertificate.tokenOfOwnerByIndex(account, i);
                const certData = await GreenCertificate.certificates(tokenId);
                const dateStr = new Date(Number(certData.timestamp) * 1000).toLocaleDateString();

                html += `
                    <div style="border: 2px solid #2e7d32; background: #ffffff; padding: 15px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.05);">
                        <div style="font-size: 1.1em; font-weight: bold; color: #1b5e20; margin-bottom: 6px;">
                            🌿 GreenCertificate #${tokenId}
                        </div>
                        <p style="margin: 4px 0; font-size: 0.95em;">${certData.milestone}</p>
                        <small style="color: #666;">Emitido: ${dateStr}</small>
                    </div>
                `;

                benefitsHtml += `
                    <li style="padding: 8px; background: #fff; border-left: 4px solid #2e7d32; margin-bottom: 6px; border-radius: 4px;">
                        ✅ <strong>Certificado #${tokenId} Activo:</strong> Multiplicador de beneficios barriales (Nivel ${i + 1}) activo.
                    </li>
                `;
            }

            html += `</div>`;
            benefitsHtml += `</ul>`;
            galleryContainer.innerHTML = html;
            benefitsContainer.innerHTML = benefitsHtml;
        } else {
            galleryContainer.innerHTML = html;
            benefitsContainer.innerHTML = `<p style="color: #777;">🔒 Acumula tus primeros 100 kWh para desbloquear tu primer GreenCertificate.</p>`;
        }

    } catch (error) {
        console.error("Error al sincronizar certificados múltiples:", error);
        galleryContainer.innerHTML = `<p style='color: red;'>Error al validar el estado de los certificados múltiples.</p>`;
    }
}

export async function loadGreenCertificates(provider, account) {
    if (window.state) {
        return initCertificatesModule(window.state);
    }
}