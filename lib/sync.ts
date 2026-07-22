/**
 * lib/sync.ts
 * Motor de sync multi-dispositivo (datos, sin imágenes). Postgres/Supabase es
 * la fuente de verdad; SQLite local es cache offline-first.
 *
 * Estrategia: cursores por tabla en `sync_state` (push = filas locales con
 * updated_at > last_pushed_at; pull = filas remotas con updated_at >
 * last_pulled_at). Conflictos: last-write-wins por `updated_at` — mismo
 * usuario en sus propios dispositivos, no hace falta merge fino.
 *
 * `image_uri` (path de archivo local) NUNCA se pisa en un pull — cada
 * dispositivo mantiene su propia ruta a la imagen; `image_hash` sí viaja
 * porque sirve para dedup cross-device.
 *
 * `alias_names` no tiene id ni updated_at propios (PK compuesta), así que se
 * sincroniza como set completo por alias (delete+insert), no fila por fila.
 */

import { getDb } from './db';
import { supabase, isSupabaseConfigured } from './supabase';
import { getCurrentUserId } from './session';

interface SyncTableConfig {
  table: string;
  columns: string[];
  /** Columnas que nunca se pisan al aplicar un pull (quedan con el valor local). */
  pullExclude?: string[];
}

const SYNC_TABLES: SyncTableConfig[] = [
  {
    table: 'receipts',
    columns: [
      'id', 'created_at', 'updated_at', 'receipt_date', 'receipt_time',
      'amount', 'currency', 'amount_usd', 'exchange_rate',
      'counterparty_name', 'counterparty_cuit', 'counterparty_type', 'counterparty_alias',
      'counterparty_cbu', 'counterparty_bank', 'counterparty_account',
      'counterparty_address', 'counterparty_phone', 'counterparty_email',
      'payment_platform', 'receipt_number', 'reference_code', 'payment_method',
      'payment_type', 'document_type', 'category', 'subcategory', 'tags',
      'description', 'status', 'ai_confidence', 'ai_raw_response', 'needs_review',
      'image_uri', 'image_hash', 'extra_data', 'event_id',
      'ai_model', 'ai_input_tokens', 'ai_output_tokens', 'ai_cost_usd', 'ai_image_width',
      'deleted_at',
    ],
    pullExclude: ['image_uri'],
  },
  {
    table: 'tags',
    columns: ['id', 'name', 'color', 'is_default', 'sort_order', 'updated_at', 'deleted_at'],
  },
  {
    table: 'aliases',
    columns: ['id', 'alias', 'created_at', 'tags', 'updated_at', 'deleted_at'],
  },
  {
    table: 'events',
    columns: [
      'id', 'name', 'status', 'is_active', 'created_at', 'closed_at',
      'description', 'color', 'updated_at', 'deleted_at',
    ],
  },
  {
    table: 'budgets',
    columns: ['id', 'tag_name', 'amount', 'currency', 'created_at', 'updated_at', 'deleted_at'],
  },
  {
    table: 'recurring_reminders',
    columns: [
      'id', 'label', 'amount', 'day_of_month', 'tag_name', 'enabled',
      'last_reminded_month', 'created_at', 'updated_at', 'deleted_at',
    ],
  },
  {
    table: 'lookup_values',
    columns: ['id', 'kind', 'value', 'label', 'is_default', 'sort_order', 'updated_at', 'deleted_at'],
  },
];

export function isSyncEnabled(): boolean {
  return isSupabaseConfigured && !!getCurrentUserId();
}

let syncing = false;

/** Corre push+pull para todas las tablas sincronizables. No-op sin sesión. */
export async function runSync(): Promise<void> {
  if (!isSyncEnabled() || syncing) return;
  const userId = getCurrentUserId()!;
  syncing = true;
  try {
    for (const cfg of SYNC_TABLES) {
      try {
        await pushTable(cfg, userId);
        await pullTable(cfg, userId);
      } catch (err) {
        console.warn(`[sync] falló ${cfg.table}, se reintenta en la próxima corrida`, err);
      }
    }
    try {
      await syncAliasNames(userId);
    } catch (err) {
      console.warn('[sync] falló alias_names, se reintenta en la próxima corrida', err);
    }
  } finally {
    syncing = false;
  }
}

async function getCursor(table: string): Promise<{ pushed: string; pulled: string }> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ last_pushed_at: string; last_pulled_at: string }>(
    'SELECT last_pushed_at, last_pulled_at FROM sync_state WHERE table_name = ?',
    [table],
  );
  return {
    pushed: row?.last_pushed_at ?? '1970-01-01T00:00:00.000Z',
    pulled: row?.last_pulled_at ?? '1970-01-01T00:00:00.000Z',
  };
}

async function setCursor(table: string, field: 'last_pushed_at' | 'last_pulled_at', value: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`UPDATE sync_state SET ${field} = ? WHERE table_name = ?`, [value, table]);
}

async function pushTable(cfg: SyncTableConfig, userId: string): Promise<void> {
  const db = await getDb();
  const { pushed: cursor } = await getCursor(cfg.table);
  const rows = await db.getAllAsync<Record<string, unknown>>(
    `SELECT ${cfg.columns.join(', ')} FROM ${cfg.table} WHERE updated_at > ?`,
    [cursor],
  );
  if (rows.length === 0) return;

  const payload = rows.map((r) => ({ ...r, user_id: userId }));
  const { error } = await supabase!.from(cfg.table).upsert(payload, { onConflict: 'id' });
  if (error) throw error;

  const maxUpdatedAt = rows.reduce(
    (max, r) => ((r.updated_at as string) > max ? (r.updated_at as string) : max),
    cursor,
  );
  await setCursor(cfg.table, 'last_pushed_at', maxUpdatedAt);
}

async function pullTable(cfg: SyncTableConfig, userId: string): Promise<void> {
  const { pulled: cursor } = await getCursor(cfg.table);
  const { data, error } = await supabase!
    .from(cfg.table)
    .select(cfg.columns.join(', '))
    .eq('user_id', userId)
    .gt('updated_at', cursor)
    .order('updated_at', { ascending: true });
  if (error) throw error;
  if (!data || data.length === 0) return;

  const applyColumns = cfg.columns.filter((c) => !cfg.pullExclude?.includes(c));
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const row of data as unknown as Array<Record<string, unknown>>) {
      const placeholders = cfg.columns.map(() => '?').join(', ');
      const setClause = applyColumns
        .filter((c) => c !== 'id')
        .map((c) => `${c} = excluded.${c}`)
        .join(', ');
      await db.runAsync(
        `INSERT INTO ${cfg.table} (${cfg.columns.join(', ')}) VALUES (${placeholders})
         ON CONFLICT(id) DO UPDATE SET ${setClause}
         WHERE excluded.updated_at > ${cfg.table}.updated_at`,
        cfg.columns.map((c) => row[c] as string | number | null),
      );
    }
  });

  const maxUpdatedAt = (data as unknown as Array<{ updated_at: string }>).reduce(
    (max, r) => (r.updated_at > max ? r.updated_at : max),
    cursor,
  );
  await setCursor(cfg.table, 'last_pulled_at', maxUpdatedAt);
}

/**
 * `alias_names` no tiene id/updated_at propios — se sincroniza como set
 * completo por alias (delete+insert remoto, después delete+insert local),
 * no fila por fila. Barato: la cantidad de alias es chica en uso personal.
 */
async function syncAliasNames(userId: string): Promise<void> {
  const db = await getDb();
  const localAliases = await db.getAllAsync<{ id: string }>('SELECT id FROM aliases WHERE deleted_at IS NULL');

  // Push: el set local de cada alias reemplaza al remoto.
  for (const { id: aliasId } of localAliases) {
    const names = await db.getAllAsync<{ name_normalized: string; original_name: string }>(
      'SELECT name_normalized, original_name FROM alias_names WHERE alias_id = ?',
      [aliasId],
    );
    await supabase!.from('alias_names').delete().eq('alias_id', aliasId).eq('user_id', userId);
    if (names.length > 0) {
      const { error } = await supabase!.from('alias_names').insert(
        names.map((n) => ({ ...n, alias_id: aliasId, user_id: userId })),
      );
      if (error) throw error;
    }
  }

  // Pull: el set remoto de cada alias (del usuario) reemplaza al local.
  const { data, error } = await supabase!.from('alias_names').select('alias_id, name_normalized, original_name').eq('user_id', userId);
  if (error) throw error;
  const byAlias = new Map<string, Array<{ name_normalized: string; original_name: string }>>();
  for (const row of (data ?? []) as Array<{ alias_id: string; name_normalized: string; original_name: string }>) {
    const list = byAlias.get(row.alias_id) ?? [];
    list.push({ name_normalized: row.name_normalized, original_name: row.original_name });
    byAlias.set(row.alias_id, list);
  }
  await db.withTransactionAsync(async () => {
    for (const [aliasId, names] of byAlias) {
      await db.runAsync('DELETE FROM alias_names WHERE alias_id = ?', [aliasId]);
      for (const n of names) {
        await db.runAsync(
          'INSERT OR IGNORE INTO alias_names (alias_id, name_normalized, original_name) VALUES (?, ?, ?)',
          [aliasId, n.name_normalized, n.original_name],
        );
      }
    }
  });
}

/** Timestamp más reciente entre todos los cursores — para mostrar "última sync" en Ajustes. */
export async function getLastSyncedAt(): Promise<string | null> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ last_pushed_at: string; last_pulled_at: string }>(
    'SELECT last_pushed_at, last_pulled_at FROM sync_state',
  );
  let max: string | null = null;
  for (const r of rows) {
    for (const v of [r.last_pushed_at, r.last_pulled_at]) {
      if (v && v !== '1970-01-01T00:00:00.000Z' && (!max || v > max)) max = v;
    }
  }
  return max;
}
