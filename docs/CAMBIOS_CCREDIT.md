# Cambios de CommunityCredit

- `CommunityCredit` ahora permite comprar y vender CCREDIT contra ETH a una tasa fija de **1 ETH = 10.000 CCREDIT**. La compra requiere `CONSUMER_ROLE`; el mint respeta `maxSupply`.
- Se actualizó el ABI del frontend para el constructor, los getters, `buyTokens()`, `sellTokens()` y sus eventos.
- Se agregó la pestaña **Comprar CCREDIT**, con saldo, tasa, supply disponible y una estimación previa. La compra se firma mediante el flujo habitual de confirmación de transacciones.
- Antes de habilitar la compra, la interfaz valida Sepolia, el bytecode y los datos del token y del `AccessManager`. Si no coinciden, bloquea el envío de ETH.
- Al confirmarse una compra, se refrescan en paralelo los saldos de **Comprar CCREDIT** y **Servicios Barriales**.
- Cada GreenCertificate habilita un canje único de **100 CCREDIT**. El contrato valida la propiedad actual del NFT, y el panel de Certificados muestra el estado del bono y permite reclamarlo.
- El ABI de `CommunityCredit` incluye `redeemGreenCertificate`, `certificateRedeemed`, `CCREDIT_PER_CERTIFICATE` y la dirección del `GreenCertificate` configurado.

La dirección del despliegue de Sepolia se configura en `frontend/contracts.js`; debe actualizarse al volver a desplegar el contrato.
