# Cambios: certificación de dispositivos por QR

## Qué se agrega

- Nuevo contrato `QRVerificationNode`.
- El QR contiene únicamente un `deviceHash` (`bytes32`).
- El identificador original del dispositivo no se guarda en la blockchain.
- Un inspector puede asociar un `deviceHash` con la wallet de un productor.
- En esta primera versión, cada productor puede tener un solo dispositivo.
- El nodo QR verifica que quien certifique tenga `INSPECTOR_ROLE`.
- Al certificar el dispositivo, se asigna `PRODUCER_ROLE` al productor.
- `EnergyToken` puede usar `QRVerificationNode` como su `verifier`.
- La DApp permite escanear el QR usando la cámara del celular.
- El inspector puede abrir la DApp desde el navegador interno de MetaMask Mobile.
- MetaMask firma la transacción de certificación.
- El ingreso manual del `deviceHash` queda disponible como alternativa.

## Flujo actual

1. El inspector conecta su wallet en MetaMask Mobile.
2. Abre la sección de certificación.
3. Escanea el QR del dispositivo.
4. Ingresa la wallet del productor.
5. La DApp ejecuta `certifyDevice(producer, deviceHash)`.
6. El contrato verifica el rol del inspector.
7. El productor queda certificado para generar `EnergyToken`.

La DApp debe publicarse mediante HTTPS para poder acceder a la cámara.

## Qué queda fuera de esta etapa

- QR para préstamos o reservas de herramientas.
- QR para pagos P2P.
- Uso de WalletConnect.
- Múltiples dispositivos por productor.
- Revocación de dispositivos o productores.
- Firma del fabricante o mediciones reales del dispositivo.
- Integración con medidores físicos.
- DAO completa para administrar inspectores.
- SIWE u otro sistema adicional de identidad.
- Capacidad de generación específica por dispositivo.
- Metadata pública adicional del dispositivo.

## Deploy

El orden recomendado es:

1. `CommunityAccessManager`
2. `QRVerificationNode`
3. `CommunityAccessManager.setQrVerifier(qrNode)`
4. `EnergyToken(qrNode)`
5. `SolarGenerationMock`
6. `EnergyMarket`

Después del deploy hay que actualizar las direcciones en `frontend/contracts.js`.
