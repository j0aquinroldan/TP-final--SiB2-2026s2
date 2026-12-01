# SharedAssetNFT: cambios y orden de deploy

## Cambios incorporados

### `SharedAssetNFT`

Se agregó `contracts/SharedAssetNFT.sol`, un ERC-1155 para registrar objetos y espacios físicos comunitarios.

- `assetId` identifica un único activo.
- Tipos disponibles:
  - `OPEN`: habilitado en esta versión.
  - `INVESTMENT`: almacenado en la estructura, pero su creación revierte hasta implementar la venta de fracciones.
- Cada activo almacena:
  - URI de metadata.
  - `deviceHash` único, compatible con el valor impreso en el QR.
  - Duración de slot.
  - Supply de fracciones, precio, tope por wallet y fecha límite de venta, preparados para la futura modalidad `INVESTMENT`.
- `createAsset` solo acepta llamadas de `CommunityDAO`.
- Al crear un activo `OPEN`, se acuña un token al address de `CommunityDAO` como registro de propiedad comunitaria.
- No se utiliza `QRVerificationNode` ni `Inspector`.

### Reservas

Un vecino debe tener `CONSUMER_ROLE` en `CommunityAccessManager`. Puede reservar mediante:

```solidity
reserve(uint256 assetId, uint256 slotId)
reserveByHash(bytes32 deviceHash, uint256 slotId)
```

Reglas actuales:

- El slot debe ser futuro.
- El comienzo del slot no puede superar 30 días desde la transacción.
- Un slot ocupado no puede reservarse nuevamente.
- Cada vecino puede mantener como máximo dos reservas activas por activo.
- Las reservas vencidas dejan de contar como activas mediante una limpieza acotada a esas dos reservas.
- El titular puede cancelar antes del comienzo del slot:

```solidity
cancelReservation(uint256 assetId, uint256 slotId)
```

Durante el slot, el titular puede marcar su uso como completado:

```solidity
completeReservation(uint256 assetId, uint256 slotId)
```

`getReservation(assetId, slotId)` devuelve `reserver`, `slotId`, `assetId` y `completed`.

Consultas disponibles:

```solidity
reservationRecordCount()
reservationRecordCountOf(address reserver)
getReservationRecords(uint256 offset, uint256 limit)
getReservationRecordsOf(address reserver, uint256 offset, uint256 limit)
assets(uint256 assetId)
getReservation(uint256 assetId, uint256 slotId)
isSlotAvailable(uint256 assetId, uint256 slotId)
assetIdByDeviceHash(bytes32 deviceHash)
```

### Transferencias

- Los tokens `OPEN` no pueden transferirse entre vecinos.
- La acuñación al DAO y cualquier burn siguen permitidos por el hook ERC-1155.
- Las futuras fracciones `INVESTMENT` solo podrán transferirse entre wallets con `CONSUMER_ROLE`.

### Cambios en `CommunityDAO`

`CommunityDAO` conserva las propuestas existentes sin acción y agrega:

```solidity
createProposalWithAction(
    string description,
    address target,
    uint256 value,
    bytes data
)
```

Al ejecutar una propuesta aprobada, la DAO ejecuta opcionalmente `target.call{value: value}(data)`. Esto permite crear activos sin agregar un administrador central.

## Orden de deploy desde cero

Existe una dependencia circular de configuración:

- `CommunityAccessManager` recibe la dirección de la DAO en su constructor.
- `CommunityDAO` recibe la dirección de `CommunityAccessManager` en su constructor.

Para un despliegue secuencial desde Remix, usar este bootstrap:

### 1. Desplegar `CommunityAccessManager`

Constructor:

```text
_daoContract = dirección temporal controlada por el deployer
```

Puede ser la wallet del deployer. Durante este bootstrap no registrar usuarios ni ejecutar operaciones comunitarias.

### 2. Desplegar `CommunityDAO`

Constructor:

```text
accessManager_ = dirección del CommunityAccessManager recién desplegado
```

Guardar la dirección de la nueva DAO.

### 3. Conectar definitivamente el AccessManager con la DAO

Desde la dirección temporal usada en el paso 1, ejecutar:

```solidity
CommunityAccessManager.setDaoContract(nuevaDireccionDAO)
```

Verificar luego:

```solidity
CommunityAccessManager.daoContract() == nuevaDireccionDAO
```

Desde este momento la dirección temporal deja de tener permisos de DAO.

### 4. Desplegar `SharedAssetNFT`

Constructor:

```text
dao_ = dirección de CommunityDAO
accessManager_ = dirección de CommunityAccessManager
```

Verificar:

```solidity
SharedAssetNFT.communityDAO() == dirección de CommunityDAO
SharedAssetNFT.accessManager() == dirección de CommunityAccessManager
```

### 5. Desplegar los contratos restantes

Los contratos no relacionados con este cambio pueden desplegarse según su flujo actual:

1. `QRVerificationNode(accessManager)` si se seguirá usando el módulo QR. Conviene desplegarlo **antes** del paso 3 de este bootstrap: solo depende del AccessManager.
2. Configurar `qrVerifier` en `CommunityAccessManager`. Es `onlyDAO`, así que lo más simple es llamarlo desde la wallet provisoria mientras sigue siendo la DAO (junto con `assignInspector`, para tener un inspector el día cero). Si la gobernanza ya se cedió, hace falta una propuesta votada y ejecutada, y para votar hacen falta dos wallets registradas. Ver la sección 11.1 del README.
3. `EnergyToken(qrNode)`, `SolarGenerationMock(energyToken)` + `EnergyToken.setGenerator(...)`, `GreenCertificate(solarGenerationMock)`, `CommunityCredit(initialSupply, maxSupply, accessManager, greenCertificate)` y `EnergyMarket(energyToken, communityCredit)`. El orden importa: cada uno recibe en el constructor la dirección del anterior (detalle en la sección 11.1 del README).
4. Actualizar las direcciones usadas por la DApp en `frontend/contracts.js` si se redeployó el sistema completo.

## Crear un activo mediante la DAO

No se debe llamar `SharedAssetNFT.createAsset` desde una wallet de vecino: esa llamada debe salir de `CommunityDAO`.

### 1. Preparar el calldata

En Remix, en `SharedAssetNFT`, usar `encode abi` con:

```solidity
createAsset(
    0,
    assetUri,
    deviceHash,
    slotDuration,
    0,
    0,
    0,
    0
)
```

`0` corresponde a `AssetType.OPEN`. Los últimos cuatro valores quedan almacenados para la futura modalidad `INVESTMENT` y actualmente no se utilizan.

### 2. Crear la propuesta con acción

En `CommunityDAO` ejecutar:

```solidity
createProposalWithAction(
    "Crear activo comunitario: <descripción>",
    sharedAssetNFTAddress,
    0,
    calldataCreateAsset
)
```

### 3. Votar y ejecutar

1. Registrar al menos dos wallets con `registerAsConsumer()`.
2. Cada vecino vota con `CommunityDAO.vote(proposalId)`.
3. Al alcanzarse el quórum la propuesta queda aprobada al instante: no hay que esperar el cierre de la votación.
4. Ejecutar `CommunityDAO.executeProposal(proposalId)` (ver [CAMBIOS_DAO.md](CAMBIOS_DAO.md)).
5. Verificar el evento `AssetCreated` y que `balanceOf(communityDAO, assetId) == 1`.

## Desplegar sobre una instalación existente

Si las direcciones actuales de `CommunityDAO` y `CommunityAccessManager` ya están configuradas y se conserva la misma DAO:

1. Desplegar el nuevo bytecode de `SharedAssetNFT` con esas dos direcciones.
2. No modificar `CommunityAccessManager`.
3. Usar una propuesta de la DAO para cada `createAsset`.
4. Actualizar solo las direcciones/ABI de la DApp cuando se integre la interfaz de reservas.

Si también se redeploya `CommunityDAO`, repetir el bootstrap completo y actualizar `daoContract` en `CommunityAccessManager` antes de desplegar `SharedAssetNFT`.

En `frontend/contracts.js`, configurar `ADDRESSES.CommunityDAO` y `ADDRESSES.SharedAssetNFT` con las direcciones nuevas. El historial de reservas se lee del storage del contrato (`getReservationRecords*`), por lo que ya no se necesita un bloque de inicio. Ver [CAMBIOS_HISTORIAL_RESERVAS.md](CAMBIOS_HISTORIAL_RESERVAS.md).

### Identificación de activos por QR en la DApp

La interfaz puede generar un QR para cada activo y leerlo para seleccionar y resaltar su tarjeta. El payload incluye la red, la dirección de `SharedAssetNFT`, el `assetId` y el `deviceHash`; después de validarlo, la DApp lee los datos y la disponibilidad on-chain. Es un identificador público del activo: no crea una reserva ni necesita `QRVerificationNode` o un contrato adicional. El vecino aún elige un slot y firma `reserve(assetId, slotId)`. Si no está presencialmente, puede seleccionar el mismo activo desde la lista.

## Fuera de esta versión

- Venta de fracciones `INVESTMENT`.
- Pagos en `CommunityCredit`.
- Escrow y reembolsos.
- Dividendos pull.
- Checkout, checkin, fianza y reporte de daños.
- Reserva directa desde el QR: el escaneo solo **selecciona y resalta** el activo; `reserveByHash(deviceHash, slotId)` existe en el contrato pero la DApp reserva siempre con `reserve(assetId, slotId)` después de elegir un slot.
