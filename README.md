# CashTrack

App móvil personal (pensada para escalar a multi-usuario) para capturar comprobantes de pago argentinos, extraer sus datos con IA y llevar un registro financiero propio — offline-first, sin backend obligatorio.

## Qué hace

- Captura comprobantes (foto, imagen, PDF o texto): recibos de sueldo, transferencias bancarias, pagos de MercadoPago, facturas, tickets.
- Extrae los datos estructurados (monto, fecha, contraparte, CUIT/CBU/alias, plataforma de pago, categoría) usando Claude con visión.
- Clasifica automáticamente y arma una cola de revisión (`pending_reviews`) para los casos de baja confianza, con notificaciones locales.
- Lleva estadísticas, eventos (agrupación de gastos por ocasión), presupuestos, transacciones recurrentes y export de datos (CSV/JSON).
- Sync opcional multi-dispositivo vía Supabase (sin imágenes todavía).

## Tecnologías

- **React Native + Expo SDK 56**, Expo Router (file-based routing)
- **TypeScript**
- **SQLite** (`expo-sqlite`) como base local, offline-first
- **Claude API** (Anthropic) con visión, para extracción de datos de comprobantes
- **Supabase** (`@supabase/supabase-js`) para sync multi-dispositivo
- **Expo Notifications** para recordatorios de pendientes
- **Expo Secure Store** para manejo de secrets en cliente
- **Jest** + `jest-expo` para testing
- **EAS** (`eas-cli`) para builds y OTA updates

## Arquitectura

```
captura (imagen / PDF / texto)
  → lib/claude.ts envía a Claude con visión
  → lib/extractReceipt.ts parsea la respuesta JSON
  → insert en receipts (status='pending')
  → ai_confidence >= 0.85 y categoría reconocida → status='confirmed'
    si no → cola pending_reviews + notificación push
  → usuario revisa/edita → status='confirmed'
```

Carpetas principales:

- `app/(tabs)/` — dashboard, historial, estadísticas, configuración
- `app/receipt/[id].tsx` — detalle y edición de comprobante
- `lib/db.ts` — SQLite + queries; `lib/claude.ts` — cliente de extracción IA; `lib/sync.ts` — sync con Supabase
- `supabase/` — configuración del backend de sync

## Estado

Proyecto personal en desarrollo activo. El dominio está pensado con contexto argentino como ciudadano de primera clase (CUIT/CUIL, CBU/CVU, alias, ARS, MercadoPago/MODO/Naranja X/Brubank/Ualá). Ver `comprobantes-app-base.md` para el diseño completo y las decisiones de arquitectura abiertas (storage de imágenes, proxy de API key, deduplicación).

## Desarrollo

```bash
npm install
npx expo start
npm test
```
