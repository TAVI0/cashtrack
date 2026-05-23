/**
 * lib/categoriesRepo.ts
 * CRUD helpers for the categories table.
 */

import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from './db';

export interface Category {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  is_default: 0 | 1;
  parent_id: string | null;
}

export async function listCategories(): Promise<Category[]> {
  const db = await getDb();
  return db.getAllAsync<Category>(
    `SELECT * FROM categories ORDER BY name ASC`,
    [],
  );
}

export async function createCategory(data: {
  name: string;
  icon?: string;
  color?: string;
}): Promise<string> {
  const db = await getDb();
  const id = uuidv4();
  await db.runAsync(
    `INSERT INTO categories (id, name, icon, color, is_default, parent_id)
     VALUES (?, ?, ?, ?, 0, NULL)`,
    [id, data.name, data.icon ?? null, data.color ?? null],
  );
  return id;
}

export async function updateCategory(
  id: string,
  patch: { name?: string; icon?: string; color?: string },
): Promise<void> {
  const db = await getDb();
  const cols = Object.keys(patch) as Array<keyof typeof patch>;
  if (cols.length === 0) return;
  const sets = cols.map((c) => `${c} = ?`).join(', ');
  const values: (string | null)[] = cols.map((c) => patch[c] ?? null);
  values.push(id);
  await db.runAsync(`UPDATE categories SET ${sets} WHERE id = ?`, values);
}

export async function deleteCategory(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`DELETE FROM categories WHERE id = ?`, [id]);
}
