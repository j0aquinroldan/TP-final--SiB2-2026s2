import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";

export const QR_TYPE = "energy-meter";
export const QR_VERSION = 1;

export function getDeviceHash(producer, meterId) {
    return ethers.solidityPackedKeccak256(["address", "string"], [producer, meterId]);
}

export function createMeterQrPayload(producer, meterId) {
    return JSON.stringify({
        type: QR_TYPE,
        version: QR_VERSION,
        meterId,
        producer,
    });
}

export function parseMeterQrPayload(rawPayload) {
    let payload;
    try {
        payload = JSON.parse(rawPayload);
    } catch {
        throw new Error("El QR no contiene un payload JSON válido.");
    }

    if (
        !payload ||
        payload.type !== QR_TYPE ||
        payload.version !== QR_VERSION ||
        typeof payload.meterId !== "string" ||
        !payload.meterId.trim() ||
        !ethers.isAddress(payload.producer)
    ) {
        throw new Error("El QR no corresponde a un medidor de energía válido.");
    }

    return {
        meterId: payload.meterId.trim(),
        producer: ethers.getAddress(payload.producer),
        deviceHash: getDeviceHash(payload.producer, payload.meterId.trim()),
    };
}
