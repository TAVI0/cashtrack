/**
 * lib/aliasesRepo.ts
 * CRUD para alias y sus nombres asociados (tablas v5).
 *
 * Modelo: un alias ("Luz") tiene N nombres asociados ("EDENOR S.A.",
 * "EDENOR SUCURSAL 4", ...). La detección es case-insensitive sobre el
 * nombre trimmed; guardamos también el original para mostrarlo en UI.
 */

import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from './db';

export interface Alias {
  id: string;
  alias: string;
  created_at: string;
}

export interface AliasWithNames extends Alias {
  names: { name_normalized: string; original_name: string }[];
}

export function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export async function listAliases(): Promise<AliasWithNames[]> {
  const db = await getDb();
  const aliases = await db.getAllAsync<Alias>(
    `SELECT * FROM aliases ORDER BY alias COLLATE NOCASE ASC`,
    [],
  );
  const result: AliasWithNames[] = [];
  for (const a of aliases) {
    const names = await db.getAllAsync<{ name_normalized: string; original_name: string }>(
      `SELECT name_normalized, original_name FROM alias_names WHERE alias_id = ? ORDER BY original_name ASC`,
      [a.id],
    );
    result.push({ ...a, names });
  }
  return result;
}

export async function createAlias(alias: string): Promise<Alias> {
  const db = await getDb();
  const id = uuidv4();
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO aliases (id, alias, created_at) VALUES (?, ?, ?)`,
    [id, alias.trim(), now],
  );
  return { id, alias: alias.trim(), created_at: now };
}

export async function renameAlias(id: string, newAlias: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`UPDATE aliases SET alias = ? WHERE id = ?`, [newAlias.trim(), id]);
}

export async function deleteAlias(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`DELETE FROM aliases WHERE id = ?`, [id]);
  // alias_names cascade via FK
}

export async function addNameToAlias(aliasId: string, name: string): Promise<void> {
  const db = await getDb();
  const normalized = normalizeName(name);
  if (!normalized) return;
  await db.runAsync(
    `INSERT OR REPLACE INTO alias_names (alias_id, name_normalized, original_name) VALUES (?, ?, ?)`,
    [aliasId, normalized, name.trim()],
  );
}

export async function removeNameFromAlias(aliasId: string, normalized: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `DELETE FROM alias_names WHERE alias_id = ? AND name_normalized = ?`,
    [aliasId, normalized],
  );
}

/**
 * Resolver in-memory para usar desde la lista de comprobantes sin pegarle a DB
 * por cada render. Construilo una vez con buildAliasResolver y reusalo.
 */
export type AliasResolver = (name: string | null | undefined) => string | null;

export async function buildAliasResolver(): Promise<AliasResolver> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ name_normalized: string; alias: string }>(
    `SELECT an.name_normalized, a.alias
     FROM alias_names an
     JOIN aliases a ON a.id = an.alias_id`,
    [],
  );
  const map = new Map<string, string>();
  for (const r of rows) map.set(r.name_normalized, r.alias);
  return (name) => {
    if (!name) return null;
    return map.get(normalizeName(name)) ?? null;
  };
}
