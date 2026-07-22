/**
 * lib/db.ts
 * Database initialization, migration ladder, and singleton accessor.
 * Uses expo-sqlite async API (SDK 51+).
 */

import * as SQLite from 'expo-sqlite';
import * as FileSystem from 'expo-file-system/legacy';
import { DEFAULT_CATEGORIES } from '../constants/categories';

type SQLiteDatabase = SQLite.SQLiteDatabase;

// Memoized singleton — cache the IN-FLIGHT promise so concurrent callers
// during boot share the same init (avoids "no transaction is active" and
// NullPointerException races when getDb() is called from multiple screens
// before migrations finish).
let _dbPromise: Promise<SQLiteDatabase> | null = null;

/** Nombre del archivo SQLite. Vive en `${documentDirectory}SQLite/${DB_NAME}`. */
export const DB_NAME = 'cashtrack.db';

async function openAndMigrate(): Promise<SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');
  await runMigrations(db);
  return db;
}

/**
 * Detects the specific expo-sqlite error that happens when the JS-side
 * reference to the database has been invalidated (Fast Refresh, module reload,
 * native module restart). The message contains things like:
 *   "cannot be cast to type class expo.modules.sqlite.NativeDatabase"
 *   "doesn't contain valid id"
 *   "SharedObject"
 */
function isStaleDbError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('NativeDatabase') ||
    msg.includes('SharedObject') ||
    msg.includes("doesn't contain valid id")
  );
}

export async function getDb(): Promise<SQLiteDatabase> {
  if (_dbPromise === null) {
    _dbPromise = openAndMigrate().catch((err) => {
      _dbPromise = null; // allow retry on failure
      throw err;
    });
  }
  try {
    const db = await _dbPromise;
    // Cheap liveness check — if the native handle was invalidated by a
    // module reload / Fast Refresh, this throws with a SharedObject error
    // and we transparently reopen.
    await db.getFirstAsync('SELECT 1');
    return db;
  } catch (err) {
    if (!isStaleDbError(err)) throw err;
    console.warn('[db] handle quedó inválido, reabriendo…');
    _dbPromise = null;
    return getDb();
  }
}

/**
 * Convenience wrapper used for boot-time smoke check in _layout.tsx.
 */
export async function initDb(): Promise<void> {
  await getDb();
}

/**
 * Cierra el handle nativo y resetea el singleton. Necesario antes de
 * reemplazar el archivo de la base en disco (import). El próximo `getDb()`
 * reabre desde cero y vuelve a correr la escalera de migraciones.
 */
export async function closeDb(): Promise<void> {
  if (_dbPromise === null) return;
  try {
    const db = await _dbPromise;
    await db.closeAsync();
  } catch {
    // El handle ya podía estar inválido — no importa, igual lo descartamos.
  } finally {
    _dbPromise = null;
  }
}

// ---------------------------------------------------------------------------
// Migration ladder
// ---------------------------------------------------------------------------

interface Migration {
  version: number;
  up: (db: SQLiteDatabase) => Promise<void>;
}

const MIGRATIONS: Migration[] = [
  { version: 1, up: migrateV1 },
  { version: 2, up: migrateV2 },
  { version: 3, up: migrateV3 },
  { version: 4, up: migrateV4 },
  { version: 5, up: migrateV5 },
  { version: 6, up: migrateV6 },
  { version: 7, up: migrateV7 },
  { version: 8, up: migrateV8 },
  { version: 9, up: migrateV9 },
  { version: 10, up: migrateV10 },
  { version: 11, up: migrateV11 },
  { version: 12, up: migrateV12 },
  { version: 13, up: migrateV13 },
  { version: 14, up: migrateV14 },
  { version: 15, up: migrateV15 },
  { version: 16, up: migrateV16 },
];

// ---------------------------------------------------------------------------
// Backup automático pre-migración
// ---------------------------------------------------------------------------

const BACKUPS_DIR = `${FileSystem.documentDirectory}SQLite/backups/`;
const BACKUPS_TO_KEEP = 5;

/**
 * Copia `cashtrack.db` a SQLite/backups/ ANTES de correr migraciones nuevas
 * (típicamente tras una actualización OTA que trae schema nuevo). El nombre
 * arranca con el timestamp ISO para que el orden lexicográfico sea
 * cronológico. Best-effort: si falla se loguea y la migración continúa —
 * mejor app funcionando que app bloqueada por un backup fallido.
 */
async function backupBeforeMigrations(
  db: SQLiteDatabase,
  currentVersion: number,
): Promise<void> {
  try {
    // Volcamos el WAL al archivo principal para copiar un snapshot consistente
    // (somos la única conexión y todavía no escribimos nada).
    await db.execAsync('PRAGMA wal_checkpoint(FULL);').catch(() => null);

    const dbPath = `${FileSystem.documentDirectory}SQLite/${DB_NAME}`;
    const info = await FileSystem.getInfoAsync(dbPath);
    if (!info.exists) return;

    await FileSystem.makeDirectoryAsync(BACKUPS_DIR, { intermediates: true }).catch(() => null);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    await FileSystem.copyAsync({
      from: dbPath,
      to: `${BACKUPS_DIR}${stamp}-v${currentVersion}-cashtrack.db`,
    });

    // Retención: conservar sólo los últimos BACKUPS_TO_KEEP.
    const files = await FileSystem.readDirectoryAsync(BACKUPS_DIR);
    const backups = files.filter((f) => f.endsWith('-cashtrack.db')).sort();
    while (backups.length > BACKUPS_TO_KEEP) {
      const oldest = backups.shift()!;
      await FileSystem.deleteAsync(`${BACKUPS_DIR}${oldest}`, { idempotent: true });
    }
    console.log(`[db] backup pre-migración creado (v${currentVersion})`);
  } catch (err) {
    console.warn('[db] backup pre-migración falló (se continúa igual):', err);
  }
}

async function runMigrations(db: SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>(
    'PRAGMA user_version',
  );
  const currentVersion = row?.user_version ?? 0;

  // Hay migraciones pendientes sobre una base con datos → resguardo primero.
  // currentVersion === 0 es instalación fresca: no hay nada que respaldar.
  const latest = MIGRATIONS[MIGRATIONS.length - 1].version;
  if (currentVersion > 0 && currentVersion < latest) {
    await backupBeforeMigrations(db, currentVersion);
  }

  for (const migration of MIGRATIONS) {
    if (migration.version > currentVersion) {
      await db.withTransactionAsync(async () => {
        await migration.up(db);
      });
      // PRAGMA user_version must be set outside the transaction — some
      // expo-sqlite builds silently ignore PRAGMA writes within a tx.
      await db.execAsync(`PRAGMA user_version = ${migration.version}`);
    }
  }
}

async function migrateV1(db: SQLiteDatabase): Promise<void> {
  // Create all 4 tables
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS receipts (
      id                  TEXT PRIMARY KEY,
      created_at          TEXT NOT NULL,
      updated_at          TEXT NOT NULL,
      receipt_date        TEXT,
      receipt_time        TEXT,
      amount              REAL,
      currency            TEXT DEFAULT 'ARS',
      amount_usd          REAL,
      exchange_rate       REAL,
      issuer_name         TEXT,
      issuer_cuit         TEXT,
      issuer_type         TEXT,
      issuer_platform     TEXT,
      issuer_address      TEXT,
      issuer_phone        TEXT,
      issuer_email        TEXT,
      recipient_name      TEXT,
      recipient_cuit      TEXT,
      recipient_alias     TEXT,
      recipient_cbu       TEXT,
      recipient_bank      TEXT,
      recipient_account   TEXT,
      recipient_type      TEXT,
      receipt_number      TEXT,
      reference_code      TEXT,
      payment_method      TEXT,
      payment_type        TEXT,
      document_type       TEXT,
      category            TEXT,
      subcategory         TEXT,
      tags                TEXT,
      description         TEXT,
      status              TEXT DEFAULT 'pending',
      ai_confidence       REAL,
      ai_raw_response     TEXT,
      needs_review        INTEGER DEFAULT 1,
      image_uri           TEXT,
      image_hash          TEXT,
      extra_data          TEXT
    );

    CREATE TABLE IF NOT EXISTS categories (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      icon        TEXT,
      color       TEXT,
      is_default  INTEGER DEFAULT 0,
      parent_id   TEXT
    );

    CREATE TABLE IF NOT EXISTS pending_reviews (
      id              TEXT PRIMARY KEY,
      receipt_id      TEXT NOT NULL REFERENCES receipts(id),
      reason          TEXT,
      created_at      TEXT NOT NULL,
      reminded_at     TEXT,
      reminder_count  INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS sync_log (
      id          TEXT PRIMARY KEY,
      table_name  TEXT NOT NULL,
      record_id   TEXT NOT NULL,
      action      TEXT NOT NULL,
      synced      INTEGER DEFAULT 0,
      created_at  TEXT NOT NULL
    );
  `);

  // Seed default categories — INSERT OR IGNORE for idempotency
  for (const cat of DEFAULT_CATEGORIES) {
    await db.runAsync(
      'INSERT OR IGNORE INTO categories (id, name, icon, color, is_default, parent_id) VALUES (?, ?, ?, ?, 1, NULL)',
      [cat.id, cat.name, cat.icon, cat.color],
    );
  }
}

async function migrateV2(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS lookup_values (
      id         TEXT PRIMARY KEY,
      kind       TEXT NOT NULL,
      value      TEXT NOT NULL,
      label      TEXT NOT NULL,
      is_default INTEGER DEFAULT 0,
      sort_order INTEGER DEFAULT 100,
      UNIQUE(kind, value)
    );
  `);

  // Seed defaults
  const seedData: Array<{ kind: string; value: string; label: string; order: number }> = [
    // payment_method
    { kind: 'payment_method', value: 'transferencia', label: 'Transferencia', order: 1 },
    { kind: 'payment_method', value: 'debito',        label: 'Débito',        order: 2 },
    { kind: 'payment_method', value: 'credito',       label: 'Crédito',       order: 3 },
    { kind: 'payment_method', value: 'efectivo',      label: 'Efectivo',      order: 4 },
    { kind: 'payment_method', value: 'qr',            label: 'QR',            order: 5 },
    { kind: 'payment_method', value: 'otro',          label: 'Otro',          order: 6 },
    // payment_type
    { kind: 'payment_type', value: 'ingreso',    label: 'Ingreso',    order: 1 },
    { kind: 'payment_type', value: 'egreso',     label: 'Egreso',     order: 2 },
    { kind: 'payment_type', value: 'devolucion', label: 'Devolución', order: 3 },
    { kind: 'payment_type', value: 'ajuste',     label: 'Ajuste',     order: 4 },
    // document_type
    { kind: 'document_type', value: 'factura',                  label: 'Factura',                  order: 1 },
    { kind: 'document_type', value: 'recibo',                   label: 'Recibo',                   order: 2 },
    { kind: 'document_type', value: 'ticket',                   label: 'Ticket',                   order: 3 },
    { kind: 'document_type', value: 'comprobante_transferencia',label: 'Comp. transferencia',       order: 4 },
    { kind: 'document_type', value: 'recibo_sueldo',            label: 'Recibo de sueldo',         order: 5 },
    { kind: 'document_type', value: 'otro',                     label: 'Otro',                     order: 6 },
  ];

  for (const row of seedData) {
    await db.runAsync(
      `INSERT OR IGNORE INTO lookup_values (id, kind, value, label, is_default, sort_order)
       VALUES (?, ?, ?, ?, 1, ?)`,
      [`lv-${row.kind}-${row.value}`, row.kind, row.value, row.label, row.order],
    );
  }
}

/**
 * Migration v3 — repair `receipts.category` values that were saved as the
 * category ID (e.g. "cat-transporte") instead of the human-readable name.
 * Walks the categories table and rewrites matching rows.
 */
async function migrateV3(db: SQLiteDatabase): Promise<void> {
  const cats = await db.getAllAsync<{ id: string; name: string }>(
    'SELECT id, name FROM categories',
  );
  for (const c of cats) {
    await db.runAsync(
      'UPDATE receipts SET category = ? WHERE category = ?',
      [c.name, c.id],
    );
  }
}

/**
 * Migration v4 — introduce the `tags` table for multi-select tag support.
 * Seeds it with the 14 default categories. Also migrates existing receipts:
 * any receipt with a `category` set but empty `tags` gets that category as its
 * first tag.
 */
async function migrateV4(db: SQLiteDatabase): Promise<void> {
  // Create tags table
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS tags (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      color      TEXT,
      is_default INTEGER DEFAULT 0,
      sort_order INTEGER DEFAULT 100
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_tags_name_nocase ON tags(name COLLATE NOCASE);
  `);

  // Seed from DEFAULT_CATEGORIES — INSERT OR IGNORE for idempotency
  const { DEFAULT_CATEGORIES: cats } = require('../constants/categories') as { DEFAULT_CATEGORIES: Array<{ id: string; name: string; color: string }> };
  for (let i = 0; i < cats.length; i++) {
    const cat = cats[i];
    await db.runAsync(
      `INSERT OR IGNORE INTO tags (id, name, color, is_default, sort_order) VALUES (?, ?, ?, 1, ?)`,
      [cat.id, cat.name, cat.color, i + 1],
    );
  }

  // Migrate data: receipts with a category but no tags → set tags = ["category_name"]
  await db.execAsync(
    `UPDATE receipts
     SET tags = '["' || replace(category, '"', '\\"') || '"]'
     WHERE category IS NOT NULL
       AND category != ''
       AND (tags IS NULL OR tags = '[]' OR tags = '' OR tags = 'null')`,
  );
}

/**
 * Migration v6 — collapse `issuer_*` + `recipient_*` into a single
 * `counterparty_*` model, and rename `issuer_platform` → `payment_platform`.
 *
 * The user opted to discard pre-existing receipts rather than migrate them
 * (the legacy data had Claude mis-mapping platforms like MercadoPago into
 * `issuer_name`, which would corrupt the new schema). So we DELETE all rows
 * before reshaping the table.
 */
async function migrateV6(db: SQLiteDatabase): Promise<void> {
  // Wipe legacy rows (and dependent pending_reviews) — see header comment.
  await db.execAsync(`DELETE FROM pending_reviews; DELETE FROM receipts;`);

  // Drop legacy columns. expo-sqlite SDK 51 ships SQLite >= 3.39 → DROP COLUMN supported.
  const LEGACY_COLUMNS = [
    'issuer_name', 'issuer_cuit', 'issuer_type', 'issuer_platform',
    'issuer_address', 'issuer_phone', 'issuer_email',
    'recipient_name', 'recipient_cuit', 'recipient_alias',
    'recipient_cbu', 'recipient_bank', 'recipient_account', 'recipient_type',
  ];
  for (const col of LEGACY_COLUMNS) {
    await db.execAsync(`ALTER TABLE receipts DROP COLUMN ${col};`);
  }

  // Add counterparty + payment_platform columns.
  const NEW_COLUMNS = [
    'counterparty_name TEXT',
    'counterparty_cuit TEXT',
    'counterparty_type TEXT',
    'counterparty_alias TEXT',
    'counterparty_cbu TEXT',
    'counterparty_bank TEXT',
    'counterparty_account TEXT',
    'counterparty_address TEXT',
    'counterparty_phone TEXT',
    'counterparty_email TEXT',
    'payment_platform TEXT',
  ];
  for (const col of NEW_COLUMNS) {
    await db.execAsync(`ALTER TABLE receipts ADD COLUMN ${col};`);
  }
}

async function migrateV5(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS aliases (
      id         TEXT PRIMARY KEY,
      alias      TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_aliases_alias_nocase ON aliases(alias COLLATE NOCASE);

    CREATE TABLE IF NOT EXISTS alias_names (
      alias_id        TEXT NOT NULL REFERENCES aliases(id) ON DELETE CASCADE,
      name_normalized TEXT NOT NULL,
      original_name   TEXT NOT NULL,
      PRIMARY KEY (alias_id, name_normalized)
    );
    CREATE INDEX IF NOT EXISTS idx_alias_names_lookup ON alias_names(name_normalized);
  `);
}

/**
 * Migration v7 — monthly budgets per tag.
 * Keyed by `tag_name` (case-insensitive unique) to match how receipts store
 * tags (a JSON array of names). One budget = one tag's monthly limit.
 */
async function migrateV7(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS budgets (
      id         TEXT PRIMARY KEY,
      tag_name   TEXT NOT NULL,
      amount     REAL NOT NULL,
      currency   TEXT DEFAULT 'ARS',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_tag_nocase ON budgets(tag_name COLLATE NOCASE);
  `);
}

/**
 * Migration v8 — recurring expense reminders.
 * These NEVER auto-create receipts; they only drive a local notification on
 * `day_of_month` reminding the user to load the expense manually.
 * `last_reminded_month` ('YYYY-MM') guards against double-firing.
 */
async function migrateV8(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS recurring_reminders (
      id                  TEXT PRIMARY KEY,
      label               TEXT NOT NULL,
      amount              REAL,
      day_of_month        INTEGER NOT NULL,
      tag_name            TEXT,
      enabled             INTEGER NOT NULL DEFAULT 1,
      last_reminded_month TEXT,
      created_at          TEXT NOT NULL,
      updated_at          TEXT NOT NULL
    );
  `);
}

/**
 * Migration v9 — tabla `alias_tags`: aprende qué tags corresponden a cada
 * alias/contraparte (ej: "verduleria.pepe" → ["Comida y bebida"]) para
 * autocompletar tags en futuros comprobantes con ese mismo alias.
 * Se siembra con algunos matcheos comunes por palabra clave del alias.
 */
async function migrateV9(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS alias_tags (
      alias      TEXT PRIMARY KEY COLLATE NOCASE,
      tags       TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Seed de keywords comunes → tag por defecto (nombres de DEFAULT_CATEGORIES).
  // El usuario puede sacar la tag sugerida si no corresponde; además, cada
  // vez que confirma tags sobre un alias exacto, esa asociación se refuerza
  // (ver lib/aliasTags.ts::learnAliasTags).
  const now = new Date().toISOString();
  const seeds: Array<{ keyword: string; tag: string }> = [
    { keyword: 'supermercado', tag: 'Alimentación' },
    { keyword: 'verduleria', tag: 'Alimentación' },
    { keyword: 'verdulería', tag: 'Alimentación' },
    { keyword: 'almacen', tag: 'Alimentación' },
    { keyword: 'almacén', tag: 'Alimentación' },
    { keyword: 'dietetica', tag: 'Alimentación' },
    { keyword: 'dietética', tag: 'Alimentación' },
    { keyword: 'carniceria', tag: 'Alimentación' },
    { keyword: 'carnicería', tag: 'Alimentación' },
    { keyword: 'panaderia', tag: 'Alimentación' },
    { keyword: 'panadería', tag: 'Alimentación' },
    { keyword: 'internet', tag: 'Servicios' },
    { keyword: 'fibra', tag: 'Servicios' },
    { keyword: 'telefonia', tag: 'Servicios' },
    { keyword: 'telefonía', tag: 'Servicios' },
    { keyword: 'luz', tag: 'Servicios' },
    { keyword: 'gas', tag: 'Servicios' },
  ];
  for (const seed of seeds) {
    await db.runAsync(
      `INSERT OR IGNORE INTO alias_tags (alias, tags, created_at, updated_at) VALUES (?, ?, ?, ?)`,
      [seed.keyword, JSON.stringify([seed.tag]), now, now],
    );
  }
}

/**
 * Migration v10 — reemplaza el auto-tagging por keyword/aprendizaje (v9) por
 * asociación MANUAL: cada `alias` (tabla `aliases`, gestionada desde
 * Configuración → Alias) tiene ahora su propia columna `tags`. El usuario
 * elige a mano qué tags corresponden a cada alias; no se aprende solo.
 */
async function migrateV10(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`ALTER TABLE aliases ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';`);
  await db.execAsync(`DROP TABLE IF EXISTS alias_tags;`);
}

/** Índice para el lookup de duplicados exactos por hash de imagen. */
async function migrateV11(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(
    `CREATE INDEX IF NOT EXISTS idx_receipts_image_hash ON receipts(image_hash);`,
  );
}

/**
 * Eventos: agrupar comprobantes por ocasión (cumple, salida, viaje).
 * status open|closed (cerrado = archivado, reabrible); is_active marca EL
 * evento de hoy (a lo sumo uno — invariante que mantiene eventsRepo).
 * Aditiva: no toca datos existentes.
 */
async function migrateV12(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS events (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      status      TEXT NOT NULL DEFAULT 'open',
      is_active   INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL,
      closed_at   TEXT
    );
  `);
  await db.execAsync(`ALTER TABLE receipts ADD COLUMN event_id TEXT;`);
  await db.execAsync(
    `CREATE INDEX IF NOT EXISTS idx_receipts_event ON receipts(event_id);`,
  );
}

/** Descripción breve del evento (se muestra en el menú de long-press). Aditiva. */
async function migrateV13(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`ALTER TABLE events ADD COLUMN description TEXT;`);
}

/**
 * Tracking de costos de IA por comprobante: modelo, tokens, costo snapshot en
 * USD y ancho al que se envió la imagen. Aditiva.
 */
async function migrateV14(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`ALTER TABLE receipts ADD COLUMN ai_model TEXT;`);
  await db.execAsync(`ALTER TABLE receipts ADD COLUMN ai_input_tokens INTEGER;`);
  await db.execAsync(`ALTER TABLE receipts ADD COLUMN ai_output_tokens INTEGER;`);
  await db.execAsync(`ALTER TABLE receipts ADD COLUMN ai_cost_usd REAL;`);
  await db.execAsync(`ALTER TABLE receipts ADD COLUMN ai_image_width INTEGER;`);
}

/**
 * Color del evento (hex de la paleta de lib/eventColors.ts). NULL = tono
 * accent por defecto. Aditiva.
 */
async function migrateV15(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`ALTER TABLE events ADD COLUMN color TEXT;`);
}

/**
 * Prepara el schema local para sync multi-dispositivo (datos, sin imágenes):
 * - `deleted_at` (soft-delete) en toda tabla sincronizable — un DELETE físico
 *   es invisible para un cursor `updated_at >`, así que los borrados pasan a
 *   ser tombstones.
 * - `updated_at` en las tablas que todavía no lo tenían, con backfill.
 * - `sync_state`: cursores locales de push/pull por tabla (reemplaza en la
 *   práctica a `sync_log`, que queda sin tocar por las dudas).
 * Aditiva — no borra ni reshapea nada existente.
 */
async function migrateV16(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`ALTER TABLE receipts ADD COLUMN deleted_at TEXT;`);

  await db.execAsync(`ALTER TABLE tags ADD COLUMN deleted_at TEXT;`);
  await db.execAsync(`ALTER TABLE tags ADD COLUMN updated_at TEXT;`);
  await db.execAsync(`UPDATE tags SET updated_at = COALESCE(updated_at, datetime('now'));`);

  await db.execAsync(`ALTER TABLE aliases ADD COLUMN deleted_at TEXT;`);
  await db.execAsync(`ALTER TABLE aliases ADD COLUMN updated_at TEXT;`);
  await db.execAsync(`UPDATE aliases SET updated_at = COALESCE(updated_at, created_at, datetime('now'));`);

  await db.execAsync(`ALTER TABLE events ADD COLUMN deleted_at TEXT;`);
  await db.execAsync(`ALTER TABLE events ADD COLUMN updated_at TEXT;`);
  await db.execAsync(`UPDATE events SET updated_at = COALESCE(updated_at, created_at, datetime('now'));`);

  await db.execAsync(`ALTER TABLE budgets ADD COLUMN deleted_at TEXT;`);
  await db.execAsync(`ALTER TABLE recurring_reminders ADD COLUMN deleted_at TEXT;`);

  await db.execAsync(`ALTER TABLE lookup_values ADD COLUMN deleted_at TEXT;`);
  await db.execAsync(`ALTER TABLE lookup_values ADD COLUMN updated_at TEXT;`);
  await db.execAsync(`UPDATE lookup_values SET updated_at = COALESCE(updated_at, datetime('now'));`);

  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS sync_state (
      table_name      TEXT PRIMARY KEY,
      last_pushed_at  TEXT NOT NULL DEFAULT '1970-01-01T00:00:00.000Z',
      last_pulled_at  TEXT NOT NULL DEFAULT '1970-01-01T00:00:00.000Z'
    );
  `);
  const SYNCABLE_TABLES = [
    'receipts', 'tags', 'aliases', 'events',
    'budgets', 'recurring_reminders', 'lookup_values',
  ];
  for (const table of SYNCABLE_TABLES) {
    await db.runAsync(`INSERT OR IGNORE INTO sync_state (table_name) VALUES (?)`, [table]);
  }
}
