# TP Final Blockchain: Plataforma Descentralizada de Servicios y Energía Comunitaria

> **Estado actual:** DApp funcional desplegada en **Sepolia Testnet**. Los ocho contratos del ecosistema están escritos y desplegados, y el frontend cubre los seis módulos (Energía, Propuestas y Votación, Certificados, Comprar CCREDIT, Servicios Barriales y Espacios y Herramientas Comunes) más el panel de Inspector, que solo se muestra a las wallets con `INSPECTOR_ROLE`. Las secciones 10 a 14 detallan direcciones, despliegue, alcance real y deuda técnica.

## 1. Visión General del Proyecto

El proyecto consiste en un **Ecosistema Descentralizado de Servicios e Intercambio Barrial (DApp Comunitaria)**. Evoluciona más allá de un mercado solar para permitir la gestión, trazabilidad y gobernanza colaborativa no solo de energía limpia producida localmente (micro-red), sino también de bienes, servicios sostenibles y trabajo comunitario entre los residentes de un barrio o edificio.

El sistema funciona de forma autónoma eliminando administradores centrales e integrando:

* **Autenticación y Operación Web3:** Inicio de sesión y firma de transacciones exclusivamente mediante **MetaMask**. La identidad del vecino es su dirección pública (`0x...`) y sus roles *on-chain*; la verificación de permisos se resuelve en el contrato `CommunityAccessManager`, no en un backend.
* **Ecosistema Multi-Token:** Integración de tokens fungibles (ERC-20) y no fungibles (ERC-721 / ERC-1155) para representar energía, créditos de tiempo, certificados de impacto y herramientas compartidas.
* **Generación Solar Simulada On-Chain:** Un contrato generador (`SolarGenerationMock`) acuña los $kWh$ en función del tiempo transcurrido, con tiempo acelerado para la demo. Ningún vecino puede acuñar energía a voluntad.
* **Mercado P2P de Excedentes:** Venta de $kWh$ entre vecinos a cambio de CCREDIT, con los tokens retenidos en custodia por el contrato `EnergyMarket`.
* **Banco de Tiempo y Servicios Barriales:** Intercambio P2P de habilidades, reparaciones y tareas de mantenimiento del barrio mediante créditos utilitarios, con **custodia (escrow) y doble confirmación**.
* **Biblioteca de Recursos Compartidos (`SharedAssetNFT`):** Registro y **reserva por turnos (slots)** de herramientas, baterías comunitarias y espacios comunes (ERC-1155).
* **Gobernanza Democrática y Equitativa (DAO):** Toma de decisiones basada en el principio **1 Miembro = 1 Voto** para evitar que los dueños de más paneles solares dominen las asambleas.
* **Módulo de Certificación Física por Código QR:** Etapa de verificación móvil para auditar hardware (medidores e inversores) en campo e identificar activos compartidos.
* **Sin Administrador Central:** El alta de inspectores, el alta de activos compartidos y cualquier otra acción privilegiada se ejecutan mediante propuestas aprobadas por el contrato `CommunityDAO`, que puede disparar llamadas arbitrarias aprobadas por la comunidad.

---

## 2. Los Tres Pilares de la Plataforma

```
                                 ┌──────────────────────────────────────────────┐
                                 │   DApp Comunitaria Barrial (Web3 + Mobile)   │
                                 └──────────────────────┬───────────────────────┘
                                                        │
         ┌──────────────────────────────────────────────┼──────────────────────────────────────────────┐
         ▼                                              ▼                                              ▼
┌──────────────────────────────────┐        ┌──────────────────────────────────┐        ┌──────────────────────────────────┐
│  1. Micro-red de Energía Clean   │        │     2. Banco de Tiempo P2P       │        │  3. Recursos y Herramientas      │
├──────────────────────────────────┤        ├──────────────────────────────────┤        ├──────────────────────────────────┤
│ • Generación Solar (kWh) simulada│        │ • Créditos de tiempo social      │        │ • Biblioteca de Herramientas     │
│ • Mercado P2P de Excedentes      │        │ • Custodia (escrow) de pagos     │        │ • Reserva de Espacios por slots  │
│ • Trazabilidad Inmutable On-Chain│        │ • Reparaciones y Mantenimiento   │        │ • Alta de activos vía DAO        │
└──────────────────────────────────┘        └──────────────────────────────────┘        └──────────────────────────────────┘
   EnergyToken · SolarGeneration-              CommunityCredit (ERC-20 +                   SharedAssetNFT (ERC-1155)
   Mock · EnergyMarket · GreenCert.            servicios + compra/venta ETH)               + CommunityDAO
```

---

## 3. Alta de Participantes y Gestión de Identidad (Onboarding Web3)

El registro en el sistema se realiza de forma auto-soberana utilizando billeteras criptográficas y verificación de roles en contratos inteligentes.

```
┌────────────────────────┐      ┌─────────────────────────┐      ┌─────────────────────────┐
│ 1. Conexión de Wallet  │ ───► │ 2. registerAsConsumer() │ ───► │ 3. Rol on-chain activo  │
│    (MetaMask / Web3)   │      │    (Identidad Única)    │      │    (Consumidor / Pro)   │
└────────────────────────┘      └─────────────────────────┘      └─────────────────────────┘
```

### 3.1. Flujo de Registro Paso a Paso

1. **Conexión Inicial:**
   El usuario conecta su billetera MetaMask a la DApp (`eth_requestAccounts`). Su dirección pública (`0x...`) actúa como su identidad digital inalterable dentro del barrio. La DApp consulta sus roles en `CommunityAccessManager` y arma la interfaz en consecuencia.

2. **Alta como Consumidor Base:**
   Mientras la wallet no tenga `CONSUMER_ROLE`, la DApp muestra únicamente la pantalla de onboarding. El vecino firma una transacción a `registerAsConsumer()` y queda registrado como **Vecino Consumidor**, obteniendo su **1 Voto Base** y acceso a los mercados de energía, servicios y reservas.

3. **Alta como Vecino Productor (Prosumidor):**
   El vecino genera desde el panel de Energía el QR de su medidor (payload JSON con `meterId` + `producer`). Un Inspector valida en campo la existencia física del hardware escaneando ese QR, y la DApp deriva el `deviceHash` y envía `certifyDevice(producer, deviceHash)`. El `QRVerificationNode` registra el dispositivo y sincroniza el `PRODUCER_ROLE`, habilitando la acuñación de `EnergyToken`.

4. **Alta y baja como Inspector Técnico:**
   El permiso de auditoría técnica se concede con `assignInspector(account)` y se retira con `revokeInspector(account)`; ambas llevan el modificador `onlyDAO`, así que solo el contrato `CommunityDAO` puede invocarlas. Desde el panel de Gobernanza **cualquier vecino registrado propone la wallet de un candidato —la propia o la de un tercero—** (`createProposalWithAction` con el calldata correspondiente), el barrio vota y, al alcanzarse el quórum, la propuesta se ejecuta con **una sola firma**. El candidato no necesita estar registrado ni firmar nada: el requisito de ser miembro recae sobre quien propone. Un inspector también puede renunciar por su cuenta con `renounceRole()`.

5. **Baja voluntaria del rol Productor:**
   El propio productor puede ejecutar `revokeDevice()` desde el panel de Energía ("Dejar de ser productor") para liberar su medidor y perder el `PRODUCER_ROLE`. Un Inspector también puede revocarlo con `CommunityAccessManager.revokeProducer(producerWallet)`, en cuyo caso la cuenta queda como consumidor; esa variante **existe on-chain pero todavía no tiene interfaz en la DApp** (se invoca desde Remix o el explorador) y, como el `verifier` del token es el nodo QR, no desactiva por sí sola la generación. Ver [docs/doc_RBAC.md](docs/doc_RBAC.md#5-limitaciones-conocidas-del-modelo-de-roles).

---

## 4. Definición de Roles y Permisos (RBAC)

El acceso a las vistas de la DApp y la ejecución de métodos en los contratos inteligentes están mediados por roles *on-chain* (`AccessControl` de OpenZeppelin) asociados a la dirección de MetaMask y centralizados en `CommunityAccessManager`.

### 4.1. Detalle de Roles

1. **Vecino Productor (`PRODUCER_ROLE`):**
   * **Perfil:** Residente con infraestructura solar propia y/o habilidades para ofrecer servicios a la comunidad.
   * **Acciones:** Reclama `EnergyToken` ($kWh$) generados por `SolarGenerationMock`, publica ofertas de energía en el mercado P2P, ofrece servicios en el Banco de Tiempo y reclama `GreenCertificate` (ERC-721) al cumplir hitos ecológicos.

2. **Vecino Consumidor (`CONSUMER_ROLE`):**
   * **Perfil:** Residente que busca abastecerse de energía limpia local, solicitar tareas/reparaciones o tomar prestadas herramientas comunitarias.
   * **Acciones:** Adquiere `EnergyToken` P2P, quema tokens al consumir, utiliza `CommunityCredit` para contratar vecinos, reserva espacios y herramientas, y participa en las votaciones del DAO.

3. **Inspector Técnico (`INSPECTOR_ROLE`):**
   * **Perfil:** Operador o técnico autorizado por la DAO para auditar hardware físico.
   * **Acciones:** Visita físicamente los hogares, escanea los códigos QR adheridos a los medidores y firma `certifyDevice()` para habilitar al prosumidor. El contrato también le permite revocar el rol con `revokeProducer()`, aunque esa acción todavía no está expuesta en el panel de Inspector de la DApp.

4. **Smart Contract DAO (Gobernanza Automatizada - Sin Admin Central):**
   * **Perfil:** El propio protocolo actuando como entidad ejecutora autónoma.
   * **Acciones:** No existe un usuario o entidad `Admin` con `DEFAULT_ADMIN_ROLE`. `CommunityDAO` es la única dirección autorizada a ejecutar `assignInspector()`, `revokeInspector()`, `setQrVerifier()`, `setDaoContract()` y `SharedAssetNFT.createAsset()`.

### 4.2. Matriz de Permisos

| Rol | Método de obtención | Capacidades on-chain |
| :--- | :--- | :--- |
| **Consumidor** | Auto-registro público (`registerAsConsumer()`) | Comprar energía P2P, quemar kWh, publicar/contratar servicios, reservar activos, crear propuestas y emitir **1 Voto** |
| **Productor** | `certifyDevice()` firmado por un Inspector | Todo lo anterior + `claimEnergy()` en el generador y publicar ofertas de venta en `EnergyMarket` |
| **Inspector** | `assignInspector()` ejecutado por la DAO; baja por `revokeInspector()` o renuncia propia | Certificar productores en campo mediante QR (`certifyDevice`) y revocarlos con `revokeProducer()` (sin UI, solo on-chain) |
| **CommunityDAO** | Implementación del protocolo | Asignar y revocar inspectores, fijar el verificador QR, crear activos compartidos y ejecutar cualquier acción aprobada por votación |

---

## 5. Ecosistema Multi-Token

El sistema implementa cuatro contratos de activos bajo estándares de OpenZeppelin:

| Token / Activo | Estándar | Función en la Comunidad |
| :--- | :--- | :--- |
| **`EnergyToken` ($kWh$)** | ERC-20 (0 decimales) | Representa kilovatios-hora inyectados a la red. **Solo el contrato generador puede acuñarlo**, y únicamente a favor de productores certificados. Se quema (*burn*) al consumirse. |
| **`CommunityCredit` ($CCREDIT$)** | ERC-20 | Moneda utilitaria del Banco de Tiempo. El mismo contrato implementa la publicación, contratación y custodia de los servicios barriales. |
| **`GreenCertificate`** | ERC-721 (NFT) | Certificado **soulbound** que acredita hitos de generación limpia, con la traza de generación almacenada on-chain: kWh del tramo, ventana *desde / hasta*, acumulado al emitir y generador de origen. |
| **`SharedAssetNFT`** | ERC-1155 | Registra los recursos físicos comunitarios y administra sus reservas por turnos. |

### 5.1. Generación y ciclo de vida del `EnergyToken`

La energía no se acuña libremente: el flujo es **"reclamar energía generada"**, no "mintear".

* `EnergyToken.mint(to, amount)` solo acepta llamadas del contrato fijado con `setGenerator()` y exige que el destinatario esté certificado según el `verifier` vigente. El generador es reemplazable por el `owner` (y por la DAO cuando tome el ownership), igual que el `verifier`: emite `GeneratorUpdated(anterior, nuevo)` tanto en el alta (con `anterior = 0x0`) como en cada reemplazo, de modo que la cadena de eventos deja ver qué contrato acuñó en cada tramo.
* `SolarGenerationMock` (en `contracts/mocks/`) es ese generador. Parámetros de la simulación:

| Parámetro | Valor |
| :--- | :--- |
| Generación | 5 kWh por hora simulada, igual para todos los productores |
| Aceleración | 1 hora simulada = 60 s reales (1 kWh cada 12 s) |
| Tope de acumulación | 24 h simuladas (1440 s ≈ 120 kWh por reclamo) |
| Curva día/noche | No: generación constante |

* El **primer** `claimEnergy()` solo inicia el reloj del productor (`ClockStarted`) y no acuña nada. Los reclamos siguientes acuñan los kWh enteros acumulados y conservan el resto de tiempo que no alcanzó para un kWh completo.
* `pendingEnergy(address)` permite al dashboard mostrar los kWh disponibles antes de firmar.
* **Registro de lo generado (trazabilidad):** cada reclamo emite `EnergyDripped(producer, amount, periodStart, periodEnd, totalDripped)` y guarda on-chain el acumulado (`totalDripped`), la cantidad de tramos (`dripCount`), el fin de la última ventana (`lastDripAt`) y el inicio del reloj (`clockStart`). Al cruzar cada múltiplo de `KWH_PER_MILESTONE` (100 kWh) el generador registra el hito con `MilestoneReached`, fechado en el **instante real de generación** (reconstruido con la tasa constante de la simulación), no en el momento del reclamo. `generationSummary(address)` devuelve todo junto para el dashboard. Detalle completo en [docs/CAMBIOS_DRIPPING_CERTIFICADOS.md](docs/CAMBIOS_DRIPPING_CERTIFICADOS.md).
* El consumo se modela quemando tokens (`ERC20Burnable`) desde el panel de energía.

### 5.2. Mercado P2P de energía (`EnergyMarket`)

* El vendedor aprueba al mercado y publica una oferta con `createListing(amount, pricePerKwh)`; los kWh quedan **en custodia del contrato**.
* El comprador aprueba al mercado por `amount * pricePerKwh` CCREDIT y ejecuta `buy(id, amount)`: recibe los tokens y el pago en CCREDIT se transfiere directamente al vendedor en la misma transacción (protegida con `ReentrancyGuard`).
* El vendedor puede retirar el remanente con `cancelListing(id)`. Las ofertas admiten compras parciales: la DApp valida que la cantidad sea un entero entre 1 y los kWh que le quedan a la oferta, y vuelve a leer la oferta on-chain justo antes de comprar por si otro vecino la vació mientras tanto.
* **Trazabilidad on-chain:** cada compra queda registrada como un `Trade` (`listingId`, vendedor, comprador, kWh, precio congelado, CCREDIT pagados y `timestamp`), indexado por comprador, por vendedor y por oferta. La `Listing` guarda además `status` (`Active` / `Sold` / `Cancelled`), `initialAmount`, `createdAt`, `closedAt` y la **procedencia** de la energía (`sellerCertified`, `generatorAtList`, `sellerGeneratedAtList`). `marketSummary(address)` devuelve los acumulados para el dashboard y `listingTrace(id)` la traza de una oferta. Igual que en el certificado verde, la traza vive en el **storage**, no en los eventos. Detalle completo en [docs/CAMBIOS_TRAZABILIDAD_MERCADO.md](docs/CAMBIOS_TRAZABILIDAD_MERCADO.md).

### 5.3. Banco de Tiempo con custodia (`CommunityCredit`)

El contrato implementa una máquina de estados de cinco posiciones con escrow y doble confirmación:

```
   publishService()        hireService()        markServiceCompleted-        confirmServiceCompletion-
        │                  (escrow CCREDIT)      ByProvider()                 ByClient()  (libera fondos)
        ▼                        ▼                     ▼                             ▼
   [0 Available] ──────► [1 InProgress] ──────► [2 PendingClientConf.] ──────► [3 Completed]
        │                        │                     │
        │ cancelService()        └──── refundServiceByClient() ────┐
        ▼                                                          ▼
   [4 Cancelled]  ◄─────────────────────────────────────── [4 Cancelled / reembolsado]
```

* Los `CCREDIT` quedan retenidos por el propio contrato mientras el servicio está en curso.
* El proveedor no puede cobrar por su cuenta: necesita que el cliente confirme.
* El cliente puede pedir el reembolso mientras los fondos sigan en custodia.
* Los vecinos registrados como consumidores pueden comprar CCREDIT en la pestaña **Comprar CCREDIT** de la DApp: `buyTokens()` convierte ETH a una tasa fija de **1 ETH = 10.000 CCREDIT**, sujeta al tope de supply (`maxSupply`) del contrato. Antes de habilitar el botón, la DApp valida la red, el bytecode de la dirección configurada, el nombre, el símbolo, los decimales, la tasa y que el `AccessManager` referenciado sea el correcto.
* El contrato implementa además la operación inversa, `sellTokens(amount)` (también `onlyConsumer`): quema los CCREDIT y devuelve ETH a la misma tasa desde la reserva que acumuló el contrato con las compras. **Todavía no tiene interfaz en la DApp**: se invoca desde Remix o el explorador.
* La DApp muestra el historial filtrable por alcance (mis servicios / todo el barrio), rol (proveedor / cliente) y estado.
* El saldo de CCREDIT se refresca en paralelo en las pestañas **Comprar CCREDIT** y **Servicios Barriales** después de cada compra o canje.

### 5.4. Funcionamiento del `SharedAssetNFT` (ERC-1155)

El contrato gestiona el **registro y el acceso por turnos** a los recursos físicos comunitarios:

* **Tokenización de Recursos:** Cada `assetId` representa un activo específico (herramientas, salón de usos múltiples). Al crearlo se acuña un token al address de `CommunityDAO` como registro de propiedad comunitaria.
* **Alta solo por la DAO:** `createAsset()` lleva el modificador `onlyDAO`; el alta se propone desde la DApp con `createProposalWithAction()` y se ejecuta cuando la propuesta alcanza el quórum.
* **Reservas por slots:** el tiempo se divide en intervalos de `slotDuration` (1 minuto para la demo, 1 hora o 1 día). Un vecino con `CONSUMER_ROLE` reserva con `reserve(assetId, slotId)` o `reserveByHash(deviceHash, slotId)`.
* **Reglas vigentes:** el slot debe ser futuro, no puede comenzar más allá de `MAX_ADVANCE` (30 días), un slot ocupado no se puede volver a reservar y cada vecino mantiene como máximo **2 reservas activas por activo**. Las reservas vencidas se liberan automáticamente al reservar de nuevo.
* **Cancelar y completar:** `cancelReservation()` antes de que empiece el slot y `completeReservation()` durante el slot, que libera el cupo sin reabrir el turno.
* **Historial de reservas:** cada reserva queda registrada en el storage (`ReservationRecord` con estado y fechas de creación y cierre), incluso las canceladas. La pestaña muestra una tabla con filtros por alcance (mis reservas / historial completo), estado, activo y rango de fechas. Detalle en [docs/CAMBIOS_HISTORIAL_RESERVAS.md](docs/CAMBIOS_HISTORIAL_RESERVAS.md).
* **No transferible:** los activos de tipo `OPEN` no pueden transferirse entre vecinos; solo se permiten el *mint* inicial al DAO y el *burn*.
* **Modalidad `INVESTMENT` (no habilitada):** la estructura ya reserva campos para supply de fracciones, precio, tope por wallet y fecha límite de venta, pero `createAsset` revierte para ese tipo. La propiedad fraccionada y el reparto de dividendos quedan fuera de esta versión.

### 5.5. Usos del `GreenCertificate` (ERC-721)

El NFT `GreenCertificate` se obtiene cuando un productor certificado completa un hito de generación limpia (**1 certificado cada 100 kWh goteados por el generador**). El productor reclama cada certificado desde la DApp con un botón; el contrato valida el registro del generador (`SolarGenerationMock.milestonesReached`) y permite reclamar un certificado por transacción. Cada certificado habilita un canje único por **100 CCREDIT**: `CommunityCredit` verifica la propiedad del NFT y acuña el bono al titular.

Lo que distingue a este certificado es que **lleva adentro la traza de la energía que acredita**: productor, número de hito, kWh acumulados, kWh del tramo, ventana de generación (`periodStart` / `periodEnd`), acumulado al momento del mint y dirección del generador de origen. Se leen con `certificates(tokenId)` o `certificateTrace(tokenId)` desde cualquier explorador. Como el hito se mide sobre energía **goteada y liquidada**, comprar kWh en el mercado no adelanta un certificado, y venderlos o quemarlos no lo retrasa.

El panel de Certificados muestra la generación acumulada, los tramos reclamados, los hitos disponibles, la galería de NFTs con su traza y el estado del bono canjeable por cada certificado.

---

## 6. Gobernanza Democrática y Votación Equitativa

Para garantizar una democracia barrial real y evitar que los propietarios con mayor capital o más paneles solares dominen las asambleas, se aplica una regla estricta:

### 6.1. Regla "1 Miembro = 1 Voto Base"
* La identidad en la DApp se valida asociando cada wallet verificada a un vecino/hogar único.
* Todos los vecinos con `CONSUMER_ROLE` tienen **exactamente 1 Voto Base** de igual peso (`mapping(address => bool) hasVoted`).
* Los tokens poseídos (`EnergyToken` o `CommunityCredit`) **no otorgan más poder de voto**, garantizando que las decisiones se tomen por consenso social y no por capital.

### 6.2. Parámetros y ciclo de vida de una propuesta

| Parámetro | Valor en el contrato |
| :--- | :--- |
| `VOTING_DURATION` | 2 minutos (acelerado para la demo) |
| `MIN_QUORUM` | 2 votos |
| Modelo de voto | Solo votos a favor; la propuesta prospera **apenas alcanza el quórum**, sin esperar el cierre |
| Estados (`getState`) | `Active` · `Succeeded` · `Defeated` · `Executed` · `Canceled` |

1. **Propuesta:** Cualquier vecino registrado puede presentar un proyecto con `createProposal(description)` o, si debe disparar una acción on-chain, con `createProposalWithAction(description, target, value, data)`.
2. **Votación:** Cada miembro emite su voto único desde la DApp, que muestra una cuenta regresiva sincronizada con el *timestamp* del último bloque.
3. **Aprobación inmediata:** El voto que alcanza `MIN_QUORUM` emite `QuorumReached` y la propuesta pasa a `Succeeded` en el acto, aunque todavía quede tiempo de votación.
4. **Cancelación:** El autor puede cancelar su propia propuesta mientras la votación siga abierta **y no haya alcanzado el quórum**: una vez aprobada por la comunidad, ya no puede retirarla.
5. **Ejecución:** Alcanzado el quórum, cualquiera puede llamar `executeProposal(id)` con una sola firma; el contrato ejecuta `target.call{value}(data)` y propaga el *revert* del destino si la llamada falla. Así se dan de alta activos compartidos o inspectores sin intervención humana privilegiada.

### 6.2.1. Panel de propuestas

La pestaña de Gobernanza muestra por defecto las propuestas **en curso** (en votación y
aprobadas) y permite filtrar el historial por estado (`En votación`, `Listas para ejecutar`,
`Ejecutadas`, `Rechazadas`, `Canceladas`, `Todas`) y acotarlo a **las propuestas propias**.
El panel relee los estados on-chain de forma periódica: cuando otro vecino emite el voto que
da el quórum, el botón de ejecución aparece sin recargar la página.

El alta y la baja de inspectores se proponen desde el mismo panel con el formulario
*"Inspectores Técnicos"*, que codifica `assignInspector(address)` o `revokeInspector(address)`
contra el `CommunityAccessManager` según la acción elegida. La DApp decodifica el calldata de
cada propuesta y lo muestra en la tarjeta (`assignInspector(0x...)`), para que nadie vote a ciegas.

### 6.3. Presupuesto Participativo

El mecanismo de propuesta con acción es el que habilita el presupuesto participativo (ej.: *"Comprar un cortacésped eléctrico compartido"*). El circuito de votación y ejecución está implementado; la **custodia de fondos del tesoro todavía no**: `CommunityDAO` no expone una función `receive()`, por lo que hoy ejecuta acciones con `value = 0`. Ver la sección 14.

---

## 7. Módulo de Verificación Móvil por Código QR

El código QR conecta los activos físicos con la blockchain mediante la cámara de los dispositivos móviles:

```
    [ Dispositivo Físico ]
 (Medidor / Herramienta / Batería)
            │
            │ QR con payload JSON versionado (type, version, meterId, producer)
            ▼
  [ App Móvil (Cámara Inspector / Vecino) ]
            │
            │ La DApp deriva deviceHash = keccak256(producer, meterId)
            │ y firma con MetaMask Mobile
            ▼
[ Smart Contract: QRVerificationNode ]
            │
            │ Registra deviceHash y sincroniza PRODUCER_ROLE en el AccessManager
            ▼
  [ Habilitado para generar kWh ]
```

### 7.1. Casos de Uso QR

| Caso de uso | Estado | Detalle |
| :--- | :--- | :--- |
| **Auditoría de medidores/inversores** | Implementado | El Inspector escanea el QR y firma `certifyDevice(producer, deviceHash)`. El contrato almacena **solo el hash**, nunca el identificador original. Un productor = un dispositivo. |
| **Generación del QR del medidor** | Implementado | El vecino no certificado genera su propio QR desde el panel de Energía (`qrcodejs`). |
| **Identificación de activos compartidos** | Implementado (parcial) | Cada activo expone un QR con red, contrato, `assetId` y `deviceHash`. Escanearlo **selecciona y resalta** la tarjeta del activo; la reserva sigue requiriendo elegir un slot y firmar `reserve()`. No registra el retiro ni la devolución on-chain. |

### 7.2. Flujo móvil actual

El inspector abre la DApp desde el navegador interno de MetaMask Mobile. La DApp solicita acceso a la cámara mediante `html5-qrcode`, lee el payload, deriva el `deviceHash` y envía `certifyDevice` usando el proveedor inyectado por MetaMask. La transacción se confirma en MetaMask. **El sitio debe servirse mediante HTTPS** (contexto seguro) para que el navegador permita utilizar la cámara; como alternativa, el payload completo puede pegarse a mano en el formulario del Inspector.

---

## 8. Diagrama de Arquitectura de Smart Contracts

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                    FRONTEND DAPP (HTML + JavaScript ES Modules)              │
│   index.html · main.js · wallet.js · transactions.js · contracts.js          │
│                                                                              │
│ ┌──────────────────────────────────────────────────────────────────────────┐ │
│ │  Pestañas (index.html) y su módulo:                                      │ │
│ │   Energía (energy.js) · Propuestas y Votación (dao.js)                   │ │
│ │   Certificados (certificates.js) · Comprar CCREDIT (credits.js)          │ │
│ │   Servicios Barriales (services.js) · Espacios y Herramientas            │ │
│ │   (reservations.js) · Inspector (main.js, solo con INSPECTOR_ROLE)       │ │
│ └───────────────────────────────────┬──────────────────────────────────────┘ │
│                                     │                                        │
│ ┌───────────────────────────────────┴─────────────────────────────────────┐  │
│ │   Auth y RBAC: MetaMask (eth_requestAccounts) + roles.js + qr.js        │  │
│ │   UX transaccional unificada: transactions.js (modal + Etherscan)       │  │
│ └────────────────────────────────────┬────────────────────────────────────┘  │
└──────────────────────────────────────┼───────────────────────────────────────┘
                                       │ Ethers.js v6 (BrowserProvider / Signer)
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                      BLOCKCHAIN / SMART CONTRACTS (Sepolia)                  │
│                                                                              │
│                        ┌────────────────────────────┐                        │
│                        │  CommunityAccessManager    │ ◄── onlyDAO            │
│                        │  CONSUMER/PRODUCER/INSPECT │                        │
│                        └──────┬──────────────┬──────┘                        │
│                 isCertified() │              │ hasRole()                     │
│   ┌──────────────────┐        │              │        ┌───────────────────┐  │
│   │ QRVerificationN. ├────────┘              └────────┤   CommunityDAO    │  │
│   │ (IVerifier)      │                                │ 1 miembro=1 voto  │  │
│   └────────┬─────────┘                                └─────────┬─────────┘  │
│            │ verifier                            createAsset()  │ onlyDAO    │
│   ┌────────┴─────────┐   mint()   ┌────────────────────┐   ┌────┴─────────┐  │
│   │   EnergyToken    │ ◄───────── │ SolarGenerationMock│   │SharedAssetNFT│  │
│   │  ERC-20 (0 dec)  │            │ drip + hitos       │   │   ERC-1155   │  │
│   └────────┬─────────┘            └─────────┬──────────┘   └──────────────┘  │
│            │ escrow kWh ↔ CCREDIT           │ hitos + ventana generada       │
│   ┌────────┴─────────┐   ┌──────────────────┴─────┐   ┌────────────────────┐ │
│   │   EnergyMarket   │   │    GreenCertificate    │◄──│  CommunityCredit   │ │
│   │  (P2P + escrow)  │   │   ERC-721 soulbound    │   │ ERC-20 + servicios │ │
│   └──────────────────┘   └────────────────────────┘   └────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## 9. Stack Tecnológico

* **Smart Contracts:** Solidity v0.8.20 / v0.8.24, OpenZeppelin Contracts (`ERC20`, `ERC20Burnable`, `ERC721Enumerable`, `ERC1155`, `ERC1155Holder`, `AccessControl`, `Ownable`, `ReentrancyGuard`).
* **Entorno de compilación y deploy:** Remix IDE.
* **Red Blockchain:** Sepolia Testnet (`chainId` 11155111).
* **Frontend:** HTML + CSS + JavaScript con **ES Modules nativos**, sin framework ni paso de build. La UI se organiza en pestañas: Energía, Propuestas y Votación, Certificados, Comprar CCREDIT, Servicios Barriales, Espacios y Herramientas Comunes y, solo para inspectores, Inspector.
* **Librerías Web3:** Ethers.js v6.7.0 (vía CDN).
* **QR:** `html5-qrcode` 2.3.8 para la lectura con cámara y `qrcodejs` 1.0.0 para la generación.
* **Explorador:** enlaces automáticos a Sepolia Etherscan para cada transacción y para los contratos involucrados en cada sección.

---

## 10. Estructura del Repositorio

```
.
├── contracts/
│   ├── CommunityAccessManager.sol   # RBAC on-chain (AccessControl), alta/baja de inspectores por DAO y puente con el nodo QR
│   ├── CommunityDAO.sol             # Propuestas, voto 1:1, ejecución de acciones arbitrarias
│   ├── CommunityCredit.sol          # ERC-20 + Banco de Tiempo con escrow
│   ├── EnergyToken.sol              # ERC-20 de kWh, 0 decimales, mint restringido al generador
│   ├── EnergyMarket.sol             # Mercado P2P kWh ↔ CCREDIT con custodia e historial de operaciones
│   ├── GreenCertificate.sol         # ERC-721 de hitos ecológicos
│   ├── QRVerificationNode.sol       # Certificación de dispositivos por deviceHash
│   ├── SharedAssetNFT.sol           # ERC-1155 de activos comunitarios y reservas por slots
│   ├── interfaces/IVerifier.sol     # isCertified(address)
│   └── mocks/
│       ├── MockVerifier.sol         # Solo desarrollo: setCertified() sin control de acceso
│       └── SolarGenerationMock.sol  # Generación solar simulada (único minter del token)
├── frontend/
│   ├── index.html                   # Layout, pestañas, modal de transacciones y estilos
│   ├── main.js                      # Bootstrap, roles, pestañas y escáner QR del inspector
│   ├── wallet.js                    # Conexión/desconexión MetaMask
│   ├── contracts.js                 # Direcciones, ABIs y mapeo de contratos por sección
│   ├── transactions.js              # Modal de confirmación, errores traducidos y link a Etherscan
│   └── modules/
│       ├── roles.js                 # Lectura de roles, registro y certificación/revocación
│       ├── energy.js                # Dashboard, generación, venta, compra, quema e historial filtrable del mercado
│       ├── dao.js                   # Propuestas, voto, filtros, alta de inspectores y ejecución
│       ├── certificates.js          # Hitos de 100 kWh, galería de NFTs con traza y canje del bono
│       ├── credits.js               # Compra de CCREDIT con ETH y validación del contrato
│       ├── services.js              # Banco de Tiempo: publicar, contratar, custodia e historial
│       ├── reservations.js          # Activos, slots, QR de activos y propuesta de alta
│       ├── qr.js                    # Payload del QR del medidor y derivación del deviceHash
│       └── contractLinks.js         # Pie de "contratos involucrados" por sección
└── docs/
    ├── doc_RBAC.md                  # Decisiones de diseño de roles y SSI
    ├── CAMBIOS_QR.md                # Alcance y flujo de la certificación por QR
    ├── CAMBIOS_GENERACION_SIMULADA.md # Generador simulado, deuda técnica y pendientes
    ├── CAMBIOS_DAO.md               # Ejecución por quórum, inspectores por votación y redeploy
    ├── CAMBIOS_CCREDIT.md           # Compra/venta de CCREDIT y bono por certificado
    ├── CAMBIOS_DRIPPING_CERTIFICADOS.md # Dripping trazable y GreenCertificate contra el generador
    ├── CAMBIOS_TRAZABILIDAD_MERCADO.md  # Historial de operaciones y procedencia en EnergyMarket
    └── DEPLOY_SHARED_ASSET.md       # Orden de deploy y alta de activos vía DAO
```

---

## 11. Despliegue en Sepolia

Direcciones vigentes, configuradas en [frontend/contracts.js](frontend/contracts.js):

| Contrato | Dirección |
| :--- | :--- |
| `AccessManager` | `0x9695B4A2AE66B5453d8280DCf3FFfd1175F5D035` |
| `CommunityDAO` | `0x3C8e801C881CB910B702B05955022817B5FF2318` |
| `QRVerificationNode` | `0x5e428f3195198Cb50D60A94e1798f4261c875370` |
| `EnergyToken` | `0xC2614864B7D921CBefD07920a9Fcda25f84119Ca` |
| `SolarGenerator` (`SolarGenerationMock`) | `0xE756600d72860263f253f80E9af777E4C1a46d95` |
| `EnergyMarket` | `0x02Da0e7bA033E5E6Ba427789D6980f3b93bfBd0d` |
| `GreenCertificate` | `0x667FD8fb0d4B4a59D051bC38EE26913E3211353B` |
| `CommunityCredit` | `0xF96dBE20f9523f88AC4A0556136E9F40871b3727` |
| `SharedAssetNFT` | `0x1FAef542473B2caee230ef20ac261F9ecBE4612C` |
| `MockVerifier` *(solo desarrollo)* | `0x7cA6355300dc52b8E05C62970a3f302d2d38cB7E` |

> **Sincronización de direcciones:** `frontend/contracts.js` es el **único** lugar a tocar después de cada deploy; esta tabla lo refleja. Antes de usar un despliegue conviene correr el checklist de §11.2: `QRVerificationNode.accessManager`, `SharedAssetNFT.communityDAO` y `SharedAssetNFT.accessManager` son `immutable`, así que el redeploy de una dependencia se propaga en cascada.

> **Qué sobrevive a un redeploy parcial:** `AccessManager`, `QRVerificationNode`, `CommunityDAO` y `SharedAssetNFT` guardan el estado social del barrio —roles, inspectores, productores certificados, propuestas y activos compartidos—, así que mientras no se los toque todo eso se conserva. Se pierde, en cambio, lo que vive en los contratos de energía y créditos: balances de kWh y CCREDIT, servicios publicados, certificados emitidos y las ofertas abiertas del mercado anterior (esos kWh quedan en escrow en la dirección vieja y son del token viejo, así que ya no valen en la dApp). El procedimiento de migración de roles y dispositivos está en [docs/CAMBIOS_DAO.md](docs/CAMBIOS_DAO.md#5-redeploy-y-migración).

> **Cambios futuros sin cascada:** `EnergyToken.setGenerator()` y `CommunityCredit.setGreenCertificate()` son reemplazables por el `owner` (o por la DAO cuando tome el ownership), así que cambiar el generador o el certificado ya no obliga a redeployar el token ni el CCREDIT. `EnergyMarket`, en cambio, guarda `energyToken` y `paymentToken` como `immutable`: si cambia alguno de los dos, hay que desplegarlo de nuevo.

### 11.1. Orden de despliegue desde cero

Existe una dependencia circular de configuración: el AccessManager recibe la dirección de la DAO en su constructor y la DAO recibe la del AccessManager. Se resuelve con un bootstrap: la wallet del deployer actúa como **DAO provisoria** y cede la gobernanza al final.

El orden aprovecha esa ventana para dejar hechos los dos seteos `onlyDAO` que hacen falta el día cero. **Si se cede la gobernanza antes, cada uno de ellos pasa a requerir una propuesta votada**, y votar necesita dos wallets registradas: el despliegue se traba en un problema del huevo y la gallina.

#### Fase A — Gobernanza (con la wallet del deployer como DAO provisoria)

| # | Acción | Quién la ejecuta |
| :-- | :--- | :--- |
| 1 | `CommunityAccessManager(walletDeployer)` — la wallet del deployer queda como `daoContract` provisorio | deployer |
| 2 | `CommunityDAO(accessManager)` | deployer |
| 3 | `QRVerificationNode(accessManager)` — solo depende del AccessManager, por eso va acá y no después | deployer |
| 4 | `CommunityAccessManager.setQrVerifier(qrNode)` — `onlyDAO`, **sin propuesta** porque la DAO todavía es la wallet provisoria | wallet provisoria |
| 5 | `CommunityAccessManager.assignInspector(inspector)` — `onlyDAO`. Es la **única oportunidad** de tener un inspector sin votación; después solo por propuesta | wallet provisoria |
| 6 | `CommunityAccessManager.setDaoContract(communityDAO)` — **último acto** de la wallet provisoria: a partir de acá pierde todos los permisos y lo `onlyDAO` se vota | wallet provisoria |

#### Fase B — Energía, créditos y activos

Ninguno de estos pasos es `onlyDAO`. El `owner` de `EnergyToken`, `CommunityCredit` y `GreenCertificate` queda en la wallet que despliega.

| # | Acción | Detalle |
| :-- | :--- | :--- |
| 7 | `EnergyToken(qrNode)` | El parámetro es el **verificador**. `MockVerifier` sirve para desarrollo, pero su `setCertified()` no tiene control de acceso: cualquiera se certifica solo |
| 8 | `SolarGenerationMock(energyToken)` | |
| 9 | `EnergyToken.setGenerator(solarGenerationMock)` | `onlyOwner`. Sin esto el token no puede acuñar: `mint()` exige `msg.sender == generator` |
| 10 | `GreenCertificate(solarGenerationMock)` | Único parámetro: el certificado depende del **generador**, no del token, porque de ahí saca los hitos y la ventana de generación. El `owner` se fija en `msg.sender` (`Ownable(msg.sender)`), no se pasa por constructor |
| 11 | `CommunityCredit(initialSupply, maxSupply, accessManager, greenCertificate)` | ⚠️ Los dos supplies van **en tokens enteros**: el constructor los multiplica por `10 ** 18`. Pasar `1000` da un tope de 1000 CCREDIT; pasar `1000 * 10**18` da un tope de 10³⁶ |
| 12 | `EnergyMarket(energyToken, communityCredit)` | El segundo parámetro es el medio de pago: el precio de las ofertas se expresa en CCREDIT |
| 13 | `SharedAssetNFT(communityDAO, accessManager)` | La DAO **definitiva**, no la provisoria: es quien puede crear activos y quien recibe el token de propiedad comunitaria |

#### Fase C — Frontend

14. Actualizar `ADDRESSES` en [frontend/contracts.js](frontend/contracts.js) con las nuevas direcciones (el historial de reservas se lee del storage de `SharedAssetNFT`, ya no de eventos, así que no hace falta un bloque de inicio). Verificar también que `CONFIG.chainId` corresponda a la red usada.

#### Fase D — Pendiente de gobernanza

15. `transferOwnership(communityDAO)` en `EnergyToken` y `CommunityCredit`. **Todavía no se hizo**: hasta entonces el deployer puede cambiar el `verifier`, el `generator` y el `greenCertificate`, y acuñar CCREDIT hasta el tope (ver §14). Requisito previo: tener la gobernanza probada, porque después cada uno de esos cambios pasa a necesitar una propuesta aprobada.
16. Alta de los activos compartidos, que ya va por propuesta con calldata: ver [docs/DEPLOY_SHARED_ASSET.md](docs/DEPLOY_SHARED_ASSET.md#crear-un-activo-mediante-la-dao).

### 11.2. Checklist de verificación post-deploy

Todas son lecturas gratuitas desde Remix o el explorador. Si alguna no coincide, la dApp falla de maneras poco obvias (por ejemplo: el botón de reclamar energía revierte con `Only generator`, o la compra de CCREDIT queda bloqueada).

| Lectura | Debe devolver |
| :--- | :--- |
| `accessManager.daoContract()` | `CommunityDAO` (**no** la wallet del deployer) |
| `accessManager.qrVerifier()` | `QRVerificationNode` |
| `accessManager.hasRole(INSPECTOR_ROLE, inspector)` | `true` para el inspector del paso 5 |
| `qrNode.accessManager()` | `CommunityAccessManager` |
| `energyToken.verifier()` | `QRVerificationNode` |
| `energyToken.generator()` | `SolarGenerationMock` |
| `solarGenerationMock.energyToken()` | `EnergyToken` |
| `greenCertificate.solarGenerator()` | `SolarGenerationMock` |
| `greenCertificate.KWH_PER_CERTIFICATE()` | `100` (lo delega en el generador: si da `0`, apunta a una dirección equivocada) |
| `communityCredit.accessManager()` | `CommunityAccessManager` |
| `communityCredit.greenCertificate()` | `GreenCertificate` |
| `communityCredit.maxSupply()` | El tope elegido **ya multiplicado por `10 ** 18`** |
| `energyMarket.energyToken()` | `EnergyToken` |
| `energyMarket.paymentToken()` | `CommunityCredit` |
| `sharedAssetNFT.communityDAO()` | `CommunityDAO` |
| `sharedAssetNFT.accessManager()` | `CommunityAccessManager` |

Prueba de humo, en este orden: registrar dos wallets con **Registrarse como Vecino Consumidor** → el inspector certifica un medidor con el QR del panel de Energía → el productor aprieta **Iniciar generación**, espera unos segundos y **Reclamar energía** (si acuña, la cadena token ↔ generador ↔ verificador está bien enlazada) → crear una propuesta, votarla con las dos wallets y ejecutarla (si ejecuta, la DAO tiene los permisos que corresponden).

El detalle completo del despliegue de `SharedAssetNFT` y del generador simulado está en [docs/DEPLOY_SHARED_ASSET.md](docs/DEPLOY_SHARED_ASSET.md) y [docs/CAMBIOS_GENERACION_SIMULADA.md](docs/CAMBIOS_GENERACION_SIMULADA.md).

---

## 12. Cómo Ejecutar la DApp

**Requisitos:** MetaMask (escritorio o móvil), la red **Sepolia** seleccionada y ETH de testnet para gas.

1. Servir la carpeta `frontend/` con cualquier servidor estático; el código usa ES Modules, así que **no funciona abriendo `index.html` con `file://`**.

   ```bash
   cd frontend && python3 -m http.server 8000
   ```

2. Abrir `http://localhost:8000` y pulsar **Conectar MetaMask**.
3. Registrarse con **Registrarse como Vecino Consumidor** para habilitar las pestañas.
4. Para probar el módulo QR con la cámara (escritorio o MetaMask Mobile), la página debe servirse por **HTTPS**: el escáner exige un contexto seguro. En caso contrario, el payload del QR se puede pegar manualmente en el formulario del Inspector.
5. Para ejercitar la gobernanza hacen falta **al menos dos wallets registradas** (el quórum mínimo es de 2 votos).

Antes de firmar, cada operación muestra un modal con el contrato, la acción y los parámetros; la DApp valida que MetaMask esté en Sepolia y, al confirmarse, ofrece el enlace a Etherscan.

---

## 13. Estado de Implementación

### 13.1. Implementado y desplegado

- [x] RBAC on-chain completo con auto-registro de consumidores y roles sincronizados con la DApp.
- [x] Generación solar simulada, acuñación restringida al generador y quema de kWh al consumir.
- [x] Mercado P2P de energía con custodia, compras parciales y cancelación.
- [x] Trazabilidad del mercado: cada compra registrada on-chain (comprador, kWh, precio, total y fecha), estado real de cada oferta (`Active` / `Sold` / `Cancelled`), procedencia de la energía e historial filtrable por alcance, rol, estado y rango de fechas.
- [x] Certificación de medidores por QR, con generación del QR, escaneo con cámara y revocación.
- [x] DAO con 1 miembro = 1 voto, cuenta regresiva, cancelación y ejecución de acciones arbitrarias.
- [x] Ejecución de propuestas apenas se alcanza el quórum, sin esperar el cierre de la votación.
- [x] Alta **y baja** de inspectores propuesta, votada y ejecutada desde el panel de Gobernanza (`assignInspector` / `revokeInspector`).
- [x] Filtros de propuestas por estado y por autor, con acceso al historial completo.
- [x] Banco de Tiempo con escrow, doble confirmación, reembolso e historial filtrable.
- [x] Compra de CCREDIT con ETH a tasa fija desde la pestaña **Comprar CCREDIT**, con validación previa del contrato desplegado (red, bytecode, nombre, símbolo, decimales, tasa y `AccessManager`) antes de habilitar el envío.
- [x] Canje único de cada `GreenCertificate` por 100 CCREDIT, con el estado del bono visible en el panel de Certificados.
- [x] Activos compartidos con alta vía propuesta DAO, reservas por slots, cancelación y finalización anticipada.
- [x] `GreenCertificate` con hitos cada 100 kWh goteados por el generador, traza de generación dentro del NFT (ventana *desde / hasta*, kWh del tramo y generador de origen), galería de NFTs y panel de beneficios.
- [x] UX transaccional unificada: modal de confirmación, traducción de errores del contrato y enlaces a Etherscan por sección.

### 13.2. Fuera del alcance de esta versión

- [ ] Firma SIWE (*Sign-In with Ethereum*) como capa de autenticación adicional.
- [ ] Interfaz para `CommunityCredit.sellTokens()` (venta de CCREDIT por ETH) y para la revocación de productores por parte del Inspector (`revokeProducer()`): ambas existen on-chain pero solo se pueden invocar desde Remix o el explorador.
- [ ] Modalidad `INVESTMENT` de `SharedAssetNFT`: venta de fracciones, tope por wallet y reparto de dividendos.
- [ ] Pago de reservas en `CommunityCredit`, fianzas, checkin/checkout y reporte de daños.
- [ ] Registro on-chain del préstamo y la devolución de herramientas por QR.
- [ ] Pagos P2P presenciales por escaneo entre celulares.
- [ ] Tesoro de la DAO con fondos y desembolsos en ETH.
- [ ] WalletConnect, múltiples dispositivos por productor e integración con medidores físicos.
- [ ] Suite de tests automatizados.

---

## 14. Deuda Técnica y Limitaciones Conocidas

| Tema | Implicancia | Resolución prevista |
| :--- | :--- | :--- |
| Generación simulada, no real | Los kWh no corresponden a energía física | Reemplazar el generador por lecturas firmadas de un medidor (EIP-712) u oráculo |
| Misma tasa para todos los productores | Un inspector podría certificar varias wallets propias y multiplicar la generación | Fijar la capacidad por productor al momento de certificar |
| `owner` de `EnergyToken` y `CommunityCredit` | Sigue siendo el deployer: puede cambiar el `verifier`, el `generator` o el `greenCertificate`, y acuñar `CCREDIT` hasta el tope de supply, lo que constituye un admin central de facto. `GreenCertificate` también es `Ownable`, pero hoy ninguna de sus funciones usa `onlyOwner`: el ownership queda como reserva para futuras extensiones | `transferOwnership(dao)` una vez validada la gobernanza |
| Revocación de productor por el Inspector | `revokeProducer()` quita el `PRODUCER_ROLE` en el AccessManager, pero el `verifier` del token es `QRVerificationNode`: la wallet revocada sigue pudiendo reclamar energía hasta que ejecute `revokeDevice()`. Además no hay UI para esa llamada | Que `revokeProducer()` llame al nodo QR, o unificar el `verifier` en el AccessManager |
| `periodStart` del primer certificado | Usa el inicio del reloj, que puede incluir tiempo descartado por el tope de 24 h simuladas | Aceptado: los kWh del tramo (`kwhInPeriod`) sí son exactos |
| Tesoro de la DAO | `CommunityDAO` no implementa `receive()`, por lo que no puede custodiar ETH; las acciones se ejecutan con `value = 0` | Agregar `receive()` y una política de desembolsos |
| Parámetros de la DAO acelerados | `VOTING_DURATION` de 2 minutos y quórum de 2 son valores de demo | Parametrizar por gobernanza |
| Ejecución apenas hay quórum | Una propuesta se ejecuta con el mínimo de votos aunque el resto del barrio no se haya expresado todavía | Subir el quórum o exigir un porcentaje del padrón |
| Sin evidencia documental de la votación | El resultado solo queda en los eventos `Voted` / `ProposalExecuted`: no hay un resumen publicado de quién votó qué | Publicar un acta verificable al ejecutar la propuesta |
| El candidato a inspector no consiente | `assignInspector()` otorga el rol a una wallet que nunca firmó nada; la DApp le mostrará la pestaña de Inspector a alguien que quizá no pidió serlo | Exigir una aceptación previa del candidato, o un alta en dos pasos |
| El primer inspector depende del bootstrap | Como el alta exige quórum, en una red nueva el inspector inicial debe nombrarse mientras el deployer todavía es la DAO provisoria | Aceptado: es la única ventana sin gobernanza del despliegue |
| Un hash no es cifrado | Un `meterId` corto o predecible puede descubrirse por fuerza bruta | IDs con suficiente entropía y, si hace falta, una sal secreta |
| `MockVerifier` aún listado en el frontend | Es un contrato de desarrollo cuyo `setCertified()` no tiene control de acceso: cualquiera puede darse el alta de productor si el token llegara a apuntar ahí | Quitarlo de `ADDRESSES` en la versión final |
| Tope de 24 h simuladas | La energía no reclamada tras 24 minutos reales se pierde | Aceptado para la demo |
| La procedencia de la energía es una heurística | `EnergyToken` es fungible: el mercado registra que el vendedor era productor certificado al publicar y cuánto llevaba generado, pero no puede probar que *esos* kWh salieron de *ese* panel | Energía no fungible (ERC-721/1155 por lote) si se necesita procedencia estricta |
| Gas de cada compra en el mercado | `buy()` escribe un `Trade` y hace tres `push` a arrays de storage: es bastante más caro que antes | Aceptado: la trazabilidad es el objetivo del cambio |
| `activeListingIds()` y `marketSummary()` recorren arrays | O(n) sobre el total histórico de ofertas | Alcanza para la escala de la demo; paginar con volumen real |
| Lecturas secuenciales en los módulos | Los listados iteran contrato a contrato (`for` con `await`), lo que es lento con muchos registros | Indexar por eventos o usar multicall |
| Sin tests | Todo se prueba directamente contra Sepolia | Agregar tests si el proyecto crece |

---

## 15. Documentación Complementaria

| Documento | Contenido |
| :--- | :--- |
| [docs/doc_RBAC.md](docs/doc_RBAC.md) | Decisiones de diseño sobre identidad auto-soberana, mecanismos de alta de cada rol y matriz de permisos |
| [docs/CAMBIOS_QR.md](docs/CAMBIOS_QR.md) | Alcance, flujo y orden de deploy del módulo de certificación por QR |
| [docs/CAMBIOS_GENERACION_SIMULADA.md](docs/CAMBIOS_GENERACION_SIMULADA.md) | Generador solar simulado, cambios por contrato, deuda técnica y próximos pasos |
| [docs/DEPLOY_SHARED_ASSET.md](docs/DEPLOY_SHARED_ASSET.md) | Reglas de `SharedAssetNFT`, bootstrap del despliegue y alta de activos mediante propuesta de la DAO |
| [docs/CAMBIOS_DAO.md](docs/CAMBIOS_DAO.md) | Ejecución por quórum, alta y baja de inspectores por votación, filtros del panel y redeploy en cascada |
| [docs/CAMBIOS_CCREDIT.md](docs/CAMBIOS_CCREDIT.md) | Compra y venta de CCREDIT contra ETH, pestaña de compra y bono por `GreenCertificate` |
| [docs/CAMBIOS_DRIPPING_CERTIFICADOS.md](docs/CAMBIOS_DRIPPING_CERTIFICADOS.md) | Registro de generación del generador solar y traza de la ventana acreditada dentro del `GreenCertificate` |
| [docs/CAMBIOS_TRAZABILIDAD_MERCADO.md](docs/CAMBIOS_TRAZABILIDAD_MERCADO.md) | Historial de operaciones del `EnergyMarket`, estado de las ofertas, procedencia de la energía y filtros del panel |

---

## 16. Autores

Desarrollado por [Joaquín Roldán](https://github.com/j0aquinroldan) e [Ivana Provvidenza](https://github.com/ivanapr).
