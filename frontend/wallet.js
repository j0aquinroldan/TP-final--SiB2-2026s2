import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";

const MANUAL_DISCONNECT_KEY = "dapp_wallet_disconnected";

let provider = null;
let signer = null;
let userAddress = null;
let listenersAttached = false;

function attachEthereumListeners() {
    if (!window.ethereum || listenersAttached) return;
    listenersAttached = true;

    window.ethereum.on("accountsChanged", async (newAccounts) => {
        if (!newAccounts || newAccounts.length === 0) {
            userAddress = null;
            signer = null;
            window.location.reload();
        } else {
            localStorage.removeItem(MANUAL_DISCONNECT_KEY);
            userAddress = newAccounts[0];
            if (!provider) {
                provider = new ethers.BrowserProvider(window.ethereum);
            }
            signer = await provider.getSigner();
            window.location.reload();
        }
    });

    window.ethereum.on("chainChanged", () => {
        window.location.reload();
    });
}

async function syncSessionFromAccounts(accounts) {
    if (!accounts || accounts.length === 0) {
        provider = window.ethereum ? new ethers.BrowserProvider(window.ethereum) : null;
        signer = null;
        userAddress = null;
        return null;
    }

    provider = new ethers.BrowserProvider(window.ethereum);
    signer = await provider.getSigner();
    userAddress = accounts[0];
    attachEthereumListeners();
    return { provider, signer, userAddress };
}

export async function restoreWalletSession() {
    if (typeof window.ethereum === "undefined") {
        return null;
    }

    attachEthereumListeners();

    if (localStorage.getItem(MANUAL_DISCONNECT_KEY) === "true") {
        return null;
    }

    try {
        const tempProvider = new ethers.BrowserProvider(window.ethereum);
        const accounts = await tempProvider.send("eth_accounts", []);
        return await syncSessionFromAccounts(accounts);
    } catch (error) {
        console.error("Error al restaurar la sesión de la wallet:", error);
        return null;
    }
}

export async function connectWallet() {
    if (typeof window.ethereum === "undefined") {
        alert("Por favor, instala MetaMask para usar esta DApp.");
        return null;
    }

    try {
        localStorage.removeItem(MANUAL_DISCONNECT_KEY);
        const tempProvider = new ethers.BrowserProvider(window.ethereum);
        const accounts = await tempProvider.send("eth_requestAccounts", []);
        return await syncSessionFromAccounts(accounts);
    } catch (error) {
        console.error("Error al conectar la wallet:", error);
        return null;
    }
}

export function disconnectWallet() {
    localStorage.setItem(MANUAL_DISCONNECT_KEY, "true");
    provider = null;
    signer = null;
    userAddress = null;
    window.location.reload();
}

export function getSigner() {
    if (!signer) throw new Error("Wallet no conectada.");
    return signer;
}

export function getProvider() {
    if (!provider && window.ethereum) {
        provider = new ethers.BrowserProvider(window.ethereum);
    }
    return provider;
}

export function getUserAddress() {
    return userAddress;
}