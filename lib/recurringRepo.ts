/**
 * lib/recurringRepo.ts
 * CRUD helpers for `recurring_reminders` (migration v8) + the pure
 * next-occurrence date calculation used to schedule notifications.
 *
 * IMPORTANT: recurring reminders NEVER create receipts. They only fire a local
 * notification reminding the user to load the expense manually.
 */

import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from './db';
import { bumpVersion } from './dataVersion';

export interface RecurringReminder {
  id: string;
  label: string;
  amount: number | null;
  day_of_month: number;
  tag_name: string | null;
  enabled: 0 | 1;
  last_reminded_month: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecurringInput {
  label: string;
  amount?: number | null;
  day_of_month: number;
  tag_name?: string | null;
}

/** All reminders ordered by day of month. */
export async function listRecurring(): Promise<RecurringReminder[]> {
  const db = await getDb();
  return db.getAllAsync<RecurringReminder>(
    `SELECT * FROM recurring_reminders WHERE deleted_at IS NULL ORDER BY day_of_month ASC, label COLLATE NOCASE ASC`,
    [],
  );
}

/** Only enabled reminders (used by the scheduler). */
export async function listEnabledRecurring(): Promise<RecurringReminder[]> {
  const db = await getDb();
  return db.getAllAsync<RecurringReminder>(
    `SELECT * FROM recurring_reminders WHERE enabled = 1 AND deleted_at IS NULL ORDER BY day_of_month ASC`,
    [],
  );
}

export async function createRecurring(input: RecurringInput): Promise<RecurringReminder> {
  const db = await getDb();
  const id = uuidv4();
  const now = new Date().toISOString();
  const day = clampDay(input.day_of_month);
  await db.runAsync(
    `INSERT INTO recurring_reminders
       (id, label, amount, day_of_month, tag_name, enabled, last_reminded_month, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, NULL, ?, ?)`,
    [id, input.label.trim(), input.amount ?? null, day, input.tag_name ?? null, now, now],
  );
  const created = await db.getFirstAsync<RecurringReminder>(
    `SELECT * FROM recurring_reminders WHERE id = ?`,
    [id],
  );
  if (!created) throw new Error('createRecurring: insert succeeded but row not found');
  bumpVersion('catalog');
  return created;
}

export async function updateRecurring(
  id: string,
  patch: Partial<Pick<RecurringReminder, 'label' | 'amount' | 'day_of_month' | 'tag_name' | 'enabled' | 'last_reminded_month'>>,
): Promise<void> {
  const db = await getDb();
  const keys = Object.keys(patch) as Array<keyof typeof patch>;
  if (keys.length === 0) return;
  const sets = keys.map((k) => `${k} = ?`).join(', ');
  const values = keys.map((k) => {
    const v = patch[k];
    if (k === 'day_of_month' && typeof v === 'number') return clampDay(v);
    return v ?? null;
  }) as (string | number | null)[];
  values.push(new Date().toISOString(), id);
  await db.runAsync(
    `UPDATE recurring_reminders SET ${sets}, updated_at = ? WHERE id = ?`,
    values,
  );
  bumpVersion('catalog');
}

/** Borra (soft-delete) un recordatorio — se propaga por sync como tombstone. */
export async function deleteRecurring(id: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.runAsync(`UPDATE recurring_reminders SET deleted_at = ?, updated_at = ? WHERE id = ?`, [now, now, id]);
  bumpVersion('catalog');
}

// ---------------------------------------------------------------------------
// Pure helpers (no DB — fully testable)
// ---------------------------------------------------------------------------

/** Clamps an arbitrary day-of-month input into the valid 1..31 range. */
export function clampDay(day: number): number {
  if (!Number.isFinite(day)) return 1;
  return Math.min(31, Math.max(1, Math.round(day)));
}

/**
 * Computes the next occurrence Date for a monthly reminder at `dayOfMonth`,
 * at `hour`:00 local time.
 *  - If that day/time still lies in the future this month → this month.
 *  - If it already passed (or is now) → next month.
 *  - `dayOfMonth` is clamped to the target month's last day, so 31 in February
 *    resolves to the 28th/29th.
 */
export function nextReminderDate(dayOfMonth: number, from: Date = new Date(), hour = 10): Date {
  const day = clampDay(dayOfMonth);

  const build = (year: number, monthIndex: number): Date => {
    const lastDay = new Date(year, monthIndex + 1, 0).getDate();
    const targetDay = Math.min(day, lastDay);
    return new Date(year, monthIndex, targetDay, hour, 0, 0, 0);
  };

  const thisMonth = build(from.getFullYear(), from.getMonth());
  if (thisMonth.getTime() > from.getTime()) return thisMonth;
  return build(from.getFullYear(), from.getMonth() + 1);
}
