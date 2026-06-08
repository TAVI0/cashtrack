# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Estado del repo

Este repo contiene **únicamente el documento de diseño** `comprobantes-app-base.md`. Todavía no hay código scaffoldeado. El proyecto Expo, las dependencias y la estructura de carpetas que se describen más abajo son el **estado objetivo**, no el actual. Cuando se pida empezar a construir, scaffoldear contra este diseño — no asumir que los archivos existen.

## Propósito

App móvil personal (pensada para escalar a multi-usuario) para capturar comprobantes de pago argentinos (recibos de sueldo, transferencias, MercadoPago, facturas, tickets), extraer datos estructurados vía Claude con visión, clasificarlos y llevar un registro financiero personal.

## Stack

- **Mobile**: React Native + Expo (SDK 51+), Expo Router
- **DB local**: SQLite vía `expo-sqlite` (offline-first; el schema está diseñado para migrar limpio a PostgreSQL/Supabase más adelante)
- **Extracción IA**: Claude API con visión. El doc menciona `claude-sonnet-4-20250514`, pero el alias más reciente de Sonnet es `claude-sonnet-4-6` — confirmar con el usuario antes de pinear un modelo en código.
- **Notificaciones**: `expo-notifications` (recordatorios locales para `pending_reviews`)
- **Secrets**: `.env` con `EXPO_PUBLIC_ANTHROPIC_API_KEY`. La key está **a sabiendas en el cliente por ahora**; la deuda técnica #2 es moverla detrás de un proxy serverless (Supabase Edge Functions / Cloudflare Workers) antes de cualquier release público o multi-usuario. No "arreglar" esto proactivamente sin hablarlo.

## Instalación (objetivo)

```bash
npx expo install expo-sqlite expo-notifications expo-image-picker expo-document-picker expo-file-system
npm install uuid @react-native-async-storage/async-storage
```

Una vez scaffoldeado, correr con `npx expo start`.

## Arquitectura

Flujo de punta a punta (ver §5 del doc de diseño):

```
captura (imagen / PDF / texto)
  → lib/claude.ts envía a Claude visión con el prompt de extracción del §6
  → lib/extractReceipt.ts parsea la respuesta JSON-only
  → insert en receipts (status='pending')
  → si ai_confidence >= 0.85 Y categoría reconocida → status='confirmed'
    si no → encolar en pending_reviews + push notification
  → usuario revisa/edita → status='confirmed'
```

Layout de carpetas objetivo (Expo Router):

- `app/(tabs)/` — `index` (dashboard), `capture`, `history`, `pending`
- `app/receipt/[id].tsx` — detalle / edición
- `lib/db.ts` — init de SQLite + queries; `lib/claude.ts` — cliente API; `lib/extractReceipt.ts` — prompt + parseo JSON; `lib/notifications.ts`
- `hooks/useReceipts.ts`, `hooks/usePending.ts`
- `constants/categories.ts` — seed de categorías por defecto

## Modelo de dominio — invariantes clave

El schema de `receipts` (§4) es la fuente de verdad y está diseñado deliberadamente ancho. Al extenderlo:

- **El contexto argentino es estructural**: CUIT/CUIL, CBU/CVU, alias, ARS y plataformas (MercadoPago, Naranja X, Brubank, Ualá, MODO, etc.) son ciudadanos de primera. No generalizarlos.
- **Counterparty es UNA sola contraparte** — el usuario de la app es siempre una de las dos puntas, y `counterparty_*` representa la otra (quien envió la plata en un ingreso, quien la recibió en un egreso). `payment_platform` es el rail (MercadoPago, MODO, Galicia…) — NUNCA va en counterparty.
- `status`: `pending | confirmed | ignored`. `needs_review` (int 0/1) es independiente y alimenta la cola `pending_reviews`.
- `payment_type`: `ingreso | egreso | devolucion | ajuste`. `document_type` y `payment_method` también son enums cerrados — ver §4 para los valores válidos.
- `tags` es un array JSON guardado como TEXT; `extra_data` es JSON libre en TEXT para lo que no encaje en una columna. Preferir agregar una columna real cuando un dato aparezca repetido en `extra_data`.
- `image_uri` y `image_hash` están **reservados pero inactivos** — el storage de imágenes está deliberadamente diferido (decisión #1). No cablear persistencia de imágenes sin confirmarlo.
- `sync_log` existe para preparar el sync con Supabase a futuro — sólo a nivel schema; sin código de sync todavía.
- Los IDs son UUID v4 generados en cliente. Los timestamps son strings ISO 8601.

## Contrato de extracción con Claude

`lib/extractReceipt.ts` tiene que respetar el contrato del §6 estrictamente:

- La respuesta es **JSON puro**, sin markdown, sin prosa. Si Claude devuelve cualquier otra cosa, tratarlo como falla de extracción.
- Todos los campos usan `null` (no string vacío) cuando faltan.
- `confidence` es float 0.0–1.0. El umbral de auto-confirmación es **0.85**.
- Cuando hay duda, el prompt le indica a Claude que ponga `needs_review: true` y explique en `review_reason`. Respetar esa señal — no auto-confirmar una fila con `needs_review: true` aunque la confianza sea alta.
- La respuesta JSON completa se guarda en `ai_raw_response` para debug — conservarla aún después de parsearla.

## Convenciones

- Idioma del usuario: **español rioplatense (voseo)**. Copy de UI y strings visibles tienen que coincidir. Los identificadores de código quedan en inglés.
- La moneda por defecto es `ARS`; `amount_usd` + `exchange_rate` se completan sólo cuando el comprobante muestra explícitamente el equivalente en USD.
- Al actualizar decisiones de arquitectura, **también actualizar el doc de diseño** (`comprobantes-app-base.md`) — está explícitamente declarado como referencia viva (encabezado del §).

## Decisiones abiertas (no resolverlas en silencio)

Ver §9 del doc. Las activas a tener presentes: activación del storage de imágenes (#1), migración de la API key a proxy (#2), sync con Supabase (#3), estrategia de deduplicación (#5), export a CSV/PDF (#6). Si una tarea toca alguna, plantear la decisión en vez de elegir por el usuario.
