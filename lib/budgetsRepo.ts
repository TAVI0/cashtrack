/**
 * lib/budgetsRepo.ts
 * CRUD helpers for the `budgets` table (migration v7).
 * A budget is a monthly spending limit for a single tag, keyed by tag name
 * (case-insensitive). Spend is attributed FULL per tag, consistent with the
 * stats model (see aggregateSpendByTag in lib/receipts.ts).
 */

import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from './db';
import { bumpVersion } from './dataVersion';

export interface Budget {
  id: string;
  tag_name: string;
  amount: number;
  currency: string | null;
  created_at: string;
  updated_at: string;
}

/** All budgets ordered by tag name. */
export async function listBudgets(): Promise<Budget[]> {
  const db = await getDb();
  return db.getAllAsync<Budget>(
    `SELECT * FROM budgets WHERE deleted_at IS NULL ORDER BY tag_name COLLATE NOCASE ASC`,
    [],
  );
}

/**
 * Creates or updates the budget for a tag (case-insensitive match on tag_name).
 * Passing amount <= 0 deletes the budget instead.
 */
export async function upsertBudget(tagName: string, amount: number): Promise<void> {
  const db = await getDb();
  const name = tagName.trim();
  if (!name) return;

  const now = new Date().toISOString();

  if (!(amount > 0)) {
    await db.runAsync(
      `UPDATE budgets SET deleted_at = ?, updated_at = ? WHERE tag_name = ? COLLATE NOCASE`,
      [now, now, name],
    );
    bumpVersion('catalog');
    return;
  }

  // Ojo: matchea también budgets soft-borrados con el mismo tag_name (la
  // columna es UNIQUE) — reviven en vez de chocar con la constraint.
  const existing = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM budgets WHERE tag_name = ? COLLATE NOCASE LIMIT 1`,
    [name],
  );

  if (existing) {
    await db.runAsync(
      `UPDATE budgets SET amount = ?, updated_at = ?, deleted_at = NULL WHERE id = ?`,
      [amount, now, existing.id],
    );
  } else {
    await db.runAsync(
      `INSERT INTO budgets (id, tag_name, amount, currency, created_at, updated_at)
       VALUES (?, ?, ?, 'ARS', ?, ?)`,
      [uuidv4(), name, amount, now, now],
    );
  }
  bumpVersion('catalog');
}

/** Borra (soft-delete) un budget por id — se propaga por sync como tombstone. */
export async function deleteBudget(id: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.runAsync(`UPDATE budgets SET deleted_at = ?, updated_at = ? WHERE id = ?`, [now, now, id]);
  bumpVersion('catalog');
}
