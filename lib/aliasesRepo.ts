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
import { parseTags, serializeTags } from './json';
import { bumpVersion } from './dataVersion';

export interface Alias {
  id: string;
  alias: string;
  created_at: string;
  tags: string[];
}

export interface AliasWithNames extends Alias {
  names: { name_normalized: string; original_name: string }[];
}

export function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export async function listAliases(): Promise<AliasWithNames[]> {
  const db = await getDb();
  const aliases = await db.getAllAsync<{ id: string; alias: string; created_at: string; tags: string | null }>(
    `SELECT * FROM aliases WHERE deleted_at IS NULL ORDER BY alias COLLATE NOCASE ASC`,
    [],
  );
  const result: AliasWithNames[] = [];
  for (const a of aliases) {
    const names = await db.getAllAsync<{ name_normalized: string; original_name: string }>(
      `SELECT name_normalized, original_name FROM alias_names WHERE alias_id = ? ORDER BY original_name ASC`,
      [a.id],
    );
    result.push({ ...a, tags: parseTags(a.tags), names });
  }
  return result;
}

export async function createAlias(alias: string): Promise<Alias> {
  const db = await getDb();
  const id = uuidv4();
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO aliases (id, alias, created_at, tags, updated_at) VALUES (?, ?, ?, ?, ?)`,
    [id, alias.trim(), now, serializeTags([]), now],
  );
  bumpVersion('catalog');
  return { id, alias: alias.trim(), created_at: now, tags: [] };
}

export async function renameAlias(id: string, newAlias: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`UPDATE aliases SET alias = ?, updated_at = ? WHERE id = ?`, [newAlias.trim(), new Date().toISOString(), id]);
  bumpVersion('catalog');
}

/** Reemplaza el set completo de tags asociadas a un alias (no es un merge). */
export async function setAliasTags(id: string, tags: string[]): Promise<void> {
  const db = await getDb();
  await db.runAsync(`UPDATE aliases SET tags = ?, updated_at = ? WHERE id = ?`, [serializeTags(tags), new Date().toISOString(), id]);
  bumpVersion('catalog');
}

/** Borra (soft-delete) un alias — se propaga por sync como tombstone. */
export async function deleteAlias(id: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.runAsync(`UPDATE aliases SET deleted_at = ?, updated_at = ? WHERE id = ?`, [now, now, id]);
  await db.runAsync(`DELETE FROM alias_names WHERE alias_id = ?`, [id]);
  bumpVersion('catalog');
}

export async function addNameToAlias(aliasId: string, name: string): Promise<void> {
  const db = await getDb();
  const normalized = normalizeName(name);
  if (!normalized) return;
  await db.runAsync(
    `INSERT OR REPLACE INTO alias_names (alias_id, name_normalized, original_name) VALUES (?, ?, ?)`,
    [aliasId, normalized, name.trim()],
  );
  bumpVersion('catalog');
}

export async function removeNameFromAlias(aliasId: string, normalized: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `DELETE FROM alias_names WHERE alias_id = ? AND name_normalized = ?`,
    [aliasId, normalized],
  );
  bumpVersion('catalog');
}

/**
 * Devuelve las tags configuradas manualmente (Configuración → Alias) para el
 * alias al que resuelve `name` (case-insensitive), o [] si no matchea ninguno.
 * Se usa en la captura para auto-aplicar las tags que el usuario asoció al
 * alias — reemplaza el auto-learn anterior.
 */
export async function getAliasTagsForName(name: string | null | undefined): Promise<string[]> {
  const trimmed = name?.trim();
  if (!trimmed) return [];
  const db = await getDb();
  const row = await db.getFirstAsync<{ tags: string | null }>(
    `SELECT a.tags as tags
     FROM alias_names an
     JOIN aliases a ON a.id = an.alias_id
     WHERE an.name_normalized = ?`,
    [normalizeName(trimmed)],
  );
  return row ? parseTags(row.tags) : [];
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
