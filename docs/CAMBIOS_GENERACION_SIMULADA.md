# Generación de energía simulada: cambios, deuda técnica y pendientes

> **Continuación:** el generador sumó después el registro de lo que se fue generando (ventanas de cada tramo e hitos fechados) y pasó a ser la fuente de los `GreenCertificate`. Ver [CAMBIOS_DRIPPING_CERTIFICADOS.md](CAMBIOS_DRIPPING_CERTIFICADOS.md).

## 1. Objetivo

Hasta ahora cualquier productor certificado podía acuñar `EnergyToken` con el monto que quisiera (`mint(uint256 amount)`). Como el proyecto es una demo sin paneles reales, se bloqueó esa capacidad y se agregó un **generador simulado** que decide cuánta energía le corresponde a cada productor según el tiempo transcurrido.

> Estado: **desplegado en Sepolia** (direcciones en [`frontend/contracts.js`](../frontend/contracts.js)). Se compila en Remix; no hay tests automatizados. `IVerifier` declara `isCertified(address) returns (bool)`.
>
> Este documento describe el cambio en el momento en que se hizo. Varias de sus limitaciones ya se resolvieron después: ver las notas marcadas **Actualización** y los documentos enlazados.

## 2. Cambios por contrato

### `CommunityAccessManager` (modificado)
- Se agregó `isCertified(address account) view returns (bool)`, que devuelve `hasRole(PRODUCER_ROLE, account)`.
- Con esto el AccessManager puede ser el `verifier` del token, y se elimina el mock del verifier.
- No se tocaron roles, constructor ni funciones existentes.

### `EnergyToken` (modificado)
- **Se elimina** `mint(uint256 amount)`.
- **Nuevo** `mint(address to, uint256 amount)`: solo lo puede llamar el `generator`, y exige que `to` esté certificado (`verifier.isCertified`).
- **Nuevo** `setGenerator(address)`: solo `owner`. (Actualización: desde [CAMBIOS_DRIPPING_CERTIFICADOS.md](CAMBIOS_DRIPPING_CERTIFICADOS.md) dejó de ser de un solo uso y el generador es reemplazable.)
- Nuevas variables/eventos: `generator` y `GeneratorSet`. (Actualización: hoy el evento es `GeneratorUpdated(oldGenerator, newGenerator)`, que cubre el alta y el reemplazo.) Se mantienen `EnergyMinted`, `VerifierUpdated` y `setVerifier`.
- También lleva `totalGenerated(address)`: kWh acuñados históricamente a cada productor, que no baja al transferir ni al quemar.
- 0 decimales (1 token = 1 kWh) sin cambios.

### `SolarGenerationMock` (nuevo)
Único contrato autorizado a acuñar. El productor llama a `claimEnergy()` y recibe lo acumulado.

| Parámetro | Valor |
|---|---|
| Generación | 5 kWh por hora simulada, igual para todos |
| Aceleración | 1 hora simulada = 60 s reales (1 kWh cada 12 s) |
| Tope de acumulación | 24 h simuladas (1440 s, máx. 120 kWh por claim) |
| Curva día/noche | No, generación constante |

Comportamiento:
- **Primer claim:** solo inicia el reloj (`ClockStarted`) y no acuña nada.
- **Claims siguientes:** acuña `tiempo transcurrido / 12 s` kWh enteros. El tiempo sobrante (menos de 12 s) se conserva para el próximo claim, sin perder fracciones.
- **Tope:** si pasan más de 24 minutos reales sin reclamar, el exceso se descarta.
- **Verificación:** exige que quien llama esté certificado, leyendo el `verifier` **del propio token** (una sola fuente de verdad: si se cambia con `setVerifier`, el generador lo sigue solo).
- `pendingEnergy(address)`: función de lectura para mostrar en el dashboard lo acumulado sin duplicar la cuenta.

> **Actualización:** el generador sumó después el registro de generación (`totalDripped`, `dripCount`, `clockStart`, `lastDripAt`, los hitos fechados y `generationSummary`), que es lo que leen el panel de Energía y el `GreenCertificate`. Ver [CAMBIOS_DRIPPING_CERTIFICADOS.md](CAMBIOS_DRIPPING_CERTIFICADOS.md).

### `EnergyMarket`
El mercado ahora recibe CCREDIT como medio de pago: su constructor requiere `EnergyToken` y `CommunityCredit`, y el comprador debe aprobar el monto en CCREDIT antes de comprar. **Hay que redeployarlo** con ambas direcciones (ver sección 4).

## 3. Orden de deploy

1. `CommunityAccessManager(walletDeployer)`: la wallet del deployer actúa como DAO provisorio, porque el constructor exige una dirección.
2. `QRVerificationNode(accessManager)`
3. `accessManager.setQrVerifier(qrNode)`
4. `EnergyToken(qrNode)`
5. `SolarGenerationMock(token)`
6. `token.setGenerator(generator)`
7. `GreenCertificate(token)` — desactualizado: hoy recibe el **generador** como único parámetro, `GreenCertificate(solarGenerationMock)`, ver [CAMBIOS_DRIPPING_CERTIFICADOS.md](CAMBIOS_DRIPPING_CERTIFICADOS.md#3-orden-de-deploy)
8. `CommunityCredit(initialSupply, maxSupply, accessManager, greenCertificate)`
9. `EnergyMarket(token, communityCredit)`

Después, con la wallet del DAO provisorio:
- `accessManager.assignInspector(inspector)`
- el inspector llama `qrNode.certifyDevice(productor, deviceHash)`, usando el hash de 32 bytes contenido en el QR
- el productor llama `generator.claimEnergy()` (inicia el reloj) y luego de unos segundos `claimEnergy()` de nuevo.

## 4. Cómo conectarlo

**Contratos**
- El token cambia de dirección (se redeploya por el cambio de `mint`), y `EnergyMarket` guarda el token como `immutable`, por lo que también se redeploya.
- El AccessManager también se redeploya: no es upgradeable, así que los roles no se migran. Hay que reasignar inspectores y volver a registrar consumidores.
- `QRVerificationNode` almacena `deviceHash` y la wallet del productor, pero no el identificador plano del dispositivo. Esta primera versión permite un dispositivo por productor.

**Frontend**
- Actualizar las direcciones de AccessManager, EnergyToken y EnergyMarket, y agregar la de `SolarGenerationMock`.
- Reemplazar los ABIs de los tres contratos modificados/redeployados y agregar el del generador.
- La pantalla de productor llama `claimEnergy()` en lugar del antiguo `mint(amount)` (ya no recibe parámetros). El botón dice **"Iniciar generación"** mientras el reloj no arrancó y **"Reclamar energía"** después.
- Para el dashboard se lee `generationSummary(address)`, que incluye `pendingEnergy`. El panel se recalcula al entrar a la pestaña y después de cada transacción, no con un temporizador: para ver crecer los kWh hay que volver a entrar a la pestaña.
- Errores esperables del generador: `Producer not certified` y `Nothing to claim yet` (se llamó antes de que se complete un kWh, o el reloj acaba de iniciarse). **Pendiente:** todavía no están en el diccionario de `transactions.js`, así que se muestran en inglés tal como los devuelve el contrato. Para evitar el segundo, el botón de reclamo aparece deshabilitado cuando `pendingEnergy` es 0.

**Documentación**
- README actualizado: el flujo de generación es "reclamar energía simulada", no "mintear libremente".

## 5. Deuda técnica y limitaciones conocidas

| Tema | Implicancia | Resolución prevista |
|---|---|---|
| Generación simulada, no real | Los kWh no corresponden a energía física; es de confianza | Reemplazar el generador por lecturas firmadas de un medidor (EIP-712) |
| Misma tasa para todos | Un inspector podría certificar varias wallets propias y multiplicar la generación | Capacidad por productor fijada al certificar (junto con el QR) |
| Un hash no es cifrado | Un identificador corto o predecible puede descubrirse por fuerza bruta | Usar IDs con suficiente entropía y agregar un secreto/sal si se requiere privacidad fuerte |
| ~~Sin revocación de productores~~ | **Resuelto:** el propio productor ejecuta `QRVerificationNode.revokeDevice()` (botón "Dejar de ser productor") y un inspector puede llamar `CommunityAccessManager.revokeProducer()`, que aún no tiene UI | Falta que `revokeProducer()` limpie también el nodo QR: ver [doc_RBAC.md §5](doc_RBAC.md#5-limitaciones-conocidas-del-modelo-de-roles) |
| `owner` del token es el deployer | Esa wallet puede cambiar el verifier o el generador por uno que acuñe a voluntad: admin central de facto | Transferir ownership al DAO (sigue pendiente) |
| DAO provisorio = wallet del deployer | Solo aplica hasta ejecutar `setDaoContract(communityDAO)`, que es el paso 3 del bootstrap; después esa wallet pierde los permisos de gobernanza. Conviene verificar `accessManager.daoContract()` en cada despliegue | Ya contemplado en el orden de deploy del README (§11.1) |
| Tope de 24 h simuladas | La energía no reclamada tras 24 minutos reales se pierde | Aceptado para la demo; ajustar la constante si molesta |
| Parámetros fijos (constantes) | Cambiar tasa o aceleración implica redeploy | Hacerlos configurables por el DAO si se necesita |
| Granularidad por bloque | En Sepolia el tiempo avanza de a ~12 s por bloque, lo que limita la precisión de la simulación | Aceptado |
| Sin tests | Todo se prueba directamente en la red | Agregar tests si el proyecto crece |

## 6. Pendientes y próximos pasos

1. **Construir el DAO.** ✔ Hecho: `CommunityDAO` está desplegado y ejecuta llamadas arbitrarias aprobadas por votación (`createProposalWithAction` + `executeProposal`), que es el requisito que figuraba acá abajo. El AccessManager se apunta a él con `setDaoContract` durante el bootstrap. Ver [CAMBIOS_DAO.md](CAMBIOS_DAO.md).
   - **Pendiente:** `token.transferOwnership(dao)` y el equivalente en `CommunityCredit`. Hasta entonces el deployer sigue pudiendo cambiar `verifier` y `generator`.
2. **Etapa QR.** ✔ Implementada con `QRVerificationNode`; el token apunta a él con `token.setVerifier(qrNode)` y el generador no necesita cambios.
3. **Capacidad por productor** (opcional, junto con el QR): que el inspector la fije al certificar y que el generador la use en lugar de la tasa global. Sigue pendiente.
4. **Revocación de productores.** ✔ Hecha: `revokeDevice()` (autogestionada, con botón en el panel de Energía) y `revokeProducer()` (inspector, todavía sin UI).
5. **Consumo:** ✔ el panel de Energía quema tokens con `burn()` (`ERC20Burnable`), así que el balance de energía cierra.

## 7. Notas para el informe

- La generación es **simulada**: el contrato `SolarGenerationMock` representa a un medidor, y en producción sería reemplazado por lecturas firmadas del dispositivo o un oráculo.
- El diseño usa dependencias intercambiables (`setVerifier`, `setGenerator`) para poder evolucionar de la demo a la versión real sin redeployar el token.
- Las limitaciones de la sección 5 son decisiones de alcance conscientes, orientadas a mantener el proyecto simple.
