import { connectWallet, disconnectWallet, getUserAddress } from "./wallet.js";
import { getCurrentUserRole, registerAsConsumer, certifyProducer } from "./modules/roles.js";
import { render as renderEnergyModule } from "./modules/energy.js";
import { ADDRESSES, ABI, SOLAR_GENERATOR_ABI } from "./contracts.js";
import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";

document.addEventListener("DOMContentLoaded", async () => {
    const btnConnect = document.getElementById("btn-connect");
    const btnDisconnect = document.getElementById("btn-disconnect");
    const onboardingSection = document.getElementById("onboarding-section");
    const btnRegisterConsumer = document.getElementById("btn-register-consumer");
    const energySection = document.getElementById("energy-market-section");
    const inspectorSection = document.getElementById("inspector-section");
    const viewContainer = document.getElementById("view");
    const qrReader = document.getElementById("qr-reader");
    const startQrScanner = document.getElementById("start-qr-scanner");
    const stopQrScanner = document.getElementById("stop-qr-scanner");
    const qrScannerStatus = document.getElementById("qr-scanner-status");
    let qrScanner = null;
    let qrScanHandled = false;

    await refreshUserInterface();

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
        });
    }

    // Formulario del inspector: sin preventDefault el submit recarga la página
    const formCertify = document.getElementById("form-certify-producer");
    if (formCertify) {
        formCertify.addEventListener("submit", async (event) => {
            event.preventDefault();
            const input = document.getElementById("producer-address-input");
            const hashInput = document.getElementById("device-hash-input");
            const ok = await certifyProducer(input.value.trim(), hashInput.value.trim());
            if (ok) {
                input.value = "";
                hashInput.value = "";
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
        const hashInput = document.getElementById("device-hash-input");
        hashInput.value = decodedText.trim();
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

    async function refreshUserInterface() {
        const address = getUserAddress();

        if (!address) {
            if (btnConnect) {
                btnConnect.innerText = "Conectar MetaMask";
                btnConnect.style.display = "inline-block";
            }
            if (btnDisconnect) btnDisconnect.style.display = "none";
            if (onboardingSection) onboardingSection.style.display = "none";
            if (energySection) energySection.style.display = "none";
            if (inspectorSection) inspectorSection.style.display = "none";
            if (viewContainer) viewContainer.innerHTML = "";
            return;
        }

        if (btnConnect) btnConnect.innerText = `Conectado: ${address.substring(0, 6)}...`;
        if (btnDisconnect) btnDisconnect.style.display = "inline-block";

        const roles = await getCurrentUserRole();
        console.log("Roles del usuario:", roles);

        if (!roles.isConsumer) {
            // No es consumidor -> Muestra Onboarding SSI
            if (onboardingSection) onboardingSection.style.display = "block";
            if (energySection) energySection.style.display = "none";
            if (inspectorSection) inspectorSection.style.display = "none";
            if (viewContainer) viewContainer.innerHTML = "";
        } else {
            // Es consumidor -> Muestra el mercado P2P
            if (onboardingSection) onboardingSection.style.display = "none";
            if (energySection) energySection.style.display = "block";

            // Si es Inspector, mostramos su módulo de certificación
            if (inspectorSection) {
                inspectorSection.style.display = roles.isInspector ? "block" : "none";
            }

            const provider = new ethers.BrowserProvider(window.ethereum);
            const signer = await provider.getSigner();

            // Los ABIs viven en contracts.js (única fuente de verdad)
            window.state = {
                account: address,
                signer: signer,
                contracts: {
                    EnergyToken: new ethers.Contract(ADDRESSES.EnergyToken, ABI.EnergyToken, signer),
                    EnergyMarket: new ethers.Contract(ADDRESSES.EnergyMarket, ABI.EnergyMarket, signer),
                    QRVerificationNode: ADDRESSES.QRVerificationNode
                        ? new ethers.Contract(ADDRESSES.QRVerificationNode, ABI.QRVerificationNode, signer)
                        : null,
                    SolarGenerator: new ethers.Contract(ADDRESSES.SolarGenerator, SOLAR_GENERATOR_ABI, signer)
                }
            };

            if (viewContainer) {
                try {
                    await renderEnergyModule(viewContainer);
                } catch (err) {
                    console.error("Error al renderizar energía:", err);
                }
            }
        }
    }
});
