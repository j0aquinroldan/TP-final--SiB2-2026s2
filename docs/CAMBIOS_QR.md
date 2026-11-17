# Cambios: certificación de dispositivos por QR

## Qué se agrega

- Nuevo contrato `QRVerificationNode`.
- El QR contiene un payload JSON versionado con `meterId` y `producer`.
- La DApp deriva un `deviceHash` (`bytes32`) con
  `keccak256(abi.encodePacked(producer, meterId))`.
- Un inspector puede asociar el `meterId` con la wallet del productor.
- En esta primera versión, cada productor puede tener un solo dispositivo.
- El nodo QR verifica que quien certifique tenga `INSPECTOR_ROLE`.
- Al certificar el dispositivo, se asigna `PRODUCER_ROLE` al productor.
- `EnergyToken` puede usar `QRVerificationNode` como su `verifier`.
- La DApp permite escanear el QR usando la cámara del celular.
- La DApp permite generar el QR del medidor desde el panel de energía.
- Una wallet certificada como productor no puede generar un segundo medidor.
- Un productor puede revocar su certificación y liberar su medidor para una nueva certificación.
- La revocación también limpia un `PRODUCER_ROLE` huérfano aunque el medidor ya no figure en el nodo QR.
- El inspector puede abrir la DApp desde el navegador interno de MetaMask Mobile.
- MetaMask firma la transacción de certificación.
- El payload completo puede ingresarse manualmente como alternativa al escaneo.

## Flujo actual

1. El inspector conecta su wallet en MetaMask Mobile.
2. Abre la sección de certificación.
3. Escanea el QR del dispositivo.
4. La DApp extrae `producer` y `meterId`, y deriva el `deviceHash`.
5. La DApp ejecuta `certifyDevice(producer, deviceHash)`.
6. El contrato verifica el rol del inspector.
7. El productor queda certificado para generar `EnergyToken`.

La DApp debe publicarse mediante HTTPS para poder acceder a la cámara.

## Qué queda fuera de esta etapa

- QR para préstamos o reservas de herramientas.
- QR para pagos P2P.
- Uso de WalletConnect.
- Múltiples dispositivos por productor.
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
