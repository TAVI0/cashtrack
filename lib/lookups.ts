/**
 * lib/lookups.ts
 * CRUD helpers for the lookup_values table (payment_method, payment_type, document_type).
 */

import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from './db';
import { bumpVersion } from './dataVersion';

export interface LookupValue {
  id: string;
  kind: string;
  value: string;
  label: string;
  is_default: 0 | 1;
  sort_order: number;
}

export async function listLookups(kind: string): Promise<LookupValue[]> {
  const db = await getDb();
  return db.getAllAsync<LookupValue>(
    `SELECT * FROM lookup_values WHERE kind = ? AND deleted_at IS NULL ORDER BY sort_order ASC, label ASC`,
    [kind],
  );
}

export async function createLookup(
  kind: string,
  value: string,
  label: string,
): Promise<void> {
  const db = await getDb();
  const id = uuidv4();
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO lookup_values (id, kind, value, label, is_default, sort_order, updated_at)
     VALUES (?, ?, ?, ?, 0, 100, ?)`,
    [id, kind, value, label, now],
  );
  bumpVersion('catalog');
}

export async function updateLookup(
  id: string,
  patch: { value?: string; label?: string; sort_order?: number },
): Promise<void> {
  const db = await getDb();
  const cols = Object.keys(patch) as Array<keyof typeof patch>;
  if (cols.length === 0) return;
  const sets = cols.map((c) => `${c} = ?`).join(', ');
  const values: (string | number)[] = cols.map((c) => patch[c] as string | number);
  values.push(new Date().toISOString(), id);
  await db.runAsync(`UPDATE lookup_values SET ${sets}, updated_at = ? WHERE id = ?`, values);
  bumpVersion('catalog');
}

/** Borra (soft-delete) un lookup value — se propaga por sync como tombstone. */
export async function deleteLookup(id: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.runAsync(`UPDATE lookup_values SET deleted_at = ?, updated_at = ? WHERE id = ?`, [now, now, id]);
  bumpVersion('catalog');
}
