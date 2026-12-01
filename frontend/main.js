import {
    connectWallet,
    disconnectWallet,
    getUserAddress,
    restoreWalletSession
} from "./wallet.js";
import { getCurrentUserRole, registerAsConsumer, certifyProducer } from "./modules/roles.js";
import { render as renderEnergyModule } from "./modules/energy.js";
import { initDAOModule } from "./modules/dao.js";
import { initCertificatesModule } from "./modules/certificates.js";
import { initCreditsModule } from "./modules/credits.js";
import { initServicesModule } from "./modules/services.js";
import { initReservationsModule } from "./modules/reservations.js";
import { ADDRESSES, ABI, SOLAR_GENERATOR_ABI } from "./contracts.js";
import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { renderAllSectionFooters } from "./modules/contractLinks.js";

document.addEventListener("DOMContentLoaded", async () => {
    const btnConnect = document.getElementById("btn-connect");
    const btnDisconnect = document.getElementById("btn-disconnect");
    const onboardingSection = document.getElementById("onboarding-section");
    const btnRegisterConsumer = document.getElementById("btn-register-consumer");

    const mainTabs = document.getElementById("main-tabs");
    const mainPanels = document.getElementById("main-panels");
    const inspectorTab = document.getElementById("inspector-tab");
    const energyIndicator = document.getElementById("energy-indicator");

    const viewContainer = document.getElementById("view");
    const qrReader = document.getElementById("qr-reader");
    const startQrScanner = document.getElementById("start-qr-scanner");
    const stopQrScanner = document.getElementById("stop-qr-scanner");
    const qrScannerStatus = document.getElementById("qr-scanner-status");
    let qrScanner = null;
    let qrScanHandled = false;

    await restoreWalletSession();
    await refreshUserInterface();
    renderAllSectionFooters();
    document.querySelectorAll("[data-tab]").forEach((button) => {
        button.addEventListener("click", async () => activateTab(button.dataset.tab));
    });

    if (btnConnect) {
        btnConnect.addEventListener("click", async () => {
            const wallet = await connectWallet();
            if (wallet) await refreshUserInterface();
        });
    }

    if (btnDisconnect) {
        btnDisconnect.addEventListener("click", () => disconnectWallet());
    }

    if (btnRegisterConsumer) {
        btnRegisterConsumer.addEventListener("click", async () => {
            await registerAsConsumer();
            await refreshUserInterface(); // Refresca la UI al registrarse exitosamente
        });
    }

    // Formulario del inspector: sin preventDefault el submit recarga la página
    const formCertify = document.getElementById("form-certify-producer");
    if (formCertify) {
        formCertify.addEventListener("submit", async (event) => {
            event.preventDefault();
            const qrInput = document.getElementById("device-qr-input");
            const ok = await certifyProducer(qrInput.value.trim());
            if (ok) {
                qrInput.value = "";
            }
        });
    }

    if (startQrScanner) {
        startQrScanner.addEventListener("click", startDeviceQrScanner);
    }

    if (stopQrScanner) {
        stopQrScanner.addEventListener("click", () => stopDeviceQrScanner("Cámara cerrada."));
    }

    async function startDeviceQrScanner() {
        if (!window.isSecureContext) {
            setQrScannerStatus("El escaneo requiere abrir la DApp mediante HTTPS.");
            return;
        }
        if (!window.Html5Qrcode) {
            setQrScannerStatus("No se pudo cargar el lector QR. Revisá la conexión.");
            return;
        }
        if (qrScanner) return;

        qrScanHandled = false;
        qrReader.hidden = false;
        startQrScanner.style.display = "none";
        stopQrScanner.style.display = "inline-block";
        setQrScannerStatus("Solicitando acceso a la cámara...");

        qrScanner = new window.Html5Qrcode("qr-reader");
        try {
            await qrScanner.start(
                { facingMode: "environment" },
                { fps: 10, qrbox: { width: 250, height: 250 } },
                handleDeviceQr,
                () => {}
            );
            setQrScannerStatus("Apuntá la cámara al QR del dispositivo.");
        } catch (error) {
            console.error("No se pudo iniciar el lector QR:", error);
            await stopDeviceQrScanner("No se pudo acceder a la cámara.");
        }
    }

    async function handleDeviceQr(decodedText) {
        if (qrScanHandled) return;
        qrScanHandled = true;
        const qrInput = document.getElementById("device-qr-input");
        qrInput.value = decodedText.trim();
        await stopDeviceQrScanner("QR leído. Verificá la wallet y confirmá la certificación.");
    }

    async function stopDeviceQrScanner(statusMessage) {
        if (qrScanner) {
            try {
                await qrScanner.stop();
            } catch (error) {
                console.error("No se pudo detener el lector QR:", error);
            }
            try {
                qrScanner.clear();
            } catch (error) {
                console.error("No se pudo limpiar el lector QR:", error);
            }
            qrScanner = null;
        }
        if (qrReader) qrReader.hidden = true;
        if (startQrScanner) startQrScanner.style.display = "inline-block";
        if (stopQrScanner) stopQrScanner.style.display = "none";
        setQrScannerStatus(statusMessage);
    }

    function setQrScannerStatus(message) {
        if (qrScannerStatus) qrScannerStatus.textContent = message;
    }

    async function activateTab(tabName) {
        document.querySelectorAll("[data-tab]").forEach((button) => {
            button.classList.toggle("active", button.dataset.tab === tabName);
        });
        document.querySelectorAll(".tab-panel").forEach((panel) => {
            panel.classList.toggle("active", panel.id === `panel-${tabName}`);
        });
        if (tabName === "reservations" && window.state) {
            await initReservationsModule(window.state);
        }
        if (tabName === "governance" && window.state) {
            await initDAOModule(window.state);
        }
        if (tabName === "certificates" && window.state) {
            await initCertificatesModule(window.state);
        }
        // El historial del mercado tiene que reflejar las compras de terceros: sin esto, la
        // pestaña solo se refrescaba después de una transacción propia.
        if (tabName === "energy" && window.state) {
            const view = document.getElementById("view");
            if (view) await renderEnergyModule(view);
        }
    }

    async function refreshUserInterface() {
        const address = getUserAddress();

        if (!address) {
            if (btnConnect) {
                btnConnect.innerText = "Conectar MetaMask";
                btnConnect.style.display = "inline-block";
            }
            if (btnDisconnect) btnDisconnect.style.display = "none";
            if (onboardingSection) onboardingSection.style.display = "none";

            if (mainTabs) mainTabs.style.display = "none";
            if (mainPanels) mainPanels.style.display = "none";
            if (energyIndicator) energyIndicator.style.display = "none";

            if (viewContainer) viewContainer.innerHTML = "";
            return;
        }

        if (btnConnect) btnConnect.innerText = `Conectado: ${address}`;
        if (btnDisconnect) btnDisconnect.style.display = "inline-block";

        const roles = await getCurrentUserRole();
        console.log("Roles del usuario:", roles);

        if (!roles.isConsumer) {
            // No es consumidor -> Muestra Onboarding SSI
            if (onboardingSection) onboardingSection.style.display = "block";
            if (mainTabs) mainTabs.style.display = "none";
            if (mainPanels) mainPanels.style.display = "none";
            if (inspectorTab) inspectorTab.style.display = "none";
            if (energyIndicator) energyIndicator.style.display = "none";
            if (viewContainer) viewContainer.innerHTML = "";
        } else {
            // Es consumidor -> muestra la navegación por pestañas
            if (onboardingSection) onboardingSection.style.display = "none";

            if (mainTabs) mainTabs.style.display = "flex";
            if (mainPanels) mainPanels.style.display = "block";
            if (inspectorTab) inspectorTab.style.display = roles.isInspector ? "inline-block" : "none";


            const provider = new ethers.BrowserProvider(window.ethereum);
            const signer = await provider.getSigner();

            // Los ABIs viven en contracts.js
            window.state = {
                account: address,
                signer: signer,
                provider,
                contracts: {
                    EnergyToken: new ethers.Contract(ADDRESSES.EnergyToken, ABI.EnergyToken, signer),
                    EnergyMarket: new ethers.Contract(ADDRESSES.EnergyMarket, ABI.EnergyMarket, signer),
                    QRVerificationNode: ADDRESSES.QRVerificationNode
                        ? new ethers.Contract(ADDRESSES.QRVerificationNode, ABI.QRVerificationNode, signer)
                        : null,
                    SolarGenerator: new ethers.Contract(ADDRESSES.SolarGenerator, SOLAR_GENERATOR_ABI, signer),
                    CommunityDAO: ADDRESSES.CommunityDAO
                        ? new ethers.Contract(ADDRESSES.CommunityDAO, ABI.CommunityDAO, signer)
                        : null,
                    SharedAssetNFT: ADDRESSES.SharedAssetNFT
                        ? new ethers.Contract(ADDRESSES.SharedAssetNFT, ABI.SharedAssetNFT, signer)
                        : null,
                    GreenCertificate: new ethers.Contract(ADDRESSES.GreenCertificate, ABI.GreenCertificate, signer),
                    CommunityCredit: new ethers.Contract(ADDRESSES.CommunityCredit, ABI.CommunityCredit, signer)
                }
            };

            const tokenBalance = await window.state.contracts.EnergyToken.balanceOf(address);
            if (energyIndicator) {
                energyIndicator.textContent = `${tokenBalance.toString()} kWh disponibles`;
                energyIndicator.style.display = "inline-block";
            }

            if (viewContainer) {
                try {
                    await renderEnergyModule(viewContainer);
                } catch (err) {
                    console.error("Error al renderizar energía:", err);
                }
            }

            // Inicializar los módulos nuevos pasando provider, signer o state
            try {
                await initDAOModule(window.state);
                await initCertificatesModule(window.state);
                await initCreditsModule(window.state);
                await initServicesModule(provider, signer);
                await initReservationsModule(window.state);
            } catch (err) {
                console.error("Error al inicializar DAO, Certificados o Servicios:", err);
            }
        }
    }
});