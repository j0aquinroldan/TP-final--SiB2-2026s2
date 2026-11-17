# Decisiones de Diseño: Gestión de Roles Descentralizada y Registro SSI (Self-Sovereign Identity)

## 1. Contexto de Diseño
El proyecto promueve la eliminación total de administradores centrales (`Admin` / `Owner` con superpoderes). Para sostener los principios de la **Identidad Auto-Soberana (SSI)** y la soberanía del usuario:
- El registro no requiere aprobación ni validación previa por parte de entidades intermediarias.
- Las wallets de Ethereum (`address`) representan identidades criptográficas auto-gestionadas por los vecinos mediante el estándar **SIWE** (*Sign-In with Ethereum*).
- Los permisos elevados dentro del protocolo se conceden exclusivamente mediante consenso democrático (**Smart Contract DAO**) o mediante verificaciones técnicas criptográficamente auditables en campo.

---

## 2. Definición y Mecanismos de Alta de Roles (RBAC)

```
                            ┌────────────────────────┐
                            │    Billetera (SIWE)    │
                            └───────────┬────────────┘
                                        │
                         ┌──────────────┴──────────────┐
                         │ Auto-registro (Self-Serve)  │
                         ▼                             ▼
              ┌─────────────────────┐       ┌──────────────────────┐
              │  Vecino Consumidor  │       │  Verificación Móvil │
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
* **Descripción:** Al conectar MetaMask por primera vez y firmar mediante SIWE, cualquier usuario puede invocar la función de registro público `registerAsConsumer()`.
* **Beneficios Inmediatos:** 
  * Se otorga de manera automática **1 Voto Base** dentro del contrato `CommunityDAO`.
  * Acceso total a la compra de $kWh$ en el Mercado P2P, utilización del Banco de Tiempo y préstamo de herramientas compartidas.

### 2.2. Inspector Técnico (`INSPECTOR_ROLE`)
* **Mecanismo de Alta:** **Gobernanza Automatizada vía Smart Contract DAO**.
* **Descripción:** Para evitar que una sola persona decida quién es auditor, el profesional (electricista o técnico matriculado) debe presentar su postulación a la DAO.
* **Flujo:**
  1. El profesional abre una propuesta en `CommunityDAO` adjuntando sus credenciales/estudios.
  2. La comunidad vota bajo el principio de **1 Miembro = 1 Voto Base**.
  3. Al aprobarse la propuesta, la propia DAO ejecuta la llamada *on-chain* para otorgar el `INSPECTOR_ROLE` a la wallet correspondiente.

### 2.3. Vecino Productor / Prosumidor (`PRODUCER_ROLE`)
* **Mecanismo de Alta:** **Certificación de Campo Móvil por Código QR**.
* **Descripción:** Cualquier vecino registrado como consumidor puede solicitar el alta de prosumidor vinculando su medidor o inversor solar.
* **Flujo:**
  1. El vecino genera un alta pendiente asociando la clave pública o ID de su hardware.
  2. Un **Inspector Técnico** (ya certificado por la DAO) realiza la auditoría física en el domicilio.
  3. El inspector escanea el código QR adherido al hardware desde la DApp móvil y firma la transacción `certifyDevice(producerAddress, deviceHash)`.
  4. `QRVerificationNode` verifica el rol del inspector, registra el `deviceHash` y sincroniza automáticamente el `PRODUCER_ROLE`, habilitando la emisión de `EnergyTokens` ($kWh$).

---

## 3. Matriz de Permisos (Access Control Matrix)

| Rol | Método de Obtención | Permisos y Capacidades On-Chain |
| :--- | :--- | :--- |
| **Consumidor** | Auto-registro público (`registerAsConsumer`) | Comprar energía P2P, contratar servicios del Banco de Tiempo, reservar herramientas comunitarias, emitir **1 Voto Base** en propuestas DAO. |
| **Productor** | Firma y certificación de Inspector | Acuñar `EnergyTokens` ($kWh$), publicar ofertas de venta P2P, recibir `GreenCertificates` (ERC-721). |
| **Inspector** | Votación aprobada por la DAO | Auditar e inspeccionar hardware en campo, verificar códigos QR, firmar el alta de prosumidores y certificar herramientas en `SharedAssetNFT`. |
| **DAO Contract** | Implementación del Protocolo | Custodiar el Tesoro Comunitaria, ejecutar desembolsos automáticos, conceder/revocar el rol de Inspector Técnico. |

---

## 4. Garantías de Seguridad e Inmutabilidad

1. **Ausencia de `DEFAULT_ADMIN_ROLE` en personas físicas:** Ninguna clave privada (*deployer*, fundadores o administradores) posee el rol supremo tras el despliegue del contrato.
2. **Transferencia de Gobernanza al Contrato DAO:** La administración del registro (`CommunityAccessManager`) es asignada exclusivamente al contrato inteligente `CommunityDAO`.
3. **Auditabilidad Inmutable:** Cada otorgamiento de rol emite un evento *on-chain* (`CertifiedProducer`, `RegisteredConsumer`, `InspectorAssigned`) garantizando la trazabilidad histórica de todas las altas.