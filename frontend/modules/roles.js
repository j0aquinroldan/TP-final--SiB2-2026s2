import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { getSigner, getUserAddress } from "../wallet.js";
import { ADDRESSES, ABI, ACCESS_MANAGER_ABI } from "../contracts.js";
import { parseMeterQrPayload } from "./qr.js";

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
    try {
        const signer = await getSigner();
        const accessManager = new ethers.Contract(ADDRESSES.AccessManager, ACCESS_MANAGER_ABI, signer);

        const tx = await accessManager.registerAsConsumer();
        console.log("Transacción de registro enviada:", tx.hash);
        await tx.wait();
        alert("¡Te has registrado exitosamente como Consumidor!");
        window.location.reload();
    } catch (error) {
        console.error("Error al registrarse como consumidor:", error);
        alert("Hubo un error al registrarse. Revisa la consola.");
    }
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

        const tx = await qrNode.certifyDevice(meter.producer, meter.deviceHash);
        console.log("Transacción de certificación enviada:", tx.hash);
        await tx.wait();
        alert(`¡Medidor ${meter.meterId} y productor certificados exitosamente!`);
        return true;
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
        const tx = await qrNode.revokeDevice();
        await tx.wait();
        alert("Dejaste de ser productor y el medidor quedó liberado.");
        window.location.reload();
        return true;
    } catch (error) {
        console.error("Error al revocar el productor:", error);
        alert(error?.reason || "No se pudo dejar el rol de productor.");
        return false;
    }
}
