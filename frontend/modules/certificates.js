import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { ABI } from "../contracts.js";
import { getAddressExplorerUrl } from "../contracts.js";
import { executeTransaction } from "../transactions.js";
import { renderSectionContractsFooter } from "./contractLinks.js";
import { initCreditsModule } from "./credits.js";
import { refreshServicesCreditBalance } from "./services.js";

const shortAddress = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;
const formatDate = (seconds) =>
    seconds > 0n ? new Date(Number(seconds) * 1000).toLocaleString() : "—";

/// Traduce una duración real (segundos on-chain) a las horas simuladas de la generación.
function formatDuration(seconds, secondsPerSimHour) {
    const real = Number(seconds);
    if (!real) return "—";
    const simHours = real / Number(secondsPerSimHour);
    return `${simHours.toFixed(1)} h simuladas (${real} s reales)`;
}

export async function initCertificatesModule(state) {
    const galleryContainer = document.getElementById("nft-gallery-container");
    const benefitsContainer = document.getElementById("active-benefits-container");
    if (!galleryContainer || !benefitsContainer) return;

    galleryContainer.innerHTML = "<p>Consultando tu generación, hitos y certificados...</p>";

    try {
        const { GreenCertificate, SolarGenerator, CommunityCredit } = state.contracts;
        const account = state.account;

        if (!GreenCertificate || !SolarGenerator || !CommunityCredit) {
            throw new Error("Contratos no inicializados en state.contracts");
        }

        const [
            summary,
            claimedCertificates,
            claimableCertificates,
            certificateBalance,
            kwhPerCertificate,
            secondsPerSimHour,
            ccreditPerCertificate,
            isCertifiedProducer,
            generatorAddress,
        ] = await Promise.all([
            // Todo el registro de dripping del productor en una sola llamada
            SolarGenerator.generationSummary(account),
            GreenCertificate.certificatesClaimed(account),
            GreenCertificate.claimableCertificates(account),
            GreenCertificate.balanceOf(account),
            GreenCertificate.KWH_PER_CERTIFICATE(),
            SolarGenerator.SECONDS_PER_SIM_HOUR(),
            CommunityCredit.CCREDIT_PER_CERTIFICATE(),
            SolarGenerator.isCertified(account),
            SolarGenerator.getAddress(),
        ]);

        const {
            clockStartedAt,
            generated: totalDripped,
            drips,
            lastDrip,
            milestones,
            pending: pendingEnergy,
            kwhToNext,
        } = summary;

        const certificateCount = Number(certificateBalance);
        const milestoneStep = Number(kwhPerCertificate);
        const progressPercent = kwhToNext === 0n
            ? 100
            : Math.min(100, Math.round(((milestoneStep - Number(kwhToNext)) / milestoneStep) * 100));
        const ccreditPerCertificateFormatted = ethers.formatUnits(ccreditPerCertificate, 18);
        const generatorLink = getAddressExplorerUrl(generatorAddress);

        let html = `
            <div style="margin-bottom: 16px; padding: 12px; background: #fff; border-radius: 6px; border: 1px solid #c8e6c9;">
                <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                    <strong>Progreso hacia el próximo hito de generación:</strong>
                    <span>${kwhToNext === 0n ? "Hito alcanzado" : `Faltan ${kwhToNext} kWh`} (${progressPercent}%)</span>
                </div>
                <div style="width: 100%; background: #e0e0e0; height: 10px; border-radius: 5px; overflow: hidden;">
                    <div style="width: ${progressPercent}%; background: #2e7d32; height: 100%;"></div>
                </div>
                <p style="margin: 8px 0 0 0; font-size: 0.9em; color: #555;">
                    ☀️ Generación acumulada (dripping): <strong>${totalDripped} kWh</strong> en
                    <strong>${drips}</strong> reclamos |
                    Hitos alcanzados: <strong>${milestones}</strong> |
                    🏆 Certificados reclamados: <strong>${claimedCertificates}</strong> |
                    Pendientes: <strong>${claimableCertificates}</strong>
                </p>
                <p style="margin: 4px 0 0 0; font-size: 0.85em; color: #777;">
                    Reloj iniciado: ${formatDate(clockStartedAt)} ·
                    Último tramo generado: ${formatDate(lastDrip)} ·
                    Generador: ${generatorLink
                        ? `<a href="${generatorLink}" target="_blank" rel="noopener">${shortAddress(generatorAddress)}</a>`
                        : shortAddress(generatorAddress)}
                </p>
                ${pendingEnergy > 0n && isCertifiedProducer
                    ? `<p style="margin: 8px 0 0 0; font-size: 0.9em; color: #8a4b08;">
                            Tenés <strong>${pendingEnergy} kWh</strong> generados sin reclamar. Hasta que los reclames no
                            cuentan para el hito: el certificado acredita energía ya liquidada on-chain.
                       </p>
                       <button id="claim-pending-energy" type="button" style="margin-top: 8px;">Reclamar energía generada</button>`
                    : ""}
                ${claimableCertificates > 0n && isCertifiedProducer
                    ? `<button id="claim-green-certificate" type="button" style="margin-top: 10px;">Reclamar GreenCertificate</button>`
                    : ""}
                ${claimableCertificates > 0n && !isCertifiedProducer
                    ? `<p style="margin-bottom: 0; color: #8a4b08;">Tu wallet ya no está certificada como productora y no puede reclamar nuevos certificados.</p>`
                    : ""}
            </div>
        `;

        if (certificateCount > 0) {
            html += `<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; margin-top: 15px;">`;
            const benefits = [];

            for (let i = 0; i < certificateCount; i++) {
                const tokenId = await GreenCertificate.tokenOfOwnerByIndex(account, i);
                const [certData, isRedeemed] = await Promise.all([
                    GreenCertificate.certificates(tokenId),
                    CommunityCredit.certificateRedeemed(tokenId),
                ]);
                const duration = certData.periodEnd > certData.periodStart
                    ? certData.periodEnd - certData.periodStart
                    : 0n;
                const certGeneratorLink = getAddressExplorerUrl(certData.generator);

                html += `
                    <div style="border: 2px solid #2e7d32; background: #ffffff; padding: 15px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.05);">
                        <div style="font-size: 1.1em; font-weight: bold; color: #1b5e20; margin-bottom: 6px;">
                            🌿 GreenCertificate #${tokenId}
                        </div>
                        <p style="margin: 4px 0; font-size: 0.95em;"><strong>${certData.kwhMilestone} kWh</strong> generados acumulados</p>
                        <div style="margin: 8px 0; padding: 8px; background: #f4faf4; border-radius: 4px; font-size: 0.85em; color: #444;">
                            <div style="font-weight: bold; color: #1b5e20; margin-bottom: 4px;">Traza de generación</div>
                            <div>Tramo acreditado: <strong>${certData.kwhInPeriod} kWh</strong></div>
                            <div>Desde: ${formatDate(certData.periodStart)}</div>
                            <div>Hasta: ${formatDate(certData.periodEnd)}</div>
                            <div>Duración: ${formatDuration(duration, secondsPerSimHour)}</div>
                            <div>Acumulado al emitir: ${certData.totalGeneratedAtMint} kWh</div>
                            <div>Generador: ${certGeneratorLink
                                ? `<a href="${certGeneratorLink}" target="_blank" rel="noopener">${shortAddress(certData.generator)}</a>`
                                : shortAddress(certData.generator)}</div>
                        </div>
                        <small style="color: #666;">Reclamado: ${formatDate(certData.mintedAt)}</small>
                        <p style="margin: 10px 0 0; font-size: 0.9em;">
                            ${isRedeemed
                                ? "Bono de CCREDIT ya reclamado."
                                : `Este certificado habilita un bono de ${ccreditPerCertificateFormatted} CCREDIT.`}
                        </p>
                        ${isRedeemed
                            ? ""
                            : `<button type="button" class="redeem-green-certificate" data-token-id="${tokenId}" style="margin-top: 8px;">Reclamar bono</button>`}
                    </div>
                `;

                benefits.push(isRedeemed
                    ? `Certificado #${tokenId} (${certData.kwhMilestone} kWh): bono ya reclamado.`
                    : `Certificado #${tokenId} (${certData.kwhMilestone} kWh): ${ccreditPerCertificateFormatted} CCREDIT disponibles para reclamar.`);
            }

            html += `</div>`;
            galleryContainer.innerHTML = html;
            benefitsContainer.innerHTML = `<ul style="list-style: none; padding: 0; margin: 0;">${
                benefits.map((benefit) => `<li style="padding: 8px; background: #fff; border-left: 4px solid #2e7d32; margin-bottom: 6px; border-radius: 4px;">${benefit}</li>`).join("")
            }</ul>`;
        } else {
            galleryContainer.innerHTML = html;
            benefitsContainer.innerHTML = `<p style="color: #777;">Todavía no tienes GreenCertificates para canjear por CCREDIT.</p>`;
        }

        const claimEnergyButton = document.getElementById("claim-pending-energy");
        if (claimEnergyButton) {
            claimEnergyButton.addEventListener("click", async () => {
                claimEnergyButton.disabled = true;
                await executeTransaction({
                    title: "Reclamar energía generada",
                    description: "Se liquidará el tramo generado desde el último reclamo. El generador registra la ventana (desde / hasta) y, si se completa un hito, habilita un GreenCertificate.",
                    details: [
                        { label: "Pendiente", value: `${pendingEnergy} kWh` },
                        { label: "Contrato", value: "SolarGenerator.claimEnergy()" },
                    ],
                    createTransaction: () => SolarGenerator.claimEnergy(),
                    onConfirmed: () => initCertificatesModule(state),
                });
                claimEnergyButton.disabled = false;
            });
        }

        const claimButton = document.getElementById("claim-green-certificate");
        if (claimButton) {
            claimButton.addEventListener("click", async () => {
                claimButton.disabled = true;
                await executeTransaction({
                    title: "Reclamar GreenCertificate",
                    description: "Se acuñará el certificado del próximo hito completado, con la ventana de generación que lo respalda. Cada envío reclama un certificado.",
                    details: [
                        { label: "Certificados pendientes", value: claimableCertificates.toString() },
                        { label: "Hito", value: `${(Number(claimedCertificates) + 1) * milestoneStep} kWh generados` },
                        { label: "Contrato", value: "GreenCertificate.claimGreenCertificate()" },
                    ],
                    createTransaction: () => GreenCertificate.claimGreenCertificate(),
                    onConfirmed: () => initCertificatesModule(state),
                });
                claimButton.disabled = false;
            });
        }

        galleryContainer.querySelectorAll(".redeem-green-certificate").forEach((button) => {
            button.addEventListener("click", async () => {
                button.disabled = true;
                const tokenId = BigInt(button.dataset.tokenId);
                await executeTransaction({
                    title: `Reclamar bono del certificado #${tokenId}`,
                    description: `El contrato verificará que eres dueño de este certificado y acuñará ${ccreditPerCertificateFormatted} CCREDIT una sola vez.`,
                    details: [
                        { label: "Certificado", value: tokenId.toString() },
                        { label: "Bono", value: `${ccreditPerCertificateFormatted} CCREDIT` },
                        { label: "Contrato", value: "CommunityCredit.redeemGreenCertificate()" },
                    ],
                    createTransaction: () => CommunityCredit.redeemGreenCertificate(tokenId),
                    onConfirmed: async () => {
                        await Promise.all([
                            initCertificatesModule(state),
                            initCreditsModule(state),
                            refreshServicesCreditBalance(),
                        ]);
                    },
                });
                button.disabled = false;
            });
        });

        renderSectionContractsFooter(document.getElementById("panel-certificates"), "certificates");
    } catch (error) {
        console.error("Error al sincronizar certificados:", error);
        const message = error?.shortMessage || error?.message || "Error desconocido";
        galleryContainer.replaceChildren();
        const errorMessage = document.createElement("p");
        errorMessage.style.color = "red";
        errorMessage.textContent = `No se pudo cargar el panel de certificados: ${message}`;
        galleryContainer.appendChild(errorMessage);
        benefitsContainer.innerHTML = "";
    }
}

export async function loadGreenCertificates(provider, account) {
    if (window.state) {
        return initCertificatesModule(window.state);
    }
}