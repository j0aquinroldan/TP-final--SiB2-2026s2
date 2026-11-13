# Propuesta de TP Final: Decentralized Community Services & Energy DApp (Plataforma Descentralizada de Servicios y Energía Comunitaria)

## 1. Visión General del Proyecto

El proyecto consiste en un **Ecosistema Descentralizado de Servicios e Intercambio Barrial (DApp Comunitaria)**. Evoluciona más allá de un mercado solar para permitir la gestión, trazabilidad y gobernanza colaborativa no solo de energía limpia producida localmente (micro-red), sino también de bienes, servicios sostenibles y trabajo comunitario entre los residentes de un barrio o edificio.

El sistema funciona de forma autónoma eliminando administradores centrales e integrando:

* **Autenticación y Operación Web3:** Inicio de sesión y firma de transacciones exclusivamente mediante **MetaMask** (SIWE - *Sign-In with Ethereum*).
* **Ecosistema Multi-Token:** Integración de tokens fungibles (ERC-20) y no fungibles (ERC-721 / ERC-1155) para representar energía, créditos de tiempo, certificados de impacto y herramientas compartidas.
* **Banco de Tiempo y Servicios Barriales:** Intercambio P2P de habilidades, reparaciones y tareas de mantenimiento del barrio mediante créditos utilitarios.
* **Biblioteca de Recursos Compartidos (`SharedAssetNFT`):** Gestión de propiedad fraccionada y reserva de herramientas, baterías comunitarias y espacios comunes (ERC-1155).
* **Gobernanza Democrática y Equitativa (DAO):** Toma de decisiones basada en el principio **1 Miembro = 1 Voto Base** para evitar que los dueños de más paneles solares dominen las asambleas.
* **Módulo de Certificación Física por Código QR:** Etapa de verificación móvil para auditar hardware (medidores e inversores) en campo y certificar préstamos de herramientas.
* **Sin Administrador Central:** Todas las decisiones y desembolsos del tesoro barrial son ejecutados de manera automatizada y directa por el Smart Contract del DAO tras ser aprobados por la comunidad.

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
│ • Generación Solar y kWh         │        │ • Créditos de tiempo social      │        │ • Biblioteca de Herramientas     │
│ • Mercado P2P de Excedentes      │        │ • Reparaciones y Mantenimiento   │        │ • Reserva de Espacios Comunes    │
│ • Trazabilidad Inmutable On-Chain│        │ • Talleres y Apoyo Barrial       │        │ • Batería Comunitaria Virtual    │
└──────────────────────────────────┘        └──────────────────────────────────┘        └──────────────────────────────────┘
```

---

## 3. Alta de Participantes y Gestión de Identidad (Onboarding Web3)

El registro en el sistema se realiza de forma auto-soberana utilizando billeteras criptográficas y verificación de roles en contratos inteligentes.

```
┌────────────────────────┐      ┌─────────────────────────┐      ┌─────────────────────────┐
│ 1. Conexión de Wallet  │ ───► │ 2. Firma SIWE (Eth)     │ ───► │ 3. Asignación de Rol    │
│    (MetaMask / Web3)   │      │    (Identidad Unica)    │      │    (Consumidor / Pro)   │
└────────────────────────┘      └─────────────────────────┘      └─────────────────────────┘
```

### 3.1. Flujo de Registro Paso a Paso

1. **Autenticación Inicial (SIWE):** 
   El usuario conecta su billetera MetaMask a la DApp y firma un mensaje criptográfico con el estándar **Sign-In with Ethereum (SIWE)**. Su dirección pública (`0x...`) actúa como su identidad digital inalterable dentro del barrio.

2. **Alta como Consumidor Base:** 
   Al realizar la primera interacción, la dirección del usuario queda registrada automáticamente en el contrato de gobernanza como un **Vecino Consumidor**, otorgándole su derecho inmediato a **1 Voto Base** y acceso a los marketplaces de energía y servicios.

3. **Alta como Vecino Productor (Prosumidor):** 
   El usuario vincula su medidor inteligente o panel solar simulado. Un Inspector valida en campo la existencia física del hardware mediante el escaneo del código QR del dispositivo, habilitando el estado `IsCertified = true` en el contrato para autorizar el acuñamiento de `EnergyTokens`.

4. **Alta como Inspector Técnico:** 
   El permiso de auditoría técnica es concedido exclusivamente mediante aprobación del contrato DAO a la dirección de la wallet del profesional/electricista autorizado.

5. **Alta en Recursos Compartidos:** 
   A través del aporte a iniciativas de financiamiento colectivo o banco de tiempo, el usuario recibe sus `SharedAssetNFT` o `CommunityCredit`, que le otorgan derechos de uso sobre las herramientas o espacios comunes.

---

## 4. Definición de Roles y Permisos (RBAC)

El acceso a las vistas de la DApp y la ejecución de métodos en los contratos inteligentes están mediados por roles *on-chain* asociados a la dirección de MetaMask.

### 4.1. Detalle de Roles

1. **Vecino Productor (Prosumidor Energético / Prestador de Servicios):**
   * **Perfil:** Residente con infraestructura solar propia y/o habilidades para ofrecer servicios a la comunidad.
   * **Acciones:** Acuña `EnergyToken` ($kWh$), publica ofertas de energía en el mercado P2P, ofrece servicios en el Banco de Tiempo y recibe `GreenCertificate` (ERC-721) al cumplir hitos ecológicos.

2. **Vecino Consumidor (Residente General):**
   * **Perfil:** Residente que busca abastecerse de energía limpia local, solicitar tareas/reparaciones o tomar prestadas herramientas comunitarias.
   * **Acciones:** Adquiere `EnergyToken` P2P, utiliza `CommunityCredit` para contratar vecinos, reserva herramientas mediante QR y participa en las votaciones del DAO.

3. **Inspector Técnico (Auditor de Campo):**
   * **Perfil:** Operador o técnico autorizado para auditar hardware físico y recursos compartidos.
   * **Acciones:** Visita físicamente los hogares o puntos comunes, escanea los códigos QR adheridos a medidores o herramientas y firma transacciones para marcarlos como `IsCertified = true`.

4. **Smart Contract DAO (Gobernanza Automatizada - Sin Admin Central):**
   * **Perfil:** El propio protocolo actuando como entidad ejecutora autónoma.
   * **Acciones:** No existe un usuario o entidad `Admin`. El contrato `CommunityDAO` custodia el Tesoro y ejecuta de forma automática los parámetros aprobados por la comunidad.

---

## 5. Ecosistema Multi-Token

El sistema implementa cuatro contratos de activos bajo estándares de OpenZeppelin:

| Token / Activo | Estándar | Función en la Comunidad |
| :--- | :--- | :--- |
| **`EnergyToken` ($kWh$)** | ERC-20 | Representa kilovatios-hora de energía inyectada a la red. Se acuña al generar y se quema (*burn*) al consumirse. |
| **`CommunityCredit` ($CREDIT$)** | ERC-20 | Moneda utilitaria para el Banco de Tiempo. Se entrega a los vecinos que prestan servicios o tareas comunitarias. |
| **`GreenCertificate`** | ERC-721 (NFT) | Certificado que acredita hitos de aporte ecológico. Otorgado automáticamente por el contrato. |
| **`SharedAssetNFT`** | ERC-1155 | Representa la propiedad y disponibilidad de herramientas, espacios o recursos compartidos del barrio. |

### 5.1. Funcionamiento del `SharedAssetNFT` (ERC-1155)

El contrato **`SharedAssetNFT`** gestiona la **propiedad fraccionada y el acceso** a los recursos físicos comunitarios:
* **Tokenización de Recursos:** Cada `Token ID` representa un activo específico (ID #1: Batería Comunitaria, ID #2: Herramientas mecánicas, ID #3: Salón de Usos Múltiples).
* **Control de Acceso y Reservas:** Poseer la fracción de token permite al vecino solicitar la reserva del activo desde la app o utilizarlo mediante escaneo QR.
* **Reparto Proporcional de Beneficios:** Si un activo común produce rendimientos (por ejemplo, venta de energía almacenada en la batería comunitaria), los dividendos se distribuyen automáticamente en proporción a los NFTs que posea cada residente.

### 5.2. Usos Exclusivos del `GreenCertificate` (ERC-721)

El NFT `GreenCertificate` se obtiene al acumular hitos de generación limpia o participación activa en tareas ecológicas. Sus únicos dos usos en el sistema son:

1. **Descuentos y Beneficios Barriales:** Otorga reducciones en las tarifas de mantenimiento de la micro-red y descuentos en comercios locales adheridos a la comunidad.
2. **Subsidios e Incentivos Municipales:** Funciona como prueba criptográfica inalterable para que el vecino tramite exenciones impositivas o subsidios ecológicos ante entidades gubernamentales o municipales.

---

## 6. Gobernanza Democrática y Votación Equitativa

Para garantizar una democracia barrial real y evitar que los propietarios con mayor capital o más paneles solares dominen las asambleas, se aplica una regla estricta:

### 6.1. Regla "1 Miembro = 1 Voto Base"
* La identidad en la DApp se valida asociando cada wallet verificada a un vecino/hogar único.
* Todos los vecinos tienen **exactamente 1 Voto Base** de igual peso para la aprobación de propuestas del Presupuesto Participativo.
* Los tokens poseídos (`EnergyToken` o `CommunityCredit`) **no otorgan más poder de voto**, garantizando que las decisiones se tomen por consenso social y no por capital.

### 6.2. Presupuesto Participativo
1. **Propuesta:** Cualquier vecino puede presentar un proyecto (ej: *"Comprar un cortacésped eléctrico compartido"* o *"Instalar luces solares en la plaza"*).
2. **Votación:** Durante un período definido, cada miembro emite su voto único desde la DApp.
3. **Ejecución Automática:** Si la propuesta alcanza el quórum y la mayoría simple, el Smart Contract libera los fondos del Tesoro directamente al proveedor sin intervención humana.

---

## 7. Módulo de Verificación Móvil por Código QR

El código QR conecta los activos físicos con la blockchain mediante la cámara de los dispositivos móviles:

```
    [ Dispositivo Físico ]
 (Medidor / Herramienta / Batería)
            │
            │ QR pegado con deviceHash (bytes32)
            ▼
  [ App Móvil (Cámara Inspector / Vecino) ]
            │
            │ Escanea y firma con MetaMask Mobile
            ▼
[ Smart Contract: QRVerificationNode ]
            │
            │ Registra deviceHash y asigna IsCertified = true
            ▼
  [ Habilitado para Operar / Prestamo ]
```

### Casos de Uso QR:
1. **Auditoría de Inversores/Medidores:** El Inspector escanea el QR del panel solar y firma `certifyDevice(producer, deviceHash)` para certificar el hardware antes de permitir la acuñación de $kWh$. El contrato almacena solo el hash, no el identificador original.
2. **Préstamo de Herramientas:** El vecino escanea el QR pegado a una herramienta comunitaria para registrar el retiro y devolución en el contrato `SharedAssetNFT`.
3. **Pagos P2P Presenciales:** Escaneo directo entre celulares para transferir `EnergyTokens` o `CommunityCredits` cara a cara.

### Flujo móvil actual

El inspector puede abrir la DApp desde el navegador interno de MetaMask Mobile. La DApp solicita acceso a la cámara mediante `html5-qrcode`, lee el `deviceHash` y luego envía `certifyDevice` usando el proveedor inyectado por MetaMask. La transacción se confirma en MetaMask. El sitio debe servirse mediante HTTPS para que el navegador permita utilizar la cámara.

---

## 8. Diagrama de Arquitectura de Smart Contracts

```
┌──────────────────────────────────────────────────────────────────────────┐
│                            FRONTEND DAPP                                 │
│                                                                          │
│  ┌───────────────────────┐  ┌─────────────────────┐  ┌────────────────┐ │
│  │ Dashboard Energía     │  │ Banco de Tiempo &   │  │ Módulo DAO     │ │
│  │ (Generación / P2P)    │  │ Herramientas (QR)   │  │ (1 User = 1 V) │ │
│  └───────────┬───────────┘  └──────────┬──────────┘  └───────┬────────┘ │
│              │                         │                     │          │
│  ┌───────────┴─────────────────────────┴─────────────────────┴────────┐ │
│  │                 Auth Layer: MetaMask / SIWE                        │ │
│  └─────────────────────────────────────┬──────────────────────────────┘ │
└────────────────────────────────────────┼────────────────────────────────┘
                                         │ Web3 Provider (Ethers.js / Viem)
                                         ▼
┌──────────────────────────────────────────────────────────────────────────┐
│                   BLOCKCHAIN / SMART CONTRACTS LAYER                     │
│                                                                          │
│  ┌───────────────────┐    ┌────────────────────┐   ┌──────────────────┐  │
│  │ EnergyToken (20)  │    │ CommunityCred (20) │   │ GreenCert (721)  │  │
│  └─────────┬─────────┘    └─────────┬──────────┘   └────────┬─────────┘  │
│            │                        │                       │            │
│  ┌─────────┴────────────────────────┴───────────────────────┴─────────┐  │
│  │                       Energy & Services P2P Market                 │  │
│  └─────────┬────────────────────────┬───────────────────────┬─────────┘  │
│            │                        │                       │            │
│  ┌─────────┴─────────┐    ┌─────────┴──────────┐   ┌────────┴─────────┐  │
│  │ SharedAsset (1155)│    │ QRVerificationNode │   │ AutonomousDAO    │  │
│  └───────────────────┘    └────────────────────┘   └──────────────────┘  │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## 9. Stack Tecnológico

* **Smart Contracts:** Solidity v0.8.x, OpenZeppelin Contracts.
* **Red Blockchain:** Sepolia Testnet.
* **Frontend Web/Móvil:** React.js / Next.js.
* **Librerías Web3:** Ethers.js.
* **Lectura QR:** HTML5-QRCode para escaneo vía cámara del celular.
