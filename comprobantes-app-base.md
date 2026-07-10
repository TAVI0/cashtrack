# CashTrack — Base de proyecto (app de comprobantes)

> Documento de referencia para desarrollo y para contexto de IA.
> Actualizar cada vez que cambie una decisión de arquitectura.

---

## 1. Propósito

Aplicación móvil personal (escalable a multi-usuario) para capturar comprobantes de pago, extraer su información mediante IA, clasificarlos y llevar un registro financiero personal. Los comprobantes pueden ser recibos de sueldo, transferencias bancarias, pagos de Mercado Pago, facturas, tickets, etc.

---

## 2. Stack tecnológico

| Capa | Tecnología | Justificación |
|---|---|---|
| Mobile | React Native + Expo SDK 51+ | Cross-platform, conocimiento previo, Expo Go para iteración rápida |
| Base de datos local | SQLite vía `expo-sqlite` | Offline-first, sin servidor, migrable a PostgreSQL |
| Extracción IA | Claude API (`claude-sonnet-4-20250514`) con vision | Mejor calidad en documentos en español/Argentina, ~$0.003/comprobante |
| Notificaciones | `expo-notifications` | Recordatorios de pendientes locales |
| Sync nube (futuro) | Supabase (PostgreSQL + Storage + Auth) | Compatible con schema SQLite, multi-usuario, storage de imágenes |
| Secrets | `.env` local ignorado por git | API key hardcodeada en cliente por ahora; migrar a proxy serverless al escalar |

---

## 3. Configuración de entorno

```
# .env (nunca commitear, está en .gitignore)
EXPO_PUBLIC_ANTHROPIC_API_KEY=sk-ant-...
```

```
# .gitignore — agregar estas líneas
.env
.env.local
.env.*
```

> **Deuda técnica registrada:** cuando la app escale a multi-usuario, la API key debe moverse a un proxy serverless (Supabase Edge Functions o Cloudflare Workers). El cliente nunca debe exponer la key en producción pública.

---

## 4. Schema de base de datos

### Decisión sobre imágenes
**Recomendación: guardar imagen original.** El comprobante original es la fuente de verdad. Sin él no es posible verificar errores de extracción ni tener respaldo probatorio. El storage en nube es mínimo (~$0.02/GB/mes en Supabase). De momento la imagen no se guarda; el campo `image_uri` está preparado para incorporarlo cuando se decida.

---

### Tabla: `receipts` — registro principal del comprobante

```sql
CREATE TABLE receipts (
  id                  TEXT PRIMARY KEY,         -- UUID v4 generado en cliente
  created_at          TEXT NOT NULL,            -- ISO 8601, momento de carga
  updated_at          TEXT NOT NULL,            -- ISO 8601, última edición

  -- Datos temporales
  receipt_date        TEXT,                     -- Fecha del comprobante (ISO 8601)
  receipt_time        TEXT,                     -- Hora si está disponible (HH:MM)

  -- Datos económicos
  amount              REAL,                     -- Monto principal
  currency            TEXT DEFAULT 'ARS',       -- ARS, USD, etc.
  amount_usd          REAL,                     -- Equivalente en USD si aplica
  exchange_rate       REAL,                     -- Tipo de cambio usado

  -- Contraparte: la otra parte de la transacción (el usuario de la app es
  -- siempre una de las dos puntas). En ingresos/devoluciones es quien envió
  -- la plata; en egresos/ajustes es quien la recibió.
  counterparty_name    TEXT,                    -- Nombre o razón social
  counterparty_cuit    TEXT,                    -- CUIT/CUIL/DNI si figura
  counterparty_type    TEXT,                    -- 'persona' | 'empresa' | 'gobierno' | 'otro'
  counterparty_alias   TEXT,                    -- Alias CBU/CVU si figura
  counterparty_cbu     TEXT,                    -- CBU o CVU
  counterparty_bank    TEXT,                    -- Banco destino u origen
  counterparty_account TEXT,                    -- Número de cuenta si figura
  counterparty_address TEXT,                    -- Dirección si figura
  counterparty_phone   TEXT,
  counterparty_email   TEXT,

  -- Plataforma / rail por donde viaja la plata. NUNCA es la contraparte:
  -- MercadoPago, MODO, Galicia, Brubank, etc. son el medio, no la otra punta.
  payment_platform     TEXT,                    -- 'mercadopago' | 'modo' | 'galicia' | 'naranja' | 'brubank' | etc.

  -- Identificación del comprobante
  receipt_number      TEXT,                     -- Número de comprobante / transacción
  reference_code      TEXT,                     -- Código de referencia adicional
  payment_method      TEXT,                     -- 'transferencia' | 'debito' | 'credito' | 'efectivo' | 'qr' | etc.
  payment_type        TEXT,                     -- 'ingreso' | 'egreso' | 'devolucion' | 'ajuste'
  document_type       TEXT,                     -- 'factura' | 'recibo' | 'ticket' | 'comprobante_transferencia' | 'recibo_sueldo' | 'otro'

  -- Clasificación
  category            TEXT,                     -- Categoría principal (ver tabla categories)
  subcategory         TEXT,                     -- Subcategoría libre
  tags                TEXT,                     -- JSON array: ["uber","transporte","trabajo"]
  description         TEXT,                     -- Nota manual del usuario

  -- Estado de revisión
  status              TEXT DEFAULT 'pending',   -- 'pending' | 'confirmed' | 'ignored'
  ai_confidence       REAL,                     -- Score 0.0-1.0 de confianza de la IA
  ai_raw_response     TEXT,                     -- JSON crudo devuelto por Claude (debug)
  needs_review        INTEGER DEFAULT 1,        -- 1 si requiere confirmación manual

  -- Imagen (preparado, no activo aún)
  image_uri           TEXT,                     -- URI local o URL nube (null por ahora)
  image_hash          TEXT,                     -- Hash para deduplicación futura

  -- Datos extra extraídos que no encajan en campos anteriores
  extra_data          TEXT                      -- JSON libre para metadata adicional no estructurada
);
```

---

### Tabla: `categories` — categorías del usuario

```sql
CREATE TABLE categories (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  icon        TEXT,                -- nombre de icono (ej: 'car', 'home', 'food')
  color       TEXT,                -- hex color para UI
  is_default  INTEGER DEFAULT 0,   -- 1 = categoría del sistema, 0 = creada por usuario
  parent_id   TEXT                 -- para subcategorías jerárquicas
);
```

Categorías por defecto a insertar en seed:
- Alimentación, Transporte, Salud, Vivienda, Servicios, Entretenimiento, Indumentaria, Educación, Sueldo / Ingreso, Transferencia a familiar, Transferencia a amigo, Impuestos, Inversión, Otros

---

### Tags automáticas por Alias (migración v10 — reemplaza el intento de auto-learn de v9)

La tabla `aliases` (§ arriba, migración v5) tiene una columna `tags` (TEXT, JSON array).
El usuario asocia manualmente una o más tags a cada alias desde Configuración → Alias
(no hay aprendizaje automático ni keywords sembradas — decisión explícita del usuario:
"quiero la gestión de tags por alias manual, no que aprenda sola").

Al insertar un comprobante, `counterparty_name` se resuelve contra `alias_names` (igual que
para mostrar el alias en el detalle) y, si matchea un alias, sus `tags` configuradas se
auto-aplican como candidatas (mismo criterio previo: sólo se suman si matchean una tag real
existente). El usuario puede sacarlas en cualquier comprobante puntual sin que eso afecte
la configuración del alias. Ya NO se auto-matchea `category_suggestion`/`tags_suggestion` de
Claude — esos campos siguen viniendo en la extracción pero sólo se usan como referencia visual
en debug, no se aplican solos.
Ver `lib/aliasesRepo.ts` (`setAliasTags`, `getAliasTagsForName`).

---

### Resguardo automático de la DB pre-migración

Antes de aplicar migraciones pendientes sobre una base con datos (típico tras un
OTA que trae schema nuevo), `runMigrations` copia `cashtrack.db` a
`SQLite/backups/{timestamp}-v{versión}-cashtrack.db` (checkpoint del WAL previo
para snapshot consistente). Se retienen los últimos 5 backups. Best-effort: un
fallo del backup no bloquea la migración. Restauración: los backups son
importables desde Configuración → Datos. Ver `backupBeforeMigrations` en
`lib/db.ts`. Complementa (no reemplaza) la guardia del flujo de publicación
(`.claude/skills/ota-deploy/SKILL.md`): las migraciones destructivas requieren
aviso EN MAYÚSCULAS y confirmación del usuario antes de publicar.

### Cache de pantallas por versión de datos

`lib/dataVersion.ts` mantiene contadores en memoria (`receipts` / `catalog`)
que cada mutación de la capa repo bumpea. Historial, Stats e Inicio comparan el
snapshot de su última carga en cada focus y sólo refetchean si hubo un cambio
real; los refetch son silenciosos (sin spinner, la lista no se desmonta, el
scroll se preserva). El alias resolver es un cache compartido a nivel módulo
(una sola query por versión de catálogo para todas las cards). Sin patching
incremental de filas: con SQLite local el refetch es ~ms y el patching sólo
agregaría superficie de bugs.

---

### Tabla: `pending_reviews` — cola de comprobantes sin clasificar

```sql
CREATE TABLE pending_reviews (
  id              TEXT PRIMARY KEY,
  receipt_id      TEXT NOT NULL REFERENCES receipts(id),
  reason          TEXT,            -- Por qué está pendiente (ej: 'categoria_desconocida', 'monto_dudoso')
  created_at      TEXT NOT NULL,
  reminded_at     TEXT,            -- Última vez que se notificó al usuario
  reminder_count  INTEGER DEFAULT 0
);
```

---

### Tabla: `sync_log` — preparación para sync nube (futuro)

```sql
CREATE TABLE sync_log (
  id          TEXT PRIMARY KEY,
  table_name  TEXT NOT NULL,
  record_id   TEXT NOT NULL,
  action      TEXT NOT NULL,      -- 'insert' | 'update' | 'delete'
  synced      INTEGER DEFAULT 0,
  created_at  TEXT NOT NULL
);
```

---

## 5. Flujo principal de la aplicación

```
Usuario captura comprobante (imagen / PDF / texto)
        ↓
App envía a Claude API con prompt de extracción
        ↓
Claude devuelve JSON estructurado con todos los campos posibles
        ↓
App parsea y guarda en SQLite con status = 'pending'
        ↓
¿Confianza AI >= 0.85 y categoría reconocida?
    SÍ → status = 'confirmed', mostrar en listado
    NO → entra a pending_reviews, notificación push al usuario
        ↓
Usuario revisa, edita y confirma → status = 'confirmed'
```

---

## 6. Prompt de extracción para Claude

El prompt se envía con la imagen o texto del comprobante. Claude debe responder **únicamente con un JSON válido**, sin texto adicional.

```
Sos un asistente especializado en extraer información de comprobantes de pago argentinos.
Analizá el siguiente comprobante y extraé TODA la información disponible.
Respondé ÚNICAMENTE con un objeto JSON válido, sin explicaciones ni markdown.

El JSON debe seguir exactamente esta estructura (usá null para campos no encontrados):

{
  "receipt_date": "YYYY-MM-DD o null",
  "receipt_time": "HH:MM o null",
  "amount": número o null,
  "currency": "ARS|USD|otro o null",
  "amount_usd": número o null,
  "exchange_rate": número o null,

  "counterparty_name": "string o null",
  "counterparty_cuit": "string o null",
  "counterparty_type": "persona|empresa|gobierno|otro o null",
  "counterparty_alias": "string o null",
  "counterparty_cbu": "string o null",
  "counterparty_bank": "string o null",
  "counterparty_account": "string o null",
  "counterparty_address": "string o null",
  "counterparty_phone": "string o null",
  "counterparty_email": "string o null",

  "payment_platform": "mercadopago|naranja|brubank|hsbc|bbva|galicia|santander|uala|modo|otro o null",

  "receipt_number": "string o null",
  "reference_code": "string o null",
  "payment_method": "transferencia|debito|credito|efectivo|qr|otro o null",
  "payment_type": "ingreso|egreso|devolucion|ajuste o null",
  "document_type": "factura|recibo|ticket|comprobante_transferencia|recibo_sueldo|otro o null",

  "category_suggestion": "string o null",
  "tags_suggestion": ["array", "de", "strings"] o [],
  "confidence": número entre 0.0 y 1.0,
  "needs_review": true o false,
  "review_reason": "string explicando por qué necesita revisión, o null",

  "extra_data": {} o null
}
```

---

## 7. Estructura de carpetas del proyecto

```
/
├── app/                        # Expo Router screens
│   ├── (tabs)/
│   │   ├── index.tsx           # Dashboard / resumen
│   │   ├── capture.tsx         # Captura de comprobante
│   │   ├── history.tsx         # Listado con filtros
│   │   └── pending.tsx         # Cola de pendientes
│   └── receipt/[id].tsx        # Detalle / edición
├── components/
│   ├── ReceiptCard.tsx
│   ├── CategoryPicker.tsx
│   ├── PendingBadge.tsx
│   └── AmountDisplay.tsx
├── lib/
│   ├── db.ts                   # Inicialización SQLite y queries
│   ├── claude.ts               # Cliente Claude API
│   ├── extractReceipt.ts       # Lógica de extracción + parseo JSON
│   └── notifications.ts        # expo-notifications helpers
├── hooks/
│   ├── useReceipts.ts
│   └── usePending.ts
├── constants/
│   └── categories.ts           # Categorías por defecto
├── .env                        # API key (ignorado por git)
├── .gitignore
└── app.json
```

---

## 8. Dependencias principales

```bash
npx expo install expo-sqlite expo-notifications expo-image-picker expo-document-picker expo-file-system
npm install uuid @react-native-async-storage/async-storage
```

---

## 9. Decisiones pendientes / deuda técnica

| # | Decisión | Estado | Notas |
|---|---|---|---|
| 1 | Guardar imagen original del comprobante | Pendiente | Recomendado: sí. Campo `image_uri` ya en schema, desactivado por ahora |
| 2 | Migrar API key a proxy serverless | **Implementado (2026-07-10), pendiente de deploy** | Fase 1 del plan multiusuario: Edge Function `supabase/functions/extract` (modelo y max_tokens pineados server-side) + Supabase Auth con login en la app (`components/AuthGate.tsx`). Modo legacy (key en cliente) sigue activo hasta configurar `EXPO_PUBLIC_SUPABASE_URL/ANON_KEY`; después, rotar la key vieja. Setup: `supabase/README.md`. Registro público deshabilitado hasta la fase de créditos |
| 3 | Sync nube multi-usuario | Futuro (fase 2 del plan multiusuario) | Supabase Postgres + RLS. Tabla `sync_log` ya preparada |
| 4 | Cumplimiento Ley 25.326 (datos personales AR) | Pendiente (si hay multi-usuario) | No aplica mientras sea solo uso personal |
| 5 | Deduplicación de comprobantes | **Implementado (2026-07-10)** | Hash SHA-256 exacto pre-IA (`lib/imageHash.ts`, migración v11) + heurístico difuso `findRecentDuplicate` post-IA |
| 6 | Export a contador (CSV / PDF) | Futuro | Filtrar por rango de fechas y exportar |

---

## 10. Notas de contexto para IA

- El usuario habla español rioplatense.
- El contexto financiero es Argentina: pesos (ARS), CUIT/CUIL, CBU/CVU, alias, plataformas locales (MercadoPago, Naranja X, Brubank, Ualá, MODO).
- Los comprobantes pueden estar en imagen (foto de pantalla, foto de papel), PDF o texto copiado.
- La IA debe ser conservadora: si no está segura de un campo, devuelve `null` y activa `needs_review: true`.
- El threshold de confianza para auto-confirmar es `0.85`. Por debajo, va a revisión manual.
