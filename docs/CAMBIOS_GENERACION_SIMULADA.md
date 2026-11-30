# Generación de energía simulada: cambios, deuda técnica y pendientes

> **Continuación:** el generador sumó después el registro de lo que se fue generando (ventanas de cada tramo e hitos fechados) y pasó a ser la fuente de los `GreenCertificate`. Ver [CAMBIOS_DRIPPING_CERTIFICADOS.md](CAMBIOS_DRIPPING_CERTIFICADOS.md).

## 1. Objetivo

Hasta ahora cualquier productor certificado podía acuñar `EnergyToken` con el monto que quisiera (`mint(uint256 amount)`). Como el proyecto es una demo sin paneles reales, se bloqueó esa capacidad y se agregó un **generador simulado** que decide cuánta energía le corresponde a cada productor según el tiempo transcurrido.

> Estado: los contratos fueron escritos pero **no compilados ni probados**. Se asume que `IVerifier` declara `isCertified(address) returns (bool)`.

## 2. Cambios por contrato

### `CommunityAccessManager` (modificado)
- Se agregó `isCertified(address account) view returns (bool)`, que devuelve `hasRole(PRODUCER_ROLE, account)`.
- Con esto el AccessManager puede ser el `verifier` del token, y se elimina el mock del verifier.
- No se tocaron roles, constructor ni funciones existentes.

### `EnergyToken` (modificado)
- **Se elimina** `mint(uint256 amount)`.
- **Nuevo** `mint(address to, uint256 amount)`: solo lo puede llamar el `generator`, y exige que `to` esté certificado (`verifier.isCertified`).
- **Nuevo** `setGenerator(address)`: solo `owner`. (Actualización: desde [CAMBIOS_DRIPPING_CERTIFICADOS.md](CAMBIOS_DRIPPING_CERTIFICADOS.md) dejó de ser de un solo uso y el generador es reemplazable.)
- Nuevas variables/eventos: `generator`, `GeneratorSet`. Se mantienen `EnergyMinted`, `VerifierUpdated` y `setVerifier`.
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
- `pendingEnergy(address)`: función de lectura para mostrar en el dashboard lo acumulado sin duplicar la cuenta. Es opcional.

### `EnergyMarket`
El mercado ahora recibe CCREDIT como medio de pago: su constructor requiere `EnergyToken` y `CommunityCredit`, y el comprador debe aprobar el monto en CCREDIT antes de comprar. **Hay que redeployarlo** con ambas direcciones (ver sección 4).

## 3. Orden de deploy

1. `CommunityAccessManager(walletDeployer)`: la wallet del deployer actúa como DAO provisorio, porque el constructor exige una dirección.
2. `QRVerificationNode(accessManager)`
3. `accessManager.setQrVerifier(qrNode)`
4. `EnergyToken(qrNode)`
5. `SolarGenerationMock(token)`
6. `token.setGenerator(generator)`
7. `GreenCertificate(initialOwner, token)` — desactualizado: hoy recibe el **generador**, ver [CAMBIOS_DRIPPING_CERTIFICADOS.md](CAMBIOS_DRIPPING_CERTIFICADOS.md#3-orden-de-deploy)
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
- La pantalla de productor debe llamar `claimEnergy()` en lugar del antiguo `mint(amount)` (ya no recibe parámetros).
- Para el dashboard: leer `pendingEnergy(address)` y refrescarlo cada pocos segundos; así se ven crecer los kWh en vivo.
- Manejar los errores esperables: `Producer not certified` y `Nothing to claim yet` (se llamó antes de que se complete un kWh, o el reloj acaba de iniciarse).

**Documentación**
- Actualizar el README: el flujo de generación ahora es "reclamar energía simulada", no "mintear libremente".

## 5. Deuda técnica y limitaciones conocidas

| Tema | Implicancia | Resolución prevista |
|---|---|---|
| Generación simulada, no real | Los kWh no corresponden a energía física; es de confianza | Reemplazar el generador por lecturas firmadas de un medidor (EIP-712) |
| Misma tasa para todos | Un inspector podría certificar varias wallets propias y multiplicar la generación | Capacidad por productor fijada al certificar (junto con el QR) |
| Un hash no es cifrado | Un identificador corto o predecible puede descubrirse por fuerza bruta | Usar IDs con suficiente entropía y agregar un secreto/sal si se requiere privacidad fuerte |
| Sin revocación de productores | Un productor certificado lo es para siempre | Agregar `revokeProducer` (inspector o DAO) |
| `owner` del token es el deployer | Esa wallet puede cambiar el verifier por uno que certifique a cualquiera: admin central de facto | Transferir ownership al DAO cuando exista |
| DAO provisorio = wallet del deployer | Esa wallet puede asignar inspectores y cambiar la dirección del DAO | Llamar `setDaoContract(dao)` cuando el DAO esté listo |
| Tope de 24 h simuladas | La energía no reclamada tras 24 minutos reales se pierde | Aceptado para la demo; ajustar la constante si molesta |
| Parámetros fijos (constantes) | Cambiar tasa o aceleración implica redeploy | Hacerlos configurables por el DAO si se necesita |
| Granularidad por bloque | En Sepolia el tiempo avanza de a ~12 s por bloque, lo que limita la precisión de la simulación | Aceptado |
| Sin tests | Todo se prueba directamente en la red | Agregar tests si el proyecto crece |

## 6. Pendientes y próximos pasos

1. **Construir el DAO.** Cuando exista:
   - `accessManager.setDaoContract(dao)` desde la wallet provisoria.
   - `token.transferOwnership(dao)`.
   - **Requisito:** el DAO debe poder ejecutar llamadas arbitrarias aprobadas por votación, como `token.setVerifier(...)`. Si no puede y se transfiere el ownership, queda trabado y no se podrá pasar al QR sin redeployar el token.
2. **Etapa QR.** Implementada con `QRVerificationNode`; el token apunta a él con `token.setVerifier(qrNode)` y el generador no necesita cambios.
3. **Capacidad por productor** (opcional, junto con el QR): que el inspector la fije al certificar y que el generador la use en lugar de la tasa global.
4. **Revocación de productores** (opcional).
5. **Consumo:** verificar que el flujo de consumo siga quemando tokens (`ERC20Burnable`), para que el balance de energía cierre.

## 7. Notas para el informe

- La generación es **simulada**: el contrato `SolarGenerationMock` representa a un medidor, y en producción sería reemplazado por lecturas firmadas del dispositivo o un oráculo.
- El diseño usa dependencias intercambiables (`setVerifier`, `setGenerator`) para poder evolucionar de la demo a la versión real sin redeployar el token.
- Las limitaciones de la sección 5 son decisiones de alcance conscientes, orientadas a mantener el proyecto simple.
