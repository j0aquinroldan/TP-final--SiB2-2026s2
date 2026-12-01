# Historial de reservas con filtros

## Por qué
`cancelReservation` borraba la reserva del storage y la estructura no tenía fechas, así que las cancelaciones y los tiempos solo existían en eventos. Siguiendo el patrón de `EnergyMarket` (ver [CAMBIOS_TRAZABILIDAD_MERCADO.md](CAMBIOS_TRAZABILIDAD_MERCADO.md)), la traza ahora vive en el storage.

## Contrato (`SharedAssetNFT`)
- Nuevo `ReservationRecord { id, assetId, slotId, reserver, status, createdAt, closedAt }`, append-only. `status`: `Reserved`, `Completed`, `Cancelled`.
- Se crea un registro en cada reserva; `cancelReservation` y `completeReservation` lo cierran (estado y `closedAt`). Siguen borrando la reserva viva para reabrir el slot.
- "En curso" y "Finalizada" no se guardan: dependen de la hora y la DApp los deriva de `slotId` y `slotDuration`.
- Lecturas paginadas: `reservationRecordCount()`, `reservationRecordCountOf(addr)`, `getReservationRecords(offset, limit)`, `getReservationRecordsOf(addr, offset, limit)`.
- No cambian las firmas de `reserve`, `reserveByHash`, `cancelReservation`, `completeReservation`, `getReservation`, `createAsset` ni los eventos.

## Redeploy
`SharedAssetNFT` es un contrato hoja: ningún otro contrato lo referencia, así que **no hay cascada**.
1. Desplegar `SharedAssetNFT(communityDAO, accessManager)` con la DAO definitiva y el AccessManager actuales.
2. Verificar `communityDAO()` y `accessManager()`.
3. Pegar la nueva dirección en `ADDRESSES.SharedAssetNFT` de `frontend/contracts.js`.
4. Se pierden activos, reservas y tokens de propiedad del contrato viejo: hay que volver a crear los activos con propuestas de la DAO (requieren quórum) y **reimprimir los QR**, que incluyen la dirección del contrato.

## Frontend
- `index.html`: tabla "Historial de Reservas" en la pestaña Espacios y Herramientas.
- `modules/reservations.js`: lee los registros paginados; "Mis reservas" también usa `getReservationRecordsOf` (se eliminó el escaneo de eventos y `CONFIG.reservationEventsFromBlock`).
- Filtros: alcance (mis reservas / historial completo), estado, activo y rango de fechas de creación, con contador "Mostrando X de Y". Cambiar un filtro solo vuelve a dibujar los datos ya cargados.
- La tabla ofrece Cancelar/Completar sobre las reservas propias cuando corresponde.
