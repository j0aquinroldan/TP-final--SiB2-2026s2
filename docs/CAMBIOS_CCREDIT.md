# Cambios de CommunityCredit

## Compra y venta de CCREDIT contra ETH

- `CommunityCredit` permite comprar y vender CCREDIT contra ETH a una tasa fija de **1 ETH = 10.000 CCREDIT** (`TOKENS_PER_ETH`). Ambas operaciones exigen `CONSUMER_ROLE` (modificador `onlyConsumer`, que consulta el `CommunityAccessManager`).
- `buyTokens()` es `payable`: acuña `msg.value * TOKENS_PER_ETH` al comprador, respetando `maxSupply`. El ETH queda en el contrato como reserva.
- `sellTokens(amount)` hace el camino inverso: quema solo los tokens que corresponden a un número entero de wei de salida (sin pérdida por redondeo) y paga desde la reserva de ETH del contrato. Revierte si la reserva no alcanza.
- Se actualizó el ABI del frontend para el constructor, los getters, `buyTokens()`, `sellTokens()` y sus eventos (`TokensPurchased`, `TokensSold`).

## Pestaña "Comprar CCREDIT"

- La pestaña muestra saldo, tasa, supply disponible (`maxSupply - totalSupply`) y una estimación previa de los CCREDIT a recibir. La compra se firma mediante el flujo habitual de confirmación de transacciones.
- Antes de habilitar la compra, la interfaz valida la red (Sepolia), que haya bytecode en la dirección configurada, el nombre, el símbolo, los decimales y la tasa del token, y que el `AccessManager` referenciado sea el que usa la DApp. Si algo no coincide, bloquea el envío de ETH y lo explica en pantalla.
- Al confirmarse una compra, se refrescan en paralelo los saldos de **Comprar CCREDIT** y **Servicios Barriales**.
- **La venta (`sellTokens`) no tiene interfaz**: solo se puede invocar desde Remix o el explorador. La pestaña cubre únicamente la compra.

## Bono por GreenCertificate

- Cada `GreenCertificate` habilita un canje único de **100 CCREDIT** (`CCREDIT_PER_CERTIFICATE`). El contrato valida la propiedad actual del NFT con `ownerOf`, marca el certificado como canjeado y acuña el bono, siempre dentro de `maxSupply`.
- El canje se registra en `certificateRedeemedBy[certificate][tokenId]`, indexado por **contrato + tokenId**: si se cambia el `GreenCertificate`, los IDs del nuevo (que arrancan de nuevo en 1) no chocan con los ya canjeados del anterior. `certificateRedeemed(tokenId)` sigue existiendo como lectura sobre el certificado vigente.
- `greenCertificate` no es `immutable`: el `owner` (y la DAO cuando tome el ownership) puede reapuntarlo con `setGreenCertificate(address)`, lo que evita redeployar el CCREDIT —y perder saldos, reserva de ETH y servicios— cada vez que cambia el certificado. Emite `GreenCertificateUpdated`.
- El panel de Certificados muestra, por cada NFT, si el bono ya fue reclamado y el botón para reclamarlo; al confirmarse, refresca la galería, el panel de compra y el saldo de servicios.
- El ABI de `CommunityCredit` incluye `redeemGreenCertificate`, `certificateRedeemed`, `certificateRedeemedBy`, `CCREDIT_PER_CERTIFICATE`, `greenCertificate` y `setGreenCertificate`.

## Despliegue

La dirección del despliegue de Sepolia se configura en [`frontend/contracts.js`](../frontend/contracts.js) y debe actualizarse al volver a desplegar el contrato. El constructor recibe `(initialSupply, maxSupply, accessManager, greenCertificate)`, con los dos supplies expresados en tokens enteros (el contrato los multiplica por `10 ** 18`).
