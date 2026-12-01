# Decisiones de Diseño: Gestión de Roles Descentralizada y Registro SSI (Self-Sovereign Identity)

> **Estado:** implementado en [`contracts/CommunityAccessManager.sol`](../contracts/CommunityAccessManager.sol) y desplegado en Sepolia. Este documento describe el modelo de roles tal como está en el código, incluidas sus limitaciones actuales (secciones 5 y 6).

## 1. Contexto de Diseño
El proyecto promueve la eliminación total de administradores centrales (`Admin` / `Owner` con superpoderes). Para sostener los principios de la **Identidad Auto-Soberana (SSI)** y la soberanía del usuario:
- El registro no requiere aprobación ni validación previa por parte de entidades intermediarias.
- Las wallets de Ethereum (`address`) representan identidades criptográficas auto-gestionadas por los vecinos. La identidad es la propia dirección pública y los roles que tiene asociados *on-chain*: no hay backend, sesión ni base de datos de usuarios.
- Los permisos elevados dentro del protocolo se conceden exclusivamente mediante consenso democrático (**Smart Contract DAO**) o mediante verificaciones técnicas criptográficamente auditables en campo.

> **Nota sobre SIWE:** el diseño original contemplaba una firma **Sign-In with Ethereum** como paso de autenticación. En la implementación actual **no se usa SIWE**: la DApp solo solicita la conexión de la wallet (`eth_requestAccounts`) y toda la autorización se resuelve leyendo roles *on-chain*. Al no existir un backend que deba verificar una sesión, la firma SIWE no aportaría control de acceso adicional: cada operación se firma individualmente y el contrato valida al `msg.sender`.

---

## 2. Definición y Mecanismos de Alta de Roles (RBAC)

El contrato hereda `AccessControl` de OpenZeppelin y define tres roles:

```solidity
bytes32 public constant INSPECTOR_ROLE = keccak256("INSPECTOR_ROLE");
bytes32 public constant PRODUCER_ROLE  = keccak256("PRODUCER_ROLE");
bytes32 public constant CONSUMER_ROLE  = keccak256("CONSUMER_ROLE");
```

```
                            ┌────────────────────────┐
                            │  Billetera (MetaMask)  │
                            └───────────┬────────────┘
                                        │
                         ┌──────────────┴──────────────┐
                         │ Auto-registro (Self-Serve)  │
                         ▼                             ▼
              ┌─────────────────────┐       ┌──────────────────────┐
              │  Vecino Consumidor  │       │  Verificación Móvil  │
              │   (1 Miembro = 1 V) │       │   por Código QR      │
              └──────────┬──────────┘       └──────────┬───────────┘
                         │                             │
       ┌─────────────────┴─────────────────┐           │ (Inspector valida hardware)
       │ Propuesta y Votación Comunitaria  │           ▼
       └─────────────────┬─────────────────┘ ┌─────────────────────┐
                         │ (Voto Aprobado)   │   Vecino Productor  │
                         ▼                   │   (Acuña $kWh$)     │
              ┌─────────────────────┐        └─────────────────────┘
              │  Inspector Técnico  │
              │  (Auditor de Campo) │
              └─────────────────────┘
```

### 2.1. Vecino Consumidor (`CONSUMER_ROLE`)
* **Mecanismo de Alta:** **Auto-Registro Autónomo / Self-Serve**.
* **Descripción:** Cualquier wallet puede invocar la función pública `registerAsConsumer()`, sin aprobación de terceros. El contrato revierte con *"Ya estas registrado como consumidor"* si la wallet ya tiene el rol.
* **Comportamiento en la DApp:** Mientras la wallet no tenga `CONSUMER_ROLE`, la interfaz muestra únicamente la pantalla de onboarding y oculta todas las pestañas.
* **Beneficios Inmediatos:**
  * Se otorga de manera automática **1 Voto Base** dentro del contrato `CommunityDAO`.
  * Acceso a la compra de $kWh$ en el Mercado P2P, a la compra de CCREDIT con ETH (`buyTokens`), al Banco de Tiempo y a la reserva de espacios y herramientas.
* **Evento emitido:** `RegisteredConsumer(address indexed account)`.

### 2.2. Inspector Técnico (`INSPECTOR_ROLE`)
* **Mecanismo de Alta y de Baja:** **Gobernanza Automatizada vía Smart Contract DAO**.
* **Descripción:** Para evitar que una sola persona decida quién es auditor, `assignInspector(address)` y `revokeInspector(address)` llevan el modificador `onlyDAO`: únicamente la dirección registrada en `daoContract` puede ejecutarlas.

#### Quién postula a un inspector

**Cualquier vecino con `CONSUMER_ROLE` puede proponer cualquier wallet**, sea la propia o la de un tercero. Las dos variantes son válidas y se hacen desde el mismo formulario:

* **Autopostulación:** el técnico se registra como consumidor y propone su propia wallet, adjuntando sus credenciales en la descripción de la propuesta.
* **Postulación por un tercero:** un vecino propone la wallet del electricista del barrio.

El requisito de `CONSUMER_ROLE` recae sobre **quien propone** (es el `onlyMember` de `createProposalWithAction`), **no sobre el candidato**: `assignInspector(account)` concede el rol a la dirección indicada sin exigirle que esté registrada ni que firme nada. El candidato es un sujeto pasivo del trámite y se entera cuando el rol ya está otorgado.

* **Flujo de alta:**
  1. Desde el panel de Gobernanza, un vecino registrado completa el formulario *Inspectores Técnicos* con la acción **Asignar**, la wallet del candidato y el motivo.
  2. La DApp arma la propuesta con `createProposalWithAction(descripcion, accessManager, 0, calldata)`, donde el `calldata` codifica `assignInspector(walletDelCandidato)`. Una propuesta simple (`createProposal`) deja constancia del acuerdo pero **no concede el rol**: sin `calldata` no hay nada que ejecutar.
  3. La comunidad vota bajo el principio de **1 Miembro = 1 Voto Base**. La DApp muestra la acción decodificada (`assignInspector(0x...)`) en la tarjeta de la propuesta, para que nadie vote a ciegas.
  4. Apenas se alcanza el quórum —sin esperar a que cierre el plazo— cualquier miembro firma `executeProposal(proposalId)`: la DAO ejecuta la llamada *on-chain* y otorga el `INSPECTOR_ROLE`. Ver [CAMBIOS_DAO.md](CAMBIOS_DAO.md).
* **Flujo de baja:** idéntico, eligiendo la acción **Revocar** en el mismo formulario. El `calldata` codifica `revokeInspector(walletDelInspector)`, que revierte con `La cuenta no es inspector` si esa wallet no tiene el rol. La baja no toca el `CONSUMER_ROLE`: el ex inspector sigue siendo un vecino más.
* **Renuncia:** el propio inspector puede abandonar el rol sin pasar por la DAO, llamando `renounceRole(INSPECTOR_ROLE, suWallet)` de `AccessControl`.
* **Eventos emitidos:** `AssignedInspector(address indexed account)` y `RevokedInspector(address indexed account)`, además del `RoleGranted` / `RoleRevoked` estándar de `AccessControl` y del `ProposalExecuted` de la DAO.

### 2.3. Vecino Productor / Prosumidor (`PRODUCER_ROLE`)
* **Mecanismo de Alta:** **Certificación de Campo Móvil por Código QR**.
* **Descripción:** Cualquier vecino puede solicitar el alta de prosumidor vinculando su medidor o inversor solar. No existe un registro de "alta pendiente" *on-chain*: el trámite arranca y termina en la visita del inspector.
* **Flujo:**
  1. El vecino genera desde el panel de Energía de la DApp el QR de su medidor. El payload es un JSON versionado con `type`, `version`, `meterId` y `producer`.
  2. Un **Inspector Técnico** (ya certificado por la DAO) realiza la auditoría física en el domicilio.
  3. El inspector escanea el QR desde la DApp móvil. La DApp deriva `deviceHash = keccak256(abi.encodePacked(producer, meterId))` y firma la transacción `certifyDevice(producerAddress, deviceHash)` contra `QRVerificationNode`.
  4. `QRVerificationNode` verifica que `msg.sender` tenga `INSPECTOR_ROLE`, que el dispositivo no esté registrado y que el productor no tenga ya un medidor asociado. Luego almacena el `deviceHash` y llama a `certifyProducerFromQr(producer, inspector)`.
  5. `CommunityAccessManager` acepta esa llamada **solo si proviene de la dirección configurada en `qrVerifier`**, y recién entonces otorga el `PRODUCER_ROLE`, habilitando la acuñación de `EnergyToken` ($kWh$).
* **Restricción vigente:** un productor = un dispositivo. El contrato almacena únicamente el hash, nunca el `meterId` en claro.
* **Evento emitido:** `CertifiedProducer(address indexed producer, address indexed inspector)` y, en el nodo QR, `DeviceCertified(deviceHash, producer, inspector)`.

### 2.4. Bajas y Revocaciones

```
  ┌──────────────────────┐   revokeDevice()        ┌──────────────────────────────┐
  │ El propio productor  │ ──────────────────────► │ QRVerificationNode limpia el │
  │ (self-service)       │                         │ deviceHash y llama al        │
  └──────────────────────┘                         │ AccessManager                │
                                                   └──────────────┬───────────────┘
                                                                  ▼
                                                      PRODUCER_ROLE revocado
                                                      (medidor liberado)

  ┌──────────────────────┐   revokeProducer(addr)   ┌──────────────────────────────┐
  │ Inspector Técnico    │ ───────────────────────► │ AccessManager revoca el rol  │
  │                      │                          │ y deja la cuenta como        │
  └──────────────────────┘                          │ CONSUMER_ROLE                │
                                                    └──────────────────────────────┘
                                                    ⚠ No limpia el nodo QR: ver §5
```

* **Baja voluntaria del productor:** `QRVerificationNode.revokeDevice()` la ejecuta el propio productor sobre sí mismo. Borra el `deviceHash`, limpia el flag de certificación y llama a `revokeProducerFromQr()` en el AccessManager. Es el único camino que deja el sistema en un estado completamente consistente.
* **Revocación por el inspector:** `CommunityAccessManager.revokeProducer(address)` lleva `onlyRole(INSPECTOR_ROLE)`. Revoca el `PRODUCER_ROLE` y, si la cuenta no era consumidora, le concede `CONSUMER_ROLE` para que siga operando como vecino. Emite `RevokedProducer(producer, inspector)`. **No tiene interfaz en la DApp:** el panel de Inspector solo expone `certifyDevice`, así que hoy esa llamada se hace desde Remix o el explorador. (El botón "Dejar de ser productor" del panel de Energía ejecuta `revokeDevice()`, la baja voluntaria, aunque la función del frontend que lo implementa se llame `revokeProducer`.)
* **Sin baja de consumidores ni de inspectores:** no existen funciones para retirar `CONSUMER_ROLE` ni `INSPECTOR_ROLE`. La única salida es que el propio titular ejecute `renounceRole()` de `AccessControl` sobre su cuenta. Ver sección 5.

---

## 3. Matriz de Permisos (Access Control Matrix)

| Rol | Método de Obtención | Permisos y Capacidades On-Chain |
| :--- | :--- | :--- |
| **Consumidor** | Auto-registro público (`registerAsConsumer`) | Comprar energía P2P y quemar kWh, comprar y vender CCREDIT contra ETH, publicar y contratar servicios del Banco de Tiempo, reservar espacios y herramientas, crear propuestas y emitir **1 Voto Base** |
| **Productor** | `certifyDevice()` firmado por un Inspector | Todo lo anterior + reclamar la energía generada (`claimEnergy()`) y publicar ofertas de venta en `EnergyMarket` |
| **Inspector** | `assignInspector()` ejecutado por la DAO; se da de baja con `revokeInspector()` por el mismo camino | Certificar hardware en campo (`certifyDevice`) y revocar productores (`revokeProducer`, sin UI: ver §2.4) |
| **CommunityDAO** | Implementación del protocolo | `assignInspector()`, `revokeInspector()`, `setQrVerifier()`, `setDaoContract()`, `SharedAssetNFT.createAsset()` y cualquier llamada aprobada por votación |

> El rol de Inspector **no interviene** en `SharedAssetNFT`: el alta de activos compartidos la ejecuta la DAO y las reservas las hace cada vecino con `CONSUMER_ROLE`. No hay certificación de herramientas en campo en esta versión.

### 3.1. Dónde se aplica cada rol

| Contrato | Comprobación | Efecto |
| :--- | :--- | :--- |
| `CommunityDAO` | `onlyMember` → `hasRole(CONSUMER_ROLE, msg.sender)` | Crear propuestas y votar |
| `SharedAssetNFT` | `onlyRegisteredNeighbor` → `CONSUMER_ROLE` | Reservar slots; también exigido a ambas partes en transferencias `INVESTMENT` |
| `SharedAssetNFT` | `onlyDAO` → `msg.sender == communityDAO` | Crear activos |
| `QRVerificationNode` | `hasRole(INSPECTOR_ROLE, msg.sender)` | Certificar dispositivos |
| `EnergyToken` | `verifier.isCertified(to)` | Autorizar la acuñación de kWh |
| `SolarGenerationMock` | `energyToken.verifier().isCertified(msg.sender)` | Autorizar el reclamo de energía |
| `GreenCertificate` | `solarGenerator.isCertified(msg.sender)` | Autorizar el reclamo de un certificado por hito |
| `CommunityCredit` | `onlyConsumer` → `CONSUMER_ROLE` | Comprar (`buyTokens`) y vender (`sellTokens`) CCREDIT contra ETH |

`CommunityAccessManager` expone `isCertified(address)` (devuelve `hasRole(PRODUCER_ROLE, account)`) para poder cumplir la interfaz `IVerifier` y actuar como verificador del token. **En el despliegue actual el `verifier` del `EnergyToken` es `QRVerificationNode`, no el AccessManager.** Son dos fuentes de verdad distintas; la consecuencia se detalla en la sección 5.

---

## 4. Garantías de Seguridad e Inmutabilidad

1. **Ausencia de `DEFAULT_ADMIN_ROLE`:** el constructor de `CommunityAccessManager` **no concede el rol de administrador a nadie**, ni siquiera al deployer. Ninguna clave privada puede llamar `grantRole()` ni `revokeRole()` directamente: las funciones administrativas de `AccessControl` quedan inutilizables y todo cambio de rol debe pasar por las funciones acotadas del contrato (`registerAsConsumer`, `assignInspector`, `revokeInspector`, `certifyProducerFromQr`, `revokeProducer`, `revokeProducerFromQr`).
2. **Transferencia de Gobernanza al Contrato DAO:** la administración del registro queda asignada a la dirección almacenada en `daoContract`, que solo puede cambiarse mediante `setDaoContract()` y bajo el modificador `onlyDAO`.
   * **Caveat del bootstrap:** como el constructor de `CommunityAccessManager` exige una dirección de DAO y la DAO a su vez necesita la del AccessManager, el despliegue arranca con la **wallet del deployer** como DAO provisoria. Esa wallet conserva todos los permisos de gobernanza hasta que se ejecuta `setDaoContract(communityDAO)`. Verificar `daoContract()` después del despliegue es parte del checklist.
3. **Auditabilidad:** las altas y bajas emiten eventos *on-chain* — `RegisteredConsumer`, `AssignedInspector`, `RevokedInspector`, `CertifiedProducer`, `RevokedProducer`, `DaoContractUpdated`, `QrVerifierUpdated` y, en el nodo QR, `DeviceCertified` — garantizando la trazabilidad histórica. En el caso de los inspectores, además, el `ProposalExecuted` de la DAO permite rastrear qué votación habilitó cada alta o baja.
4. **Separación de poderes:** quien certifica (Inspector) no es quien lo habilita (DAO), y el contrato que registra el hardware (`QRVerificationNode`) no puede conceder roles por sí solo: necesita estar declarado como `qrVerifier` por la DAO.

---

## 5. Limitaciones Conocidas del Modelo de Roles

| Limitación | Implicancia | Resolución prevista |
| :--- | :--- | :--- |
| **La revocación por inspector no desactiva la generación** | `revokeProducer()` solo quita el `PRODUCER_ROLE` en el AccessManager, pero no toca el estado de `QRVerificationNode`. Como el `verifier` del `EnergyToken` es el nodo QR, la wallet revocada **sigue pudiendo acuñar kWh** y la DApp la sigue mostrando como productora. Solo `revokeDevice()`, ejecutado por el propio productor, cierra el circuito | Que `revokeProducer()` llame al nodo QR, o unificar la fuente de verdad apuntando el `verifier` del token al AccessManager |
| **No se puede revocar el `CONSUMER_ROLE`** | Una wallet registrada es miembro votante para siempre | Aceptado: refuerza el carácter auto-soberano; revisable si hace falta expulsar cuentas |
| **Una persona puede registrar varias wallets** | La regla "1 Miembro = 1 Voto" se sostiene a nivel wallet, no a nivel persona u hogar. Un vecino con varias direcciones multiplica su poder de voto y puede alcanzar el quórum de 2 por su cuenta | Prueba de unicidad (registro notarial del hogar, atestación social o identidad verificable) |
| **El inspector puede certificar wallets propias** | Al ser la tasa de generación idéntica para todos, certificar varias wallets multiplica los kWh que entran al sistema | Fijar la capacidad por productor al momento de certificar |
| **`Ownable` convive con el RBAC** | `EnergyToken`, `CommunityCredit` y `GreenCertificate` siguen siendo `Ownable` con el deployer como `owner`. El owner del token puede ejecutar `setVerifier()` y apuntar a un verificador que certifique a cualquiera, o `setGenerator()` y apuntar a un generador que acuñe a voluntad, **salteando por completo este modelo de roles**; el owner del CCREDIT puede acuñar hasta el tope de supply y reapuntar el `GreenCertificate`. En `GreenCertificate` el ownership hoy no habilita nada: ninguna de sus funciones usa `onlyOwner` | `transferOwnership(dao)` una vez validada la gobernanza |
| **Un hash no es cifrado** | Un `meterId` corto o predecible permite recalcular el `deviceHash` por fuerza bruta a partir de la dirección del productor | IDs con suficiente entropía y, si se requiere privacidad fuerte, una sal secreta |
| **El filtrado de la interfaz es cosmético** | La DApp oculta la pestaña de Inspector y bloquea el onboarding, pero eso es solo UX: la autorización real la imponen los contratos | Sin acción: es el comportamiento esperado |

---

## 6. Referencia Rápida

### 6.1. Funciones de `CommunityAccessManager`

| Función | Quién puede llamarla | Efecto |
| :--- | :--- | :--- |
| `registerAsConsumer()` | Cualquiera, para sí mismo | Concede `CONSUMER_ROLE` |
| `assignInspector(address)` | `onlyDAO` | Concede `INSPECTOR_ROLE` |
| `revokeInspector(address)` | `onlyDAO` | Revoca `INSPECTOR_ROLE` (revierte si la cuenta no lo tiene) |
| `certifyProducerFromQr(producer, inspector)` | Solo `qrVerifier` | Concede `PRODUCER_ROLE` |
| `revokeProducerFromQr(producer)` | Solo `qrVerifier` | Revoca `PRODUCER_ROLE` |
| `revokeProducer(producer)` | `onlyRole(INSPECTOR_ROLE)` | Revoca `PRODUCER_ROLE` y concede `CONSUMER_ROLE` |
| `setDaoContract(address)` | `onlyDAO` | Cambia la dirección de gobernanza |
| `setQrVerifier(address)` | `onlyDAO` | Declara qué contrato puede sincronizar productores |
| `isCertified(address)` | Lectura pública | `hasRole(PRODUCER_ROLE, account)`, para cumplir `IVerifier` |
| `hasRole(bytes32, address)` | Lectura pública | Consulta genérica de `AccessControl` |

### 6.2. Lectura de roles desde la DApp

[`frontend/modules/roles.js`](../frontend/modules/roles.js) resuelve los tres roles en cada carga:

* `isConsumer` → `accessManager.hasRole(CONSUMER_ROLE, address)`
* `isInspector` → `accessManager.hasRole(INSPECTOR_ROLE, address)`
* `isProducer` → `qrNode.isCertified(address)` — **se lee del nodo QR, no del `PRODUCER_ROLE`**, lo que explica la primera limitación de la sección 5.
