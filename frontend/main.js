import { connectWallet, disconnectWallet, getUserAddress } from "./wallet.js";
import { getCurrentUserRole, registerAsConsumer } from "./modules/roles.js";
import { render as renderEnergyModule } from "./modules/energy.js";
import { ADDRESSES } from "./contracts.js";
import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";

document.addEventListener("DOMContentLoaded", async () => {
    const btnConnect = document.getElementById("btn-connect");
    const btnDisconnect = document.getElementById("btn-disconnect");
    const onboardingSection = document.getElementById("onboarding-section");
    const btnRegisterConsumer = document.getElementById("btn-register-consumer");
    const energySection = document.getElementById("energy-market-section");
    const inspectorSection = document.getElementById("inspector-section");
    const viewContainer = document.getElementById("view");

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

            window.state = {
                account: address,
                signer: signer,
                contracts: {
                    EnergyToken: new ethers.Contract(ADDRESSES.EnergyToken, [
                        "function balanceOf(address) view returns (uint256)",
                        "function verifier() view returns (address)",
                        "function mint(uint256) external",
                        "function burn(uint256) external",
                        "function allowance(address,address) view returns (uint256)",
                        "function approve(address,uint256) external"
                    ], provider),
                    EnergyMarket: new ethers.Contract(ADDRESSES.EnergyMarket, [
                        "function nextListingId() view returns (uint256)",
                        "function listings(uint256) view returns (address seller, uint256 amount, uint256 pricePerKwh)",
                        "function createListing(uint256 amount, uint256 pricePerKwh) external",
                        "function buy(uint256 listingId, uint256 amount) external payable",
                        "function cancelListing(uint256 listingId) external"
                    ], provider)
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