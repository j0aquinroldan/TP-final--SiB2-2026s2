# Dripping trazable y GreenCertificate desde el generador solar

## 1. Objetivo

El GreenCertificate ya se emitía por hitos de 100 kWh, pero el NFT guardaba solo un texto
(`"100 kWh"`) y la fecha del reclamo. No había forma de responder, mirando el certificado,
**qué energía lo respalda ni cuándo se generó**.

El cambio hace que el certificado se apoye directamente en el **dripping del generador solar**:
`SolarGenerationMock` pasa a llevar el registro de lo que se fue generando (ventana de cada
tramo, acumulado histórico e instante exacto de cada hito) y `GreenCertificate` emite contra ese
registro, guardando la traza dentro del NFT.

El reclamo sigue siendo **manual, con botón**: nada se acuña solo. Son dos botones encadenados:

```
 tiempo ──► generador acumula kWh
                 │
                 │  botón "Reclamar energía"  (SolarGenerator.claimEnergy)
                 ▼
     se liquida el tramo [desde, hasta] ──► se acuñan kWh ──► si cruza 100 kWh, se registra el hito
                 │
                 │  botón "Reclamar GreenCertificate"  (GreenCertificate.claimGreenCertificate)
                 ▼
          NFT soulbound con la ventana de generación que lo respalda
```

> Estado: **desplegado en Sepolia**, junto con los cambios de
> [CAMBIOS_TRAZABILIDAD_MERCADO.md](CAMBIOS_TRAZABILIDAD_MERCADO.md), en la misma tanda de deploy.
> Las direcciones vigentes están en [`frontend/contracts.js`](../frontend/contracts.js) y en la
> sección 11 del README. Se compiló en Remix, igual que el resto del proyecto; no hay tests
> automatizados.

## 2. Cambios por contrato

### `SolarGenerationMock` (modificado)

La simulación no cambia: 5 kWh por hora simulada, 1 hora simulada = 60 s reales (1 kWh cada 12 s),
tope de acumulación de 24 h simuladas. Lo que se agrega es el **registro de generación**:

| Nuevo | Qué guarda |
|---|---|
| `KWH_PER_MILESTONE` | kWh por hito (100). Es la **fuente de verdad**: el certificado lo lee de acá |
| `clockStart(address)` | Cuándo el productor inició su reloj (primer claim) |
| `totalDripped(address)` | kWh efectivamente generados y acuñados por el generador |
| `dripCount(address)` | Cuántos tramos reclamó |
| `lastDripAt(address)` | Fin de la última ventana liquidada |
| `milestonesReached(address)` | Cuántos hitos completó |
| `milestoneReachedAt(address, i)` | **Instante exacto** en que alcanzó el hito `i` |
| `milestoneHistory(address)` | Todos los hitos de una sola lectura |
| `kwhToNextMilestone(address)` | kWh que le faltan para el próximo hito |
| `generationSummary(address)` | Todo lo anterior + `pendingEnergy` en una sola llamada (dashboard) |
| `isCertified(address)` | Atajo de lectura del verificador del token |

Eventos nuevos: `EnergyDripped(producer, amount, periodStart, periodEnd, totalDripped)` y
`MilestoneReached(producer, milestoneIndex, kwhAccumulated, reachedAt)`.

**Cómo se fecha un hito.** Como la tasa es constante, el kWh número *N* de un tramo se generó en
`periodStart + N * 12 s`. Entonces el hito queda fechado en el **momento real de generación**, no
en el del reclamo: si el productor deja pasar media hora y recién ahí aprieta el botón, el
certificado igual dice cuándo se produjo esa energía.

Ejemplo: un productor con 80 kWh acumulados reclama un tramo de 60 kWh que cubre
`[10:00:00, 10:12:00]`. Cruza el hito de 100 kWh en el kWh 20 del tramo:
`10:00:00 + 20 * 12 s = 10:04:00`. El certificado #1 va a decir *100 kWh, del inicio del reloj al
10:04:00*.

El bucle que registra hitos está acotado: el tope por reclamo es 120 kWh, así que como mucho cruza
2 hitos de 100 kWh por transacción.

> **Nota sobre el import.** El archivo vive en `contracts/mocks/` pero importa
> `./EnergyToken.sol`. Eso resuelve en Remix cuando los dos archivos están en la misma carpeta del
> workspace (que es como se compiló y desplegó), pero **no con la estructura de carpetas de este
> repositorio**, donde debería ser `../EnergyToken.sol`. Si se compila el repo tal cual, hay que
> corregir esa ruta.

### `GreenCertificate` (modificado)

- El constructor ahora recibe **un solo parámetro, `(solarGenerator)`**: el certificado depende del
  generador, no del token. El `owner` no se pasa por constructor; se fija en el deployer con
  `Ownable(msg.sender)`. Hoy ninguna función del contrato usa `onlyOwner`: el ownership queda
  disponible por si más adelante hace falta.
- Los hitos ya no se miden con `EnergyToken.totalGenerated` sino con
  `SolarGenerator.totalDripped` / `milestonesReached`. En la práctica el número coincide mientras
  el generador vigente sea el único que acuñó, pero la diferencia es conceptual: el hito pasa a
  depender de **energía goteada y liquidada**, con ventana temporal asociada.
- `CertificateData` deja de ser `(string milestone, uint256 timestamp)` y pasa a guardar la traza:

```solidity
struct CertificateData {
    address producer;             // quién generó la energía
    uint256 milestoneIndex;       // número de hito (base 0)
    uint256 kwhMilestone;         // acumulado acreditado (100, 200, 300…)
    uint256 kwhInPeriod;          // kWh del tramo que cubre este certificado
    uint256 periodStart;          // inicio de la ventana acreditada
    uint256 periodEnd;            // instante exacto en que se completó el hito
    uint256 totalGeneratedAtMint; // kWh dripeados al momento del reclamo
    uint256 mintedAt;             // cuándo se apretó el botón
    address generator;            // generador de origen
}
```

- `claimGreenCertificate()` sigue acuñando **un** certificado por llamada, exige productor
  certificado y que haya un hito sin reclamar. El tramo va desde el hito anterior (o desde
  `clockStart`, para el primero) hasta el instante del hito.
- Nuevas lecturas: `certificateTrace(tokenId)` (traza + duración del tramo),
  `milestoneLabel(tokenId)` (`"300 kWh"`, reemplaza al string que se guardaba),
  `totalGenerated(address)` y `solarGenerator()`.
- `KWH_PER_CERTIFICATE()` pasa de constante a lectura que delega en
  `SolarGenerator.KWH_PER_MILESTONE()`: una sola fuente de verdad, sin riesgo de que los dos
  contratos queden con hitos distintos.
- `energyToken()` se mantiene como lectura (delega en el generador) para no romper el frontend.
- Sigue siendo **soulbound** (solo mint, nada de transferencias).
- Evento: `CertificateMinted(producer, tokenId, milestoneIndex, kwhMilestone, periodStart, periodEnd)`.

### `EnergyToken` (modificado)

- `setGenerator(address)` deja de ser de un solo uso: ahora el `owner` puede **reemplazar** el
  generador.
- `GeneratorSet(generator)` se reemplaza por **`GeneratorUpdated(oldGenerator, newGenerator)`**,
  que cubre el alta y el reemplazo con un solo evento: si `oldGenerator` es la dirección cero, es
  la primera vez que se fija. Es la misma convención que ya usaban `VerifierUpdated` (en este
  mismo contrato, emitido también desde el constructor), `DaoContractUpdated` y
  `QrVerifierUpdated`, así que las dos dependencias intercambiables de `EnergyToken` —`verifier` y
  `generator`— se comportan igual. Siguiendo la cadena de eventos se reconstruye qué contrato
  acuñó en cada tramo de la historia del token.
- Motivo: con la versión anterior, cualquier cambio al generador obligaba a redeployar el token y
  a perder `totalGenerated`, y eso arrastraba a `EnergyMarket` y al resto. Es la misma lógica que
  ya tenía `setVerifier`.
- Riesgo asumido y documentado: el `owner` podría apuntar a un generador que acuñe a voluntad. Se
  mitiga igual que `setVerifier`: pasando el ownership al `CommunityDAO`, donde el cambio se vota.

### `CommunityCredit` (modificado)

- `greenCertificate` deja de ser `immutable` y suma `setGreenCertificate(address)` con `onlyOwner`
  (evento `GreenCertificateUpdated`). Es lo que evita tener que redeployar CCREDIT —perdiendo
  saldos, reserva de ETH y servicios— cada vez que cambia el certificado.
- El registro de canjes pasa a indexarse por contrato + token:
  `certificateRedeemedBy[certificate][tokenId]`. Así, al cambiar de GreenCertificate, los IDs del
  nuevo (que vuelven a arrancar en 1) no chocan con los ya canjeados del anterior.
- Se conserva `certificateRedeemed(tokenId)` como lectura sobre el certificado vigente, para no
  romper el frontend ni el ABI que ya usaba la dApp.

### `EnergyMarket`

En este cambio no se tocó, pero guarda el token como `immutable`, así que **hubo que
redeployarlo** porque cambia `EnergyToken`. Se aprovechó esa misma tanda para desplegar la versión
con historial de operaciones descrita en
[CAMBIOS_TRAZABILIDAD_MERCADO.md](CAMBIOS_TRAZABILIDAD_MERCADO.md).

## 3. Orden de deploy

`CommunityAccessManager`, `QRVerificationNode`, `CommunityDAO` y `SharedAssetNFT` **no se tocan**:
se conservan los roles, los inspectores, los consumidores registrados, los productores
certificados, las propuestas y los activos compartidos.

1. `EnergyToken(qrVerificationNode)` — el verificador es el QR node ya desplegado
2. `SolarGenerationMock(energyToken)`
3. `energyToken.setGenerator(solarGenerationMock)`
4. `GreenCertificate(solarGenerationMock)` — el owner queda en la wallet que despliega
5. `CommunityCredit(initialSupply, maxSupply, accessManager, greenCertificate)`
6. `EnergyMarket(energyToken, communityCredit)`

Después, para la demo: el productor aprieta **Iniciar generación**, espera unos segundos y aprieta
**Reclamar energía**; al llegar a 100 kWh generados (≈ 20 minutos reales, o menos con reclamos
grandes) aparece el botón **Reclamar GreenCertificate** en la sección Certificados.

### Qué se pierde en esta migración

| Se pierde | Por qué |
|---|---|
| Balances de kWh y `totalGenerated` | Token nuevo |
| Ofertas activas del mercado | Market nuevo (el viejo queda con los kWh viejos en escrow) |
| Saldos de CCREDIT, reserva de ETH y servicios publicados | CommunityCredit nuevo |
| Certificados ya emitidos | Contrato nuevo; los viejos siguen existiendo pero la dApp apunta al nuevo |

Es la **última vez** que hace falta esta cascada: con `setGenerator` reemplazable y
`setGreenCertificate`, los próximos cambios en el generador o en el certificado se resuelven con
un deploy suelto y una llamada del owner (o una propuesta del DAO).

## 4. Cambios en el frontend

- `contracts.js`: ya están pegadas las 5 direcciones nuevas del deploy. Se
  actualizaron los ABIs de `GreenCertificate` (struct y evento nuevos), `CommunityCredit`
  (`setGreenCertificate`, `certificateRedeemedBy`), `EnergyToken` (`generator` / `setGenerator`) y
  el `SOLAR_GENERATOR_ABI`, que ahora expone todo el registro de generación. `SolarGenerator` se
  sumó a los contratos que se linkean en la sección Certificados.
- `modules/certificates.js`: el panel lee `generationSummary` del generador y muestra generación
  acumulada, tramos reclamados, hitos alcanzados y progreso al próximo hito. Cada tarjeta de
  certificado muestra la **traza**: tramo acreditado, desde / hasta, duración en horas simuladas,
  acumulado al emitir y generador de origen (con link al explorador). Si hay energía generada sin
  reclamar, aparece un aviso y un botón para reclamarla ahí mismo, porque hasta que no se liquida
  no cuenta para el hito.
- `modules/energy.js`: la sección "Generación on-chain" suma métricas de dripping (generado,
  tramos, hitos, kWh al próximo hito) y la fecha del último tramo.

## 5. Deuda técnica y limitaciones conocidas

| Tema | Implicancia | Resolución prevista |
|---|---|---|
| Generación simulada, no real | La traza es exacta respecto del contrato, no de un panel físico | Reemplazar el generador por lecturas firmadas de un medidor (EIP-712) |
| `periodStart` del primer certificado | Usa el inicio del reloj, que puede incluir tiempo descartado por el tope de 24 h | Aceptado: los kWh del tramo (`kwhInPeriod`) sí son exactos |
| Tope de 24 h simuladas | La energía no reclamada tras 24 minutos reales se pierde y no cuenta para los hitos | Aceptado para la demo |
| Hitos de 100 kWh fijos | Cambiar el valor implica redeployar el generador (y apuntar el token con `setGenerator`) | Hacerlo configurable por el DAO si se necesita |
| `solarGenerator` es `immutable` en el certificado | Si se reemplaza el generador, el certificado vigente sigue leyendo el viejo (y el nuevo arranca con `totalDripped` en 0) | Deployar un GreenCertificate apuntando al generador nuevo y enlazarlo con `CommunityCredit.setGreenCertificate` — sin tocar saldos ni servicios |
| `owner` del token y del CCREDIT | Puede cambiar generador / certificado y acuñar CCREDIT hasta el tope: admin central de facto | `transferOwnership(dao)` cuando el DAO tome el control |
| Certificados del contrato viejo | No son canjeables en el CCREDIT nuevo | Aceptado: la demo arranca de cero |
| Sin tests | Todo se prueba directamente en Sepolia | Agregar tests si el proyecto crece |

## 6. Notas para el informe

- La trazabilidad quedó **dentro del NFT**, no derivada de eventos: cualquiera puede leer
  `certificates(tokenId)` en el explorador y ver qué energía y qué período acredita el certificado.
- El hito se fecha en el **instante de generación**, reconstruido a partir de la tasa constante del
  dripping, no en el momento en que el vecino apretó el botón.
- La cadena de confianza queda explícita: `QRVerificationNode` certifica el medidor →
  `SolarGenerationMock` gotea y registra → `EnergyToken` acuña → `GreenCertificate` acredita el
  hito → `CommunityCredit` paga el bono. Cada eslabón lee del anterior y ninguno duplica el dato.
- Las dependencias reemplazables (`setVerifier`, `setGenerator`, `setGreenCertificate`) son
  deliberadas: permiten evolucionar de la demo a la versión real sin redeploys en cascada, y su
  riesgo de centralización se cierra pasando el ownership al `CommunityDAO`.
