# Trazabilidad del marketplace de energía

## 1. Objetivo

`EnergyMarket` era el único contrato del proyecto **sin traza**. Guardaba solo la oferta viva:

```solidity
struct Listing { address seller; uint256 amount; uint256 pricePerKwh; }
```

Mirando la cadena no había forma de responder **quién le compró energía a quién, cuánta, a qué precio
y cuándo**. En concreto:

- `buy()` solo hacía `l.amount -= amount`. El comprador, el total pagado y la fecha existían
  únicamente dentro del evento `Purchased`.
- Una oferta **agotada** y una **cancelada** terminaban idénticas: `amount == 0`, con `seller` y
  `pricePerKwh` intactos. Eran indistinguibles.
- No se guardaba la fecha de publicación ni la cantidad original: `amount` se pisaba en cada compra.
- El frontend filtraba `listing.amount > 0`, así que todo lo vendido o cancelado **desaparecía de la UI**.
- El ABI de `EnergyMarket` en `contracts.js` no declaraba **ningún evento**, y no existía un
  `marketEventsFromBlock`: el historial no era reconstruible ni siquiera leyendo logs.

El cambio lleva el mercado al mismo criterio que el resto del proyecto: **la traza vive en el storage**,
no en los eventos. Es la decisión que ya se había tomado para el certificado verde
(`CAMBIOS_DRIPPING_CERTIFICADOS.md` §6: *"La trazabilidad quedó dentro del NFT, no derivada de eventos"*).

```
 productor certificado
        │  createListing(amount, price)
        ▼
 Listing { status, initialAmount, createdAt, + PROCEDENCIA }
        │        (sellerCertified, generatorAtList, sellerGeneratedAtList)
        │
        │  buy(id, amount)   ── comprador paga CCREDIT ──►  vendedor
        ▼
 Trade { listingId, seller, buyer, amount, pricePerKwh, totalPaid, timestamp }
        │
        ├─► _tradesBySeller[seller]   "lo que vendí"
        ├─► _tradesByBuyer[buyer]     "lo que compré"
        └─► _tradesByListing[id]      "quiénes compraron en esta oferta"
        │
        ▼  al agotarse: status = Sold, closedAt = now
   marketSummary(address) ──► dashboard en una sola llamada
```

> Estado: **desplegado en Sepolia**, en la misma tanda que el dripping trazable
> ([CAMBIOS_DRIPPING_CERTIFICADOS.md](CAMBIOS_DRIPPING_CERTIFICADOS.md)). La dirección vigente de
> `EnergyMarket` está en [`frontend/contracts.js`](../frontend/contracts.js) y en la sección 11 del
> README. Se compiló en Remix, igual que el resto del proyecto; no hay tests automatizados.

## 2. Cambios por contrato

### `EnergyMarket` (modificado)

Es el único contrato que se toca.

**Estado de la oferta.** Se agrega `enum ListingStatus { Active, Sold, Cancelled }` y el `Listing` pasa
a guardar historia, no solo el saldo vivo:

| Nuevo en `Listing` | Qué guarda |
|---|---|
| `status` | `Active` / `Sold` / `Cancelled`. Resuelve la ambigüedad del `amount == 0` |
| `initialAmount` | kWh originales de la oferta. No se pisa con las compras |
| `createdAt` | Cuándo se publicó |
| `closedAt` | Cuándo se agotó o se canceló (0 mientras siga activa) |
| `tradeCount` | Cuántas compras tuvo (admite compras parciales) |
| `sellerCertified` | **Procedencia**: si el vendedor era productor certificado al publicar |
| `generatorAtList` | **Procedencia**: generador vigente del token en ese momento |
| `sellerGeneratedAtList` | **Procedencia**: `EnergyToken.totalGenerated(seller)` al publicar |

**Registro de operaciones.** Lo que antes solo existía como evento:

```solidity
struct Trade {
    uint256 listingId;
    address seller;
    uint64  timestamp;
    address buyer;
    uint256 amount;      // kWh
    uint256 pricePerKwh; // precio congelado al momento de la compra
    uint256 totalPaid;   // CCREDIT efectivamente transferidos
}
```

Cada `Trade` queda **autocontenido** a propósito (repite `seller` y el precio aunque sean derivables de
`listings[listingId]`): leer `trades(id)` en el explorador alcanza para reconstruir la operación, sin
hacer una segunda consulta. Es el mismo criterio que `CertificateData`.

**Índices y acumulados.**

| Nuevo | Qué guarda |
|---|---|
| `nextTradeId` / `trades(id)` | Contador e historial de operaciones |
| `_tradesBySeller` / `_tradesByBuyer` | Ids de operaciones por rol, para "mis operaciones" sin barrer todo |
| `_tradesByListing` | Compras de una oferta concreta |
| `_listingsBySeller` | Ofertas publicadas por una cuenta |
| `kwhSold` / `kwhBought` | kWh acumulados por cuenta |
| `creditsEarned` / `creditsSpent` | CCREDIT acumulados por cuenta |
| `totalKwhTraded` / `totalCreditsTraded` | Volumen global del mercado |

**Lecturas nuevas:** `tradeCount()`, `getTrade(id)`, `tradesOfSeller/Buyer/Listing(...)`,
`listingsOfSeller(addr)`, `listingTrace(id)` (la oferta + `soldAmount` y `durationSeconds` calculados),
`marketSummary(addr)` (8 valores en una sola llamada, igual que `generationSummary`) y
`activeListingIds()`.

**Cambios en las tres funciones existentes** (las firmas **no** cambian):

- `createListing`: registra `initialAmount`, `createdAt`, `status = Active`, indexa la oferta y
  **captura la procedencia** leyendo `verifier()`, `generator()` y `totalGenerated(seller)` del
  EnergyToken. Esas tres lecturas van en `try/catch`: si el verificador o el generador se reemplazan
  por uno que revierte, publicar tiene que seguir siendo posible; la traza queda en los valores por
  defecto en vez de bloquear el mercado.
- `buy`: exige `status == Active`, registra el `Trade`, lo empuja a los tres índices, acumula los
  totales y, si la oferta se agota, la marca `Sold` con `closedAt`. Se mantiene el orden
  efectos → transferencias y el `nonReentrant`.
- `cancelListing`: pasa de `require(remaining > 0)` a `require(status == Active)` y marca
  `Cancelled` + `closedAt`. Antes, cancelar una oferta ya vendida daba el confuso
  `"Nothing to cancel"`.

**Eventos.** Se enriquecen como **espejo** del storage (no son la fuente de verdad):
`Listed` suma `createdAt`, `sellerCertified` y `generatorAtList`; `Purchased` suma `tradeId`, `seller`,
`pricePerKwh` y `timestamp`; `Cancelled` suma `seller` y `closedAt`; y se agrega
`ListingClosed(id, status, closedAt)`. Como el ABI anterior no declaraba eventos, el cambio de firma de
`Purchased` no rompe nada.

**Interfaz nueva.** Se declara `IEnergyTokenInfo` dentro del archivo (en vez de importar `EnergyToken`)
para no acoplar el mercado a una implementación concreta: cualquier token que exponga `verifier()`,
`generator()` y `totalGenerated(address)` sirve. Se reutiliza el `IVerifier` que ya existe en
`contracts/interfaces/`.

### Resto de los contratos (sin cambios)

`EnergyToken`, `SolarGenerationMock`, `GreenCertificate`, `CommunityCredit`, `CommunityDAO`,
`SharedAssetNFT`, `CommunityAccessManager` y `QRVerificationNode` **no se tocan**. El mercado solo
**lee** del token, y ningún contrato referencia al mercado.

## 3. Orden de deploy

**Solo se redespliega `EnergyMarket`.** No hay cascada: ningún contrato lo referencia on-chain, la
única dependencia es `frontend/contracts.js`.

1. `EnergyMarket(energyToken, communityCredit)` — con las direcciones vigentes de ambos tokens

`EnergyMarket` ya estaba marcado como *"hay que redeployarlo"* en `CAMBIOS_DRIPPING_CERTIFICADOS.md`
(porque guarda el token como `immutable` y el token cambia). **Los dos cambios se desplegaron en la
misma tanda**, no en dos migraciones separadas.

### Qué se pierde en esta migración

| Se pierde | Por qué |
|---|---|
| Ofertas activas del mercado anterior | Contrato nuevo: los kWh quedan en escrow en la dirección vieja |
| Historial de compras anterior | Nunca existió en storage; solo quedan los logs del contrato viejo |

> Los kWh atrapados en el market viejo se recuperarían llamando `cancelListing(id)` sobre la
> dirección anterior desde Remix, con la wallet del vendedor. **Eso solo tenía sentido si este cambio
> se desplegaba solo.** Como se hizo junto con el redeploy del dripping (que cambia `EnergyToken`),
> los kWh recuperados son del token viejo y quedan igual sin valor para la dApp: no vale la pena el
> gas.

## 4. Cambios en el frontend

- **`contracts.js`**: `ABI.EnergyMarket` se reescribe entero — `listings` con los 11 campos nuevos,
  `trades`, `getTrade`, los índices, `listingTrace`, `marketSummary`, `activeListingIds`, los
  acumulados y los 4 eventos. La dirección ya apunta al contrato redesplegado.
  `SECTION_CONTRACTS.energy` ya incluía `EnergyMarket`: no hizo falta tocarlo.
- **`modules/energy.js`**: se agrega la sección **"Historial del mercado"**, una tabla con una fila por
  compra más las ofertas que todavía no tuvieron ventas (para que una oferta cancelada o sin
  compradores no quede invisible). Columnas: #, oferta, tipo, vendedor, comprador, kWh, precio/kWh,
  total, fecha, estado de la oferta y **origen**. Se suma también un bloque de métricas
  "Mi actividad en el mercado" alimentado por `marketSummary`.

  En la tabla de ofertas activas, el campo de cantidad a comprar se valida antes de firmar: exige un
  entero de al menos 1 kWh que no supere lo que le queda a la oferta, y mientras no lo cumpla deja el
  botón **Comprar** deshabilitado con el motivo al lado. Al apretar Comprar se relee `listings(id)`
  de la cadena, porque otra compra pudo haber vaciado la oferta desde que se renderizó la tabla; si
  cambió, se avisa y se refresca el panel en vez de mandar una transacción condenada a revertir con
  `Invalid amount` o `Listing not active`.

  Los filtros siguen el patrón de `dao.js` (estado a nivel módulo + contadores en las etiquetas),
  no el de `services.js`, porque el panel de energía se renderiza entero desde JS y no tiene markup
  estático en `index.html`. Reutilizan las clases `history-filter-bar`, `history-filter-controls`,
  `history-filter-buttons` y `history-status-select` que ya existían: **no se agregó CSS**.

  | Filtro | Cómo funciona |
  |---|---|
  | Alcance (mías / todas) | Es el único que **relee la cadena**: con "mías" usa `tradesOfSeller` + `tradesOfBuyer`; con "todas" barre `tradeCount()` |
  | Rol (vendí / compré) | Client-side |
  | Estado de la oferta | Client-side, con contadores por estado en las etiquetas del select |
  | Desde / hasta | Contra el `timestamp` on-chain de la operación |

  Rol, estado y fechas hacen un **re-render local de la tabla** en vez de volver a leer la cadena,
  así que cambiar un filtro no cuesta ni una llamada RPC ni pierde el estado del resto del panel.
- **`main.js`**: `activateTab` ahora también re-renderiza la pestaña de energía. Sin esto, el historial
  solo se actualizaba después de una transacción propia y las compras de terceros no aparecían.
- **`transactions.js`**: se agregan al diccionario los `require` del mercado, incluido el nuevo
  `"Listing not active"`.

## 5. Deuda técnica y limitaciones conocidas

| Tema | Implicancia | Resolución prevista |
|---|---|---|
| **La procedencia es una heurística, no una prueba** | `EnergyToken` es un ERC-20 **fungible**: nadie puede demostrar que *estos* kWh salieron de *ese* panel. Lo que sí queda probado on-chain es que el vendedor era productor certificado al publicar y cuánta energía llevaba generada | Para procedencia real haría falta energía no fungible (ERC-721/1155 por lote de generación), lo que rompería el mercado P2P simple |
| Etiqueta "Origen primario / Mixto / Reventa" | Se deriva en el frontend comparando `sellerGeneratedAtList` con `initialAmount`. Es orientativa | Aceptado: la traza cruda está on-chain y es auditable |
| Gas de cada compra | `buy()` escribe un `Trade` y hace 3 `push` a arrays de storage. Es bastante más caro que antes | Aceptado: la trazabilidad es el objetivo del TP |
| `activeListingIds()` y `marketSummary()` recorren arrays | O(n) sobre el total histórico | Alcanza para la escala de la demo; con volumen real, paginar |
| El frontend lee todas las ofertas | `Promise.all` sobre `0..nextListingId` para resolver el estado de cada operación | Paginar o indexar off-chain si crece |
| `timestamp` en `uint64` | Empaquetado para ahorrar storage | Suficiente hasta el año 2554 |
| Los kWh del market viejo | Quedan en escrow en la dirección anterior | `cancelListing` desde Remix sobre el contrato viejo |
| Sin tests | Todo se prueba directamente en Sepolia | Agregar tests si el proyecto crece |

## 6. Notas para el informe

- La trazabilidad del mercado quedó **en el storage**, no derivada de eventos: cualquiera puede leer
  `trades(id)` o `listingTrace(id)` en el explorador y reconstruir una operación completa sin indexar
  logs ni depender de un RPC con historial. Es la misma decisión que se tomó para `GreenCertificate`,
  y ahora es consistente en todo el proyecto.
- **La cadena de confianza se extiende un eslabón**: `QRVerificationNode` certifica el medidor →
  `SolarGenerationMock` gotea y registra la ventana → `EnergyToken` acuña → `GreenCertificate` acredita
  el hito → `CommunityCredit` paga el bono → **`EnergyMarket` registra quién compró esa energía, a quién
  y cuándo**. Cada eslabón lee del anterior y ninguno duplica el dato.
- La distinción `Sold` vs `Cancelled` no es cosmética: antes el contrato **perdía información**, porque
  dos finales distintos de una oferta producían exactamente el mismo estado.
- El `try/catch` al capturar la procedencia es deliberado: el mercado registra la mejor traza
  disponible, pero **nunca deja de funcionar** porque una dependencia reemplazable (verificador o
  generador) esté rota. Disponibilidad por encima de completitud del registro.
- Se documenta explícitamente el **límite** de la procedencia (fungibilidad del ERC-20) en vez de
  presentarla como prueba criptográfica. Es la diferencia entre "el vendedor era un productor
  certificado con N kWh generados" (verificable) y "estos kWh salieron de ese panel" (no verificable
  con un ERC-20).
