# CommunityDAO: ejecución por quórum, alta y baja de inspectores y filtros de propuestas

Documento de los cambios introducidos en el módulo de gobernanza: qué se modificó en los
contratos, qué se agregó en la DApp y qué pasos hay que seguir para redeployar sin romper el
resto del ecosistema.

---

## 1. Resumen de los cambios

| # | Cambio | Dónde |
| :-- | :--- | :--- |
| 1 | Alta de inspectores propuesta y votada desde la DAO, ejecutada con una sola firma | `frontend/modules/dao.js` |
| 2 | La propuesta se ejecuta apenas alcanza el quórum, sin esperar el cierre de la votación | `contracts/CommunityDAO.sol` |
| 3 | `getState()` devuelve `Succeeded` al alcanzar el quórum | `contracts/CommunityDAO.sol` |
| 4 | Filtros de propuestas por estado y por autor, con historial accesible | `frontend/modules/dao.js` |
| 5 | Traducción de los `require` de la DAO en el modal de transacciones | `frontend/transactions.js` |
| 6 | `revokeInspector()`: la baja de inspectores también se vota | `contracts/CommunityAccessManager.sol` |

---

## 2. Cambios en `CommunityDAO.sol`

### 2.1. El quórum manda sobre el plazo

Antes `executeProposal` exigía `block.timestamp >= p.deadline`: aunque la comunidad ya
hubiera aprobado la propuesta, había que esperar a que terminara el período de votación.
Ahora la única condición de aprobación es el quórum:

```solidity
function getState(uint256 proposalId) external view returns (string memory) {
    if (p.canceled) return "Canceled";
    if (p.executed) return "Executed";
    if (p.voteCount >= MIN_QUORUM) return "Succeeded"; // sin esperar el deadline
    if (block.timestamp < p.deadline) return "Active";
    return "Defeated";
}
```

Consecuencias:

* `executeProposal(uint256)` ya no valida el `deadline`: valida quórum, que no esté ejecutada
  ni cancelada. Cualquier miembro la dispara con **una sola firma**.
* `vote()` emite `QuorumReached(proposalId, voteCount, reachedAt)` en el voto que llega al mínimo,
  para que cualquier cliente pueda detectar el momento exacto de la aprobación.
* `vote()` ahora rechaza votos sobre propuestas ya ejecutadas (`CommunityDAO: Proposal already executed`).
  Mientras la votación siga abierta se puede seguir sumando apoyo a una propuesta aprobada pero no ejecutada.
* `cancelProposal()` ya no permite que el autor retire una propuesta que la comunidad aprobó:
  se agregó `require(p.voteCount < MIN_QUORUM)`. Sin esa regla, el autor podría cancelar entre
  el voto que da quórum y la ejecución.
* `ProposalExecuted` ahora incluye quién disparó la ejecución:
  `event ProposalExecuted(uint256 indexed proposalId, address indexed executor)`.

### 2.2. Cambios que rompen compatibilidad

El storage y el comportamiento de `getState` cambiaron respecto del contrato desplegado, así
que la DAO **requiere redeploy** (ver sección 5). La única firma de evento modificada es
`ProposalExecuted`, ya reflejada en `ABI.CommunityDAO` dentro de
[frontend/contracts.js](../frontend/contracts.js).

---

## 3. Alta y baja de inspectores por votación

No hay administrador: `assignInspector()` y `revokeInspector()` llevan el modificador `onlyDAO`
en el `CommunityAccessManager`. El panel de Gobernanza incluye el formulario
**"Inspectores Técnicos"**, con un selector de acción (*Asignar* / *Revocar*), la wallet y el motivo.

### 3.1. Quién postula a un inspector

**Cualquier vecino con `CONSUMER_ROLE` puede proponer cualquier wallet**, sea la propia o la de
un tercero:

* **Autopostulación:** el técnico se registra como consumidor y propone su propia wallet,
  adjuntando sus credenciales en el motivo.
* **Postulación por un tercero:** un vecino propone la wallet del electricista del barrio.

El requisito de ser miembro recae sobre **quien propone** (`onlyMember` de
`createProposalWithAction`), **no sobre el candidato**: `assignInspector(account)` concede el rol
a la dirección indicada sin exigirle que esté registrada ni que firme nada. El candidato es un
sujeto pasivo del trámite.

### 3.2. El circuito

1. El formulario valida la dirección y consulta el estado actual del rol: si se pide un alta para
   alguien que ya es inspector, o una baja para alguien que no lo es, avisa antes de gastar gas.
   Es una lectura off-chain; la validación real la hace el contrato al ejecutar.
2. Codifica el calldata `assignInspector(address)` o `revokeInspector(address)`.
3. Publica la propuesta con `createProposalWithAction(descripcion, AccessManager, 0, calldata)`.
   Una propuesta simple (`createProposal`) deja constancia del acuerdo pero **no cambia el rol**:
   sin calldata no hay nada que ejecutar.
4. La comunidad vota. La DApp decodifica el calldata y lo muestra como `assignInspector(0x...)`
   en la tarjeta, para que nadie vote a ciegas.
5. Alcanzado el quórum, cualquier vecino ejecuta con **una sola firma**: la DAO hace
   `target.call(data)` y el AccessManager otorga o revoca el rol.

### 3.3. `revokeInspector()`

Hasta ahora el `INSPECTOR_ROLE` era **irrevocable**: el AccessManager solo tenía el alta, y el
`revokeRole()` genérico de `AccessControl` es inutilizable porque nadie posee el
`DEFAULT_ADMIN_ROLE` (el constructor no lo otorga a nadie, ni siquiera al deployer). Un inspector
comprometido solo podía salir renunciando por su cuenta.

```solidity
event AssignedInspector(address indexed account);
event RevokedInspector(address indexed account);

function revokeInspector(address account) external onlyDAO {
    require(hasRole(INSPECTOR_ROLE, account), "La cuenta no es inspector");
    _revokeRole(INSPECTOR_ROLE, account);
    emit RevokedInspector(account);
}
```

Detalles:

* La baja **no toca el `CONSUMER_ROLE`**: el ex inspector sigue siendo un vecino más.
* `assignInspector()` ahora también emite evento propio (`AssignedInspector`) y rechaza la
  dirección cero, para que el alta y la baja sean simétricas y rastreables sin depender del
  `RoleGranted` genérico.
* El propio inspector puede renunciar sin pasar por la DAO con
  `renounceRole(INSPECTOR_ROLE, suWallet)`.

El decodificador de acciones de la DApp cubre `assignInspector`, `revokeInspector`,
`setQrVerifier`, `setDaoContract` y `createAsset`.

---

## 4. Filtros del panel de Gobernanza

La lista de propuestas se filtra por estado y por autor; los filtros se mantienen entre
refrescos automáticos y muestran la cantidad de propuestas de cada grupo.

| Filtro | Qué muestra |
| :--- | :--- |
| **En curso** (por defecto) | `Active` + `Succeeded`: lo que todavía requiere acción de la comunidad |
| En votación | `Active` |
| Aprobadas, listas para ejecutar | `Succeeded` |
| Ejecutadas | `Executed` |
| Rechazadas | `Defeated` |
| Canceladas | `Canceled` |
| Todas | Historial completo |

La casilla **"Solo las propuestas que yo propuse"** se combina con el filtro de estado.

El panel se refresca solo mientras haya propuestas `Active` o `Succeeded`: cada 3 segundos
actualiza las cuentas regresivas y cada 4 ticks (12 segundos) relee los estados on-chain —o antes,
si alguna cuenta regresiva llegó a cero—, de modo que cuando otro vecino emite el voto que da el
quórum, el botón **"Ejecutar"** aparece sin recargar la página.

Además se agregó el botón **"Cancelar mi propuesta"**, visible solo para el autor mientras la
propuesta siga en votación y sin quórum (`cancelProposal()` ya existía en el contrato pero no
estaba expuesto en la UI).

---

## 5. Redeploy y migración

Cambiaron **dos** contratos: `CommunityDAO` (comportamiento de `getState` y `executeProposal`) y
`CommunityAccessManager` (función y eventos nuevos). Como `CommunityAccessManager` es la raíz del
grafo de dependencias y varios contratos lo guardan en campos `immutable`, el redeploy es en
cascada.

### 5.1. Qué hay que volver a desplegar

| Contrato | ¿Redeploy? | Motivo |
| :--- | :--- | :--- |
| `CommunityAccessManager` | **Sí** | Se le agregó `revokeInspector()` |
| `CommunityDAO` | **Sí** | Cambió la lógica de quórum; además su `accessManager` es `immutable` |
| `QRVerificationNode` | **Sí** | Su `accessManager` es `immutable` |
| `SharedAssetNFT` | **Sí** | Su `communityDAO` y su `accessManager` son `immutable` |
| `EnergyToken` | No, pero se reconfigura | `setVerifier(nuevoQrNode)`, `onlyOwner` (el deployer sigue siendo owner) |
| `SolarGenerationMock`, `EnergyMarket`, `GreenCertificate`, `CommunityCredit` | No | No dependen del AccessManager ni de la DAO |

### 5.2. Qué se pierde y qué sobrevive

* **Sobreviven** los balances de `kWh` y `CCREDIT`, los NFTs `GreenCertificate` y las ofertas
  abiertas en `EnergyMarket`: esos contratos no se tocan.
* **Se pierden** todos los roles (`CONSUMER`, `PRODUCER`, `INSPECTOR`), el registro de
  dispositivos del nodo QR, y los activos y reservas de `SharedAssetNFT`. Cada vecino tiene que
  volver a registrarse y cada productor a certificar su medidor.
* Ojo con el orden: hasta que no se ejecute `EnergyToken.setVerifier(nuevoQrNode)`, el token sigue
  consultando al nodo QR viejo para autorizar la acuñación.

### 5.3. Orden de despliegue

Es el bootstrap de la sección 11.1 del README (que ya incorpora estos pasos), con el agregado de `EnergyToken.setVerifier()` por tratarse de un redeploy y no de una instalación desde cero:

1. `CommunityAccessManager(walletDeployer)` — la wallet del deployer queda como **DAO provisoria**.
2. `CommunityDAO(nuevoAccessManager)`.
3. **Antes** de ceder la gobernanza, aprovechar la ventana del bootstrap: con la wallet provisoria
   se puede llamar directamente `assignInspector(...)` para dejar un inspector inicial, sin votación.
   Es la única forma de tener un inspector el día cero; después solo se puede por propuesta.
4. `CommunityAccessManager.setDaoContract(nuevaDAO)` desde la wallet provisoria. A partir de acá
   esa wallet pierde todos los permisos.
5. `QRVerificationNode(nuevoAccessManager)` y luego `setQrVerifier(nuevoQrNode)`, que ya requiere
   una propuesta votada y ejecutada en la DAO nueva (hacen falta dos vecinos registrados).
6. `EnergyToken.setVerifier(nuevoQrNode)` desde la wallet owner del token.
7. `SharedAssetNFT(nuevaDAO, nuevoAccessManager)`.
8. Actualizar en [frontend/contracts.js](../frontend/contracts.js) las direcciones de
   `AccessManager`, `CommunityDAO`, `QRVerificationNode` y `SharedAssetNFT`, y
   `CONFIG.reservationEventsFromBlock` con el bloque de deploy del nuevo `SharedAssetNFT`.

> Si se quisiera evitar el redeploy del AccessManager —y por lo tanto toda la cascada—, habría que
> resignar `revokeInspector()` y quedarse solo con el cambio de quórum en la DAO. En ese caso
> alcanza con redeployar `CommunityDAO` y `SharedAssetNFT`, y repuntar el AccessManager con una
> propuesta `setDaoContract(nuevaDAO)` **ejecutada desde la DAO vieja**.

---

## 6. Limitaciones conocidas

* **La votación sigue abierta después del quórum.** Una propuesta puede ejecutarse con el mínimo de
  votos aunque el resto del barrio todavía no se haya expresado. Es la contrapartida buscada de
  "ejecutar apenas hay quórum": con `MIN_QUORUM = 2` y la votación de 2 minutos es un parámetro
  de demo, no de producción.
* **Solo hay votos a favor.** No existe el voto en contra ni la abstención, así que el quórum
  funciona como umbral de aprobación.
* **El candidato a inspector no consiente.** `assignInspector()` otorga el rol a una wallet que
  nunca firmó nada. Es inofensivo (tener el rol no obliga a usarlo) pero significa que la DApp le
  mostrará la pestaña de Inspector a alguien que quizá no pidió serlo.
* **No hay inspector el día cero sin el bootstrap.** Como el alta exige quórum, en una red nueva
  el primer inspector tiene que nombrarse durante la ventana en la que el deployer todavía es la
  DAO provisoria (sección 5.3).
* **No hay acta documental de la votación.** El resultado queda en los eventos `Voted` y
  `ProposalExecuted`, que son auditables desde Etherscan, pero la DApp no publica un resumen
  verificable de quién votó qué.
* **Lectura secuencial.** El panel sigue iterando propuesta por propuesta (`for` con `await`),
  igual que el resto de los módulos.
