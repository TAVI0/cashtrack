/**
 * lib/tagsRepo.ts
 * CRUD helpers for the `tags` table (introduced in migration v4).
 */

import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from './db';
import { bumpVersion } from './dataVersion';

export interface Tag {
  id: string;
  name: string;
  color: string | null;
  is_default: number;
  sort_order: number;
}

/** All tags ordered by sort_order ASC, then name ASC. */
export async function listTags(): Promise<Tag[]> {
  const db = await getDb();
  return db.getAllAsync<Tag>(
    `SELECT * FROM tags WHERE deleted_at IS NULL ORDER BY sort_order ASC, name ASC`,
    [],
  );
}

/** Case-insensitive exact match. Returns null if not found. */
export async function findTagByName(name: string): Promise<Tag | null> {
  const db = await getDb();
  return db.getFirstAsync<Tag>(
    `SELECT * FROM tags WHERE LOWER(name) = LOWER(?) AND deleted_at IS NULL LIMIT 1`,
    [name],
  ) ?? null;
}

/** Creates a new tag. Throws if the name already exists (UNIQUE constraint). */
export async function createTag(args: { name: string; color?: string }): Promise<Tag> {
  const db = await getDb();
  const id = uuidv4();
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO tags (id, name, color, is_default, sort_order, updated_at) VALUES (?, ?, ?, 0, 100, ?)`,
    [id, args.name.trim(), args.color ?? null, now],
  );
  const created = await findTagByName(args.name.trim());
  if (!created) throw new Error('createTag: insert succeeded but row not found');
  bumpVersion('catalog');
  return created;
}

/**
 * Returns the existing tag (case-insensitive) or creates it if missing.
 * Useful para sumar a la lista global cuando el usuario acepta una sugerencia
 * o cuando el flujo de captura matchea texto libre.
 */
export async function findOrCreateTag(name: string): Promise<Tag> {
  const trimmed = name.trim();
  const existing = await findTagByName(trimmed);
  if (existing) return existing;
  return createTag({ name: trimmed });
}

/** Partial update of name, color, or sort_order. */
export async function updateTag(
  id: string,
  patch: Partial<Pick<Tag, 'name' | 'color' | 'sort_order'>>,
): Promise<void> {
  const db = await getDb();
  const keys = Object.keys(patch) as Array<keyof typeof patch>;
  if (keys.length === 0) return;
  const sets = keys.map((k) => `${k} = ?`).join(', ');
  const values = keys.map((k) => patch[k] ?? null) as (string | number | null)[];
  values.push(new Date().toISOString(), id);
  await db.runAsync(`UPDATE tags SET ${sets}, updated_at = ? WHERE id = ?`, values);
  bumpVersion('catalog');
}

/** Borra (soft-delete) un tag por id — se propaga por sync como tombstone. */
export async function deleteTag(id: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.runAsync(`UPDATE tags SET deleted_at = ?, updated_at = ? WHERE id = ?`, [now, now, id]);
  bumpVersion('catalog');
}
