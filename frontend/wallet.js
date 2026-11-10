import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";

let provider = null;
let signer = null;
let userAddress = null;

export async function connectWallet() {
    if (typeof window.ethereum === "undefined") {
        alert("Por favor, instala MetaMask para usar esta DApp.");
        return null;
    }

    try {
        provider = new ethers.BrowserProvider(window.ethereum);
        const accounts = await provider.send("eth_requestAccounts", []);
        signer = await provider.getSigner();
        userAddress = accounts[0];

        window.ethereum.on("accountsChanged", (newAccounts) => {
            if (newAccounts.length === 0) {
                disconnectWallet();
            } else {
                userAddress = newAccounts[0];
                window.location.reload();
            }
        });

        return { provider, signer, userAddress };
    } catch (error) {
        console.error("Error al conectar la wallet:", error);
        return null;
    }
}

export function disconnectWallet() {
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