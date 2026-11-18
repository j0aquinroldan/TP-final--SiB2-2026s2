import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { getSigner, getUserAddress } from "../wallet.js";
import { ADDRESSES, ABI, ACCESS_MANAGER_ABI } from "../contracts.js";
import { parseMeterQrPayload } from "./qr.js";
import { executeTransaction } from "../transactions.js";

export async function getCurrentUserRole() {
    const address = getUserAddress();
    if (!address) return { isConsumer: false, isProducer: false, isInspector: false };

    try {
        const provider = new ethers.BrowserProvider(window.ethereum);
        const accessManager = new ethers.Contract(ADDRESSES.AccessManager, ACCESS_MANAGER_ABI, provider);

        const consumerRoleHash = await accessManager.CONSUMER_ROLE();
        const inspectorRoleHash = await accessManager.INSPECTOR_ROLE();
        const qrNode = ADDRESSES.QRVerificationNode
            ? new ethers.Contract(ADDRESSES.QRVerificationNode, ABI.QRVerificationNode, provider)
            : null;

        const isConsumer = await accessManager.hasRole(consumerRoleHash, address);
        const isInspector = await accessManager.hasRole(inspectorRoleHash, address);
        const isProducer = qrNode ? await qrNode.isCertified(address) : false;

        return { isConsumer, isProducer, isInspector };
    } catch (error) {
        console.error("Error al consultar roles:", error);
        return { isConsumer: false, isProducer: false, isInspector: false };
    }
}

export async function registerAsConsumer() {
    const signer = await getSigner();
    const accessManager = new ethers.Contract(ADDRESSES.AccessManager, ACCESS_MANAGER_ABI, signer);
    return executeTransaction({
        title: "Registrarse como vecino consumidor",
        description: "Esta operación registrará tu wallet en el contrato de roles y te dará acceso al mercado, DAO y certificados.",
        details: [
            { label: "Contrato", value: "CommunityAccessManager" },
            { label: "Wallet", value: getUserAddress() },
            { label: "Acción", value: "registerAsConsumer()" },
        ],
        createTransaction: () => accessManager.registerAsConsumer(),
        onConfirmed: () => window.location.reload(),
    });
}

// El Inspector vincula la wallet y el identificador del medidor leídos del QR.
export async function certifyProducer(qrPayload) {
    let meter;
    try {
        meter = parseMeterQrPayload(qrPayload);
    } catch (error) {
        alert(error.message);
        return false;
    }

    try {
        const signer = await getSigner();
        if (!ADDRESSES.QRVerificationNode) {
            throw new Error("Falta configurar la dirección de QRVerificationNode.");
        }
        const qrNode = new ethers.Contract(
            ADDRESSES.QRVerificationNode,
            ABI.QRVerificationNode,
            signer
        );

        return executeTransaction({
            title: "Certificar productor",
            description: "Vincularás el medidor leído por QR con la wallet del productor mediante una transacción on-chain.",
            details: [
                { label: "Medidor", value: meter.meterId },
                { label: "Productor", value: meter.producer },
                { label: "Acción", value: "certifyDevice()" },
            ],
            createTransaction: () => qrNode.certifyDevice(meter.producer, meter.deviceHash),
        });
    } catch (error) {
        console.error("Error al certificar productor:", error);
        alert(error?.reason || "No se pudo certificar al productor. Revisa la consola.");
        return false;
    }
}

export async function revokeProducer() {
    try {
        if (!ADDRESSES.QRVerificationNode) {
            throw new Error("Falta configurar la dirección de QRVerificationNode.");
        }
        const signer = await getSigner();
        const qrNode = new ethers.Contract(
            ADDRESSES.QRVerificationNode,
            ABI.QRVerificationNode,
            signer
        );
        return executeTransaction({
            title: "Dejar de ser productor",
            description: "Esta operación revocará la certificación de tu medidor y retirará tu rol de productor.",
            details: [
                { label: "Contrato", value: "QRVerificationNode" },
                { label: "Wallet", value: getUserAddress() },
                { label: "Acción", value: "revokeDevice()" },
            ],
            createTransaction: () => qrNode.revokeDevice(),
            onConfirmed: () => window.location.reload(),
        });
    } catch (error) {
        console.error("Error al revocar el productor:", error);
        alert(error?.reason || "No se pudo dejar el rol de productor.");
        return false;
    }
}
