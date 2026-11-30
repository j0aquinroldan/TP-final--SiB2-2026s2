import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { ABI } from "../contracts.js";
import { executeTransaction } from "../transactions.js";
import { renderSectionContractsFooter } from "./contractLinks.js";
import { initCreditsModule } from "./credits.js";
import { refreshServicesCreditBalance } from "./services.js";

export async function initCertificatesModule(state) {
    const galleryContainer = document.getElementById("nft-gallery-container");
    const benefitsContainer = document.getElementById("active-benefits-container");
    if (!galleryContainer || !benefitsContainer) return;

    galleryContainer.innerHTML = "<p>Consultando tus hitos y certificados...</p>";

    try {
        const { GreenCertificate, EnergyToken, CommunityCredit } = state.contracts;
        const account = state.account;

        if (!GreenCertificate || !EnergyToken || !CommunityCredit) {
            throw new Error("Contratos no inicializados en state.contracts");
        }

        const [
            totalGenerated,
            claimedCertificates,
            claimableCertificates,
            kwhToNextCertificate,
            certificateBalance,
            kwhPerCertificate,
            ccreditPerCertificate,
            verifierAddress,
        ] = await Promise.all([
            EnergyToken.totalGenerated(account),
            GreenCertificate.certificatesClaimed(account),
            GreenCertificate.claimableCertificates(account),
            GreenCertificate.kwhToNextCertificate(account),
            GreenCertificate.balanceOf(account),
            GreenCertificate.KWH_PER_CERTIFICATE(),
            CommunityCredit.CCREDIT_PER_CERTIFICATE(),
            EnergyToken.verifier(),
        ]);
        const verifier = new ethers.Contract(verifierAddress, ABI.Verifier, state.provider);
        const isCertifiedProducer = await verifier.isCertified(account);
        const certificateCount = Number(certificateBalance);
        const milestoneStep = Number(kwhPerCertificate);
        const progressPercent = kwhToNextCertificate === 0n
            ? 100
            : Math.min(100, Math.round(
                (Number(kwhPerCertificate - kwhToNextCertificate) / milestoneStep) * 100
            ));
        const ccreditPerCertificateFormatted = ethers.formatUnits(ccreditPerCertificate, 18);

        let html = `
            <div style="margin-bottom: 16px; padding: 12px; background: #fff; border-radius: 6px; border: 1px solid #c8e6c9;">
                <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                    <strong>Progreso hacia el próximo certificado:</strong>
                    <span>${kwhToNextCertificate === 0n ? "Hito alcanzado" : `Faltan ${kwhToNextCertificate} kWh`} (${progressPercent}%)</span>
                </div>
                <div style="width: 100%; background: #e0e0e0; height: 10px; border-radius: 5px; overflow: hidden;">
                    <div style="width: ${progressPercent}%; background: #2e7d32; height: 100%;"></div>
                </div>
                <p style="margin: 8px 0 0 0; font-size: 0.9em; color: #555;">
                    🏆 Certificados reclamados: <strong>${claimedCertificates}</strong> |
                    Pendientes: <strong>${claimableCertificates}</strong> |
                    Generación histórica: <strong>${totalGenerated} kWh</strong>
                </p>
                ${claimableCertificates > 0n && isCertifiedProducer
                    ? `<button id="claim-green-certificate" type="button" style="margin-top: 10px;">Reclamar GreenCertificate</button>`
                    : ""}
                ${claimableCertificates > 0n && !isCertifiedProducer
                    ? `<p style="margin-bottom: 0; color: #8a4b08;">Tu wallet ya no está certificada como productora y no puede reclamar nuevos certificados.</p>`
                    : ""}
            </div>
        `;

        if (certificateCount > 0) {
            html += `<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; margin-top: 15px;">`;
            const benefits = [];

            for (let i = 0; i < certificateCount; i++) {
                const tokenId = await GreenCertificate.tokenOfOwnerByIndex(account, i);
                const certData = await GreenCertificate.certificates(tokenId);
                const isRedeemed = await CommunityCredit.certificateRedeemed(tokenId);
                const dateStr = new Date(Number(certData.timestamp) * 1000).toLocaleDateString();

                html += `
                    <div style="border: 2px solid #2e7d32; background: #ffffff; padding: 15px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.05);">
                        <div style="font-size: 1.1em; font-weight: bold; color: #1b5e20; margin-bottom: 6px;">
                            🌿 GreenCertificate #${tokenId}
                        </div>
                        <p style="margin: 4px 0; font-size: 0.95em;">${certData.milestone}</p>
                        <small style="color: #666;">Emitido: ${dateStr}</small>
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
                    ? `Certificado #${tokenId}: bono ya reclamado.`
                    : `Certificado #${tokenId}: ${ccreditPerCertificateFormatted} CCREDIT disponibles para reclamar.`);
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

        const claimButton = document.getElementById("claim-green-certificate");
        if (claimButton) {
            claimButton.addEventListener("click", async () => {
                claimButton.disabled = true;
                await executeTransaction({
                    title: "Reclamar GreenCertificate",
                    description: "Se acuñará un certificado por cada hito de generación disponible. Cada envío reclama un certificado.",
                    details: [
                        { label: "Certificados pendientes", value: claimableCertificates.toString() },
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