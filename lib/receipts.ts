import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from './db';
import { serializeTags, serializeExtraData, parseTags, parseExtraData } from './json';
import { findTagByName } from './tagsRepo';
import type { ExtractedReceipt, Receipt, Status } from './types';

// ---------------------------------------------------------------------------
// Status decision (pure function — fully testable without DB)
// ---------------------------------------------------------------------------

/**
 * Determines the initial status of a receipt based on Claude's extraction result.
 *
 * Rules (deterministic, ADR-3 updated for tags):
 *  1. `needs_review === true`  → always pending, regardless of confidence.
 *  2. `confidence >= 0.85`
 *     AND `hasMatchedTags === true`
 *     AND `needs_review !== true`  → confirmed/0.
 *  3. Everything else           → pending/1.
 *
 * `needs_review === null | undefined` is treated as NOT true (conservative:
 * falls to the confidence check rather than automatically triggering review).
 * `hasMatchedTags` must be resolved by the caller before calling this function.
 */
export function decideStatus(
  args: { confidence: number; needs_review: boolean | null | undefined; hasMatchedTags: boolean },
): { status: Status; needsReview: 0 | 1 } {
  if (args.needs_review === true) {
    return { status: 'pending', needsReview: 1 };
  }
  if (args.confidence >= 0.85 && args.hasMatchedTags) {
    return { status: 'confirmed', needsReview: 0 };
  }
  return { status: 'pending', needsReview: 1 };
}

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------

/**
 * Inserts a new receipt (and, if needed, a `pending_reviews` row) in a
 * single transaction. Returns id + computed status + needs_review flag.
 */
export async function insertReceipt(
  extracted: ExtractedReceipt,
  opts: { imageUri?: string; imageHash?: string; description?: string } = {},
): Promise<{ id: string; status: 'pending' | 'confirmed' | 'ignored'; needsReview: 0 | 1 }> {
  const db = await getDb();
  const id = uuidv4();
  const now = new Date().toISOString();
  const aiRaw = JSON.stringify(extracted);

  // Build candidate tag names from Claude's suggestions.
  // We normalize (trim) each candidate and look it up in the tags table
  // (case-insensitive). Only matched tags are persisted; unmatched are silently
  // discarded — the user can assign them manually from the detail screen.
  const rawCandidates: string[] = [
    ...(extracted.category_suggestion ? [extracted.category_suggestion] : []),
    ...(extracted.tags_suggestion ?? []),
  ].map((s) => s.trim()).filter(Boolean);

  // También miramos la nota del usuario (opts.description): cada palabra y la
  // frase completa pueden matchear una tag. Esto permite que escribir
  // "Transporte" como nota al capturar el comprobante sume la tag Transporte
  // automáticamente.
  if (opts.description) {
    const note = opts.description.trim();
    if (note) {
      rawCandidates.push(note);
      for (const word of note.split(/[\s,;.\-/|]+/)) {
        const w = word.trim();
        if (w.length > 1) rawCandidates.push(w);
      }
    }
  }

  const matchedTagNames: string[] = [];
  for (const candidate of rawCandidates) {
    const tag = await findTagByName(candidate);
    if (tag && !matchedTagNames.includes(tag.name)) {
      matchedTagNames.push(tag.name);
    }
  }

  // Normalize payment_type: legacy values devolucion/ajuste from Claude → egreso
  const rawPaymentType = extracted.payment_type;
  const normalizedPaymentType =
    rawPaymentType === 'devolucion' || rawPaymentType === 'ajuste'
      ? 'egreso'
      : rawPaymentType;

  // decideStatus gates on whether at least one tag was matched.
  const { status, needsReview } = decideStatus({
    confidence: extracted.confidence,
    needs_review: extracted.needs_review,
    hasMatchedTags: matchedTagNames.length > 0,
  });

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO receipts (
        id, created_at, updated_at,
        receipt_date, receipt_time,
        amount, currency, amount_usd, exchange_rate,
        issuer_name, issuer_cuit, issuer_type, issuer_platform,
        issuer_address, issuer_phone, issuer_email,
        recipient_name, recipient_cuit, recipient_alias,
        recipient_cbu, recipient_bank, recipient_account, recipient_type,
        receipt_number, reference_code,
        payment_method, payment_type, document_type,
        category, subcategory, tags, description,
        status, ai_confidence, ai_raw_response, needs_review,
        image_uri, image_hash, extra_data
      ) VALUES (
        ?, ?, ?,
        ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?
      )`,
      [
        id, now, now,
        extracted.receipt_date, extracted.receipt_time,
        extracted.amount, extracted.currency ?? 'ARS', extracted.amount_usd, extracted.exchange_rate,
        extracted.issuer_name, extracted.issuer_cuit, extracted.issuer_type, extracted.issuer_platform,
        extracted.issuer_address, extracted.issuer_phone, extracted.issuer_email,
        extracted.recipient_name, extracted.recipient_cuit, extracted.recipient_alias,
        extracted.recipient_cbu, extracted.recipient_bank, extracted.recipient_account, extracted.recipient_type,
        extracted.receipt_number, extracted.reference_code,
        extracted.payment_method, normalizedPaymentType, extracted.document_type,
        null, null, serializeTags(matchedTagNames), opts.description ?? null,
        status, extracted.confidence, aiRaw, needsReview,
        opts.imageUri ?? null, opts.imageHash ?? null,
        serializeExtraData(extracted.extra_data ?? {}),
      ],
    );

    if (needsReview === 1) {
      const reviewReason = extracted.review_reason ?? 'needs_review';
      await db.runAsync(
        `INSERT INTO pending_reviews (id, receipt_id, reason, created_at, reminder_count)
         VALUES (?, ?, ?, ?, 0)`,
        [uuidv4(), id, reviewReason, now],
      );
    }
  });

  return { id, status, needsReview };
}

/** Returns a single receipt by id, with tags and extra_data deserialized. */
export async function getReceipt(id: string): Promise<Receipt | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<Record<string, unknown>>(
    'SELECT * FROM receipts WHERE id = ?',
    [id],
  );
  if (!row) return null;
  return hydrateRow(row);
}

/**
 * Returns a paginated list of receipts, optionally filtered by status.
 * Always returns an array (never null).
 */
export async function listReceipts(
  opts: { status?: Status; limit?: number; offset?: number } = {},
): Promise<Receipt[]> {
  const db = await getDb();
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (opts.status !== undefined) {
    conditions.push('status = ?');
    params.push(opts.status);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const sql = `SELECT * FROM receipts ${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`;
  params.push(opts.limit ?? 50, opts.offset ?? 0);

  const rows = await db.getAllAsync<Record<string, unknown>>(sql, params as import('expo-sqlite').SQLiteBindParams);
  return rows.map(hydrateRow);
}

/**
 * Applies a partial patch to an existing receipt.
 * Always updates `updated_at`. Throws if the receipt does not exist.
 */
export async function updateReceipt(id: string, patch: Partial<Receipt>): Promise<void> {
  const db = await getDb();

  const WHITELIST = new Set<string>([
    'receipt_date', 'receipt_time', 'amount', 'currency', 'amount_usd', 'exchange_rate',
    'issuer_name', 'issuer_cuit', 'issuer_type', 'issuer_platform',
    'issuer_address', 'issuer_phone', 'issuer_email',
    'recipient_name', 'recipient_cuit', 'recipient_alias',
    'recipient_cbu', 'recipient_bank', 'recipient_account', 'recipient_type',
    'receipt_number', 'reference_code', 'payment_method', 'payment_type', 'document_type',
    'category', 'subcategory', 'tags', 'description',
    'status', 'ai_confidence', 'ai_raw_response', 'needs_review',
    'image_uri', 'image_hash', 'extra_data',
  ]);

  const cols = Object.keys(patch).filter(
    (k) => WHITELIST.has(k),
  );
  if (cols.length === 0) return;

  const sets = cols.map((c) => `${c} = ?`).join(', ');
  const values = cols.map((c) => {
    const v = (patch as Record<string, unknown>)[c];
    if (c === 'tags' && Array.isArray(v)) return serializeTags(v as string[]);
    if (c === 'extra_data' && v && typeof v === 'object') {
      return serializeExtraData(v as Record<string, unknown>);
    }
    return v as import('expo-sqlite').SQLiteBindValue;
  });
  values.push(new Date().toISOString(), id);

  const result = await db.runAsync(
    `UPDATE receipts SET ${sets}, updated_at = ? WHERE id = ?`,
    values,
  );

  if (result.changes === 0) {
    throw new Error(`updateReceipt: no receipt found with id=${id}`);
  }
}

// ---------------------------------------------------------------------------
// Pending reviews
// ---------------------------------------------------------------------------

export interface PendingReceipt extends Receipt {
  pending_id: string;
  reason: string;
  reminder_count: number;
}

export async function listPending(): Promise<PendingReceipt[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Record<string, unknown>>(
    `SELECT r.*, p.id as pending_id, p.reason as reason, p.reminder_count as reminder_count
     FROM pending_reviews p
     JOIN receipts r ON r.id = p.receipt_id
     ORDER BY p.created_at DESC`,
    [],
  );
  return rows.map((row) => ({
    ...(hydrateRow(row) as Receipt),
    pending_id: row.pending_id as string,
    reason: row.reason as string,
    reminder_count: row.reminder_count as number,
  }));
}

export async function confirmReceipt(id: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE receipts SET status = 'confirmed', needs_review = 0, updated_at = ? WHERE id = ?`,
      [now, id],
    );
    await db.runAsync(`DELETE FROM pending_reviews WHERE receipt_id = ?`, [id]);
  });
}

export async function ignoreReceipt(id: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE receipts SET status = 'ignored', needs_review = 0, updated_at = ? WHERE id = ?`,
      [now, id],
    );
    await db.runAsync(`DELETE FROM pending_reviews WHERE receipt_id = ?`, [id]);
  });
}

// ---------------------------------------------------------------------------
// Dashboard stats
// ---------------------------------------------------------------------------

export interface DashboardStats {
  total: number;
  confirmed: number;
  pending: number;
  monthTotal: number;
}

function monthPrefix(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export async function getDashboardStats(): Promise<DashboardStats> {
  const db = await getDb();
  const monthPrefixStr = monthPrefix();

  const totRow = await db.getFirstAsync<{ total: number; confirmed: number; pending: number }>(
    `SELECT
       COUNT(*) as total,
       SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END) as confirmed,
       SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending
     FROM receipts`,
    [],
  );

  // Sumamos por created_at (mes en el que cargaste el comprobante a la app),
  // no por receipt_date — la fecha del papel puede ser de meses pasados
  // (resúmenes de tarjeta, débitos retrasados) y rompería la intuición de
  // "lo que cargué este mes".
  const monthRow = await db.getFirstAsync<{ monthTotal: number }>(
    `SELECT COALESCE(SUM(CASE WHEN payment_type IN ('ingreso','devolucion') THEN amount ELSE -amount END), 0) as monthTotal
     FROM receipts
     WHERE substr(created_at, 1, 7) = ?
       AND status != 'ignored'`,
    [monthPrefixStr],
  );

  return {
    total: totRow?.total ?? 0,
    confirmed: totRow?.confirmed ?? 0,
    pending: totRow?.pending ?? 0,
    monthTotal: monthRow?.monthTotal ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Category breakdown (current month)
// ---------------------------------------------------------------------------

export interface CategoryBreakdown {
  category: string | null;
  total: number;
  count: number;
}

/**
 * Groups by the first tag in each receipt's tags JSON array.
 * Receipts with no tags fall into "Sin etiqueta".
 * Signature unchanged to avoid breaking the dashboard.
 */
export async function getMonthCategoryBreakdown(): Promise<CategoryBreakdown[]> {
  const db = await getDb();
  // Fetch all non-ignored receipts for this month and group in JS
  // (SQLite json_each is available but Expo SQLite's JS API makes it easier
  // to keep it simple here and avoid cross-platform JSON_EACH quirks).
  const rows = await db.getAllAsync<{ tags: string | null; amount: number | null; payment_type: string | null }>(
    `SELECT tags, amount, payment_type
     FROM receipts
     WHERE substr(created_at, 1, 7) = ?
       AND status != 'ignored'`,
    [monthPrefix()],
  );

  const grouped: Record<string, { total: number; count: number }> = {};
  for (const row of rows) {
    let firstTag: string | null = null;
    try {
      const parsed = JSON.parse(row.tags ?? '[]') as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        firstTag = String(parsed[0]);
      }
    } catch {
      // ignore
    }
    const key = firstTag ?? 'Sin etiqueta';
    if (!grouped[key]) grouped[key] = { total: 0, count: 0 };
    const signed =
      row.payment_type === 'ingreso' || row.payment_type === 'devolucion'
        ? row.amount ?? 0
        : -(row.amount ?? 0);
    grouped[key].total += signed;
    grouped[key].count += 1;
  }

  return Object.entries(grouped)
    .map(([category, { total, count }]) => ({ category, total, count }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);
}

/**
 * Returns an array of unique tag names currently present in any receipt.
 * Useful for populating filter chips in the history screen.
 */
export async function listAllUsedTags(): Promise<string[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ tags: string | null }>(
    `SELECT DISTINCT tags FROM receipts WHERE tags IS NOT NULL AND tags != '[]' AND tags != ''`,
    [],
  );
  const set = new Set<string>();
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.tags ?? '[]') as unknown;
      if (Array.isArray(parsed)) {
        for (const t of parsed) set.add(String(t));
      }
    } catch {
      // ignore
    }
  }
  return Array.from(set).sort();
}

// ---------------------------------------------------------------------------
// Duplicate detection
// ---------------------------------------------------------------------------

/**
 * Looks for a recently-inserted receipt that appears to be a duplicate.
 * Matches on: amount (±0.01), receipt_date (within 1 day), AND
 * recipient_name OR issuer_name (same value, case-insensitive).
 * Only considers receipts created in the last 30 days.
 */
export async function findRecentDuplicate(args: {
  amount: number | null;
  receipt_date: string | null;
  recipient_name: string | null;
  issuer_name: string | null;
}): Promise<Receipt | null> {
  if (args.amount === null && args.receipt_date === null) return null;

  const db = await getDb();
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const conditions: string[] = ['created_at >= ?'];
  const params: unknown[] = [cutoff];

  if (args.amount !== null) {
    conditions.push('amount IS NOT NULL AND ABS(amount - ?) <= 0.01');
    params.push(args.amount);
  }

  if (args.receipt_date !== null) {
    // date within ±1 day: compare as text (ISO format sorts lexically)
    const d = new Date(args.receipt_date);
    const prev = new Date(d.getTime() - 86400000).toISOString().slice(0, 10);
    const next = new Date(d.getTime() + 86400000).toISOString().slice(0, 10);
    conditions.push('receipt_date IS NOT NULL AND receipt_date >= ? AND receipt_date <= ?');
    params.push(prev, next);
  }

  const nameConditions: string[] = [];
  if (args.recipient_name) {
    nameConditions.push('LOWER(recipient_name) = LOWER(?)');
    params.push(args.recipient_name);
  }
  if (args.issuer_name) {
    nameConditions.push('LOWER(issuer_name) = LOWER(?)');
    params.push(args.issuer_name);
  }
  if (nameConditions.length > 0) {
    conditions.push(`(${nameConditions.join(' OR ')})`);
  }

  const where = conditions.join(' AND ');
  const row = await db.getFirstAsync<Record<string, unknown>>(
    `SELECT * FROM receipts WHERE ${where} ORDER BY created_at DESC LIMIT 1`,
    params as import('expo-sqlite').SQLiteBindParams,
  );
  return row ? hydrateRow(row) : null;
}

// ---------------------------------------------------------------------------
// Restore (reactivate) ignored receipt
// ---------------------------------------------------------------------------

/**
 * Moves an ignored receipt back to "pending" and re-inserts a pending_reviews row.
 */
export async function restoreReceipt(id: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE receipts SET status = 'pending', needs_review = 1, updated_at = ? WHERE id = ?`,
      [now, id],
    );
    // Remove any stale pending_reviews row first (defensive)
    await db.runAsync(`DELETE FROM pending_reviews WHERE receipt_id = ?`, [id]);
    await db.runAsync(
      `INSERT INTO pending_reviews (id, receipt_id, reason, created_at, reminder_count)
       VALUES (?, ?, 'reactivado', ?, 0)`,
      [uuidv4(), id, now],
    );
  });
}

// ---------------------------------------------------------------------------
// Manual receipt creation
// ---------------------------------------------------------------------------

/**
 * Creates a new receipt entered manually by the user (no AI extraction).
 * Always confirmed + needs_review=0, no pending_reviews row.
 */
export async function createManualReceipt(patch: Partial<Receipt>): Promise<{ id: string }> {
  const db = await getDb();
  const id = uuidv4();
  const now = new Date().toISOString();

  const WHITELIST = new Set<string>([
    'receipt_date', 'receipt_time', 'amount', 'currency', 'amount_usd', 'exchange_rate',
    'issuer_name', 'issuer_cuit', 'issuer_type', 'issuer_platform',
    'issuer_address', 'issuer_phone', 'issuer_email',
    'recipient_name', 'recipient_cuit', 'recipient_alias',
    'recipient_cbu', 'recipient_bank', 'recipient_account', 'recipient_type',
    'receipt_number', 'reference_code', 'payment_method', 'payment_type', 'document_type',
    'category', 'subcategory', 'tags', 'description',
    'image_uri', 'image_hash', 'extra_data',
  ]);

  const safe = Object.fromEntries(
    Object.entries(patch).filter(([k]) => WHITELIST.has(k)),
  ) as Partial<Receipt>;

  await db.runAsync(
    `INSERT INTO receipts (
      id, created_at, updated_at,
      receipt_date, receipt_time,
      amount, currency, amount_usd, exchange_rate,
      issuer_name, issuer_cuit, issuer_type, issuer_platform,
      issuer_address, issuer_phone, issuer_email,
      recipient_name, recipient_cuit, recipient_alias,
      recipient_cbu, recipient_bank, recipient_account, recipient_type,
      receipt_number, reference_code,
      payment_method, payment_type, document_type,
      category, subcategory, tags, description,
      status, ai_confidence, ai_raw_response, needs_review,
      image_uri, image_hash, extra_data
    ) VALUES (
      ?, ?, ?,
      ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?,
      'confirmed', NULL, NULL, 0,
      ?, ?, ?
    )`,
    [
      id, now, now,
      safe.receipt_date ?? null, safe.receipt_time ?? null,
      safe.amount ?? null, safe.currency ?? 'ARS', safe.amount_usd ?? null, safe.exchange_rate ?? null,
      safe.issuer_name ?? null, safe.issuer_cuit ?? null, safe.issuer_type ?? null, safe.issuer_platform ?? null,
      safe.issuer_address ?? null, safe.issuer_phone ?? null, safe.issuer_email ?? null,
      safe.recipient_name ?? null, safe.recipient_cuit ?? null, safe.recipient_alias ?? null,
      safe.recipient_cbu ?? null, safe.recipient_bank ?? null, safe.recipient_account ?? null, safe.recipient_type ?? null,
      safe.receipt_number ?? null, safe.reference_code ?? null,
      safe.payment_method ?? null, safe.payment_type ?? null, safe.document_type ?? null,
      safe.category ?? null, safe.subcategory ?? null,
      serializeTags(Array.isArray(safe.tags) ? safe.tags : []),
      safe.description ?? null,
      safe.image_uri ?? null, safe.image_hash ?? null,
      serializeExtraData(safe.extra_data ?? {}),
    ],
  );

  return { id };
}

// ---------------------------------------------------------------------------
// Stats helpers
// ---------------------------------------------------------------------------

/**
 * Returns last N calendar months as { month: 'YYYY-MM', total: number }.
 * total = signed sum: ingresos/devoluciones positive, egresos/ajustes negative.
 * Ignores 'ignored' receipts.
 */
export async function getMonthlyTotals(
  months: number,
): Promise<Array<{ month: string; total: number }>> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ month: string; total: number }>(
    `SELECT
       substr(created_at, 1, 7) as month,
       SUM(CASE WHEN payment_type IN ('ingreso','devolucion') THEN COALESCE(amount,0) ELSE -COALESCE(amount,0) END) as total
     FROM receipts
     WHERE status != 'ignored'
     GROUP BY month
     ORDER BY month DESC
     LIMIT ?`,
    [months],
  );
  return rows.reverse();
}

/**
 * Returns category spend for the last N days (absolute sum, grouped by category).
 * Ignores 'ignored' receipts.
 */
export async function getCategorySpend(
  daysBack: number,
): Promise<Array<{ category: string | null; total: number; count: number }>> {
  const db = await getDb();
  const since = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const rows = await db.getAllAsync<{ category: string | null; total: number; count: number }>(
    `SELECT
       category,
       SUM(ABS(COALESCE(amount, 0))) as total,
       COUNT(*) as count
     FROM receipts
     WHERE status != 'ignored'
       AND date(created_at) >= ?
     GROUP BY category
     ORDER BY total DESC
     LIMIT 5`,
    [since],
  );
  return rows;
}

/**
 * Returns the single biggest egreso/ajuste receipt in a given month (YYYY-MM).
 */
export async function getBiggestEgreso(monthPrefix: string): Promise<Receipt | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<Record<string, unknown>>(
    `SELECT * FROM receipts
     WHERE payment_type IN ('egreso','ajuste')
       AND substr(created_at, 1, 7) = ?
       AND status != 'ignored'
     ORDER BY amount DESC
     LIMIT 1`,
    [monthPrefix],
  );
  if (!row) return null;
  return hydrateRow(row);
}

// ---------------------------------------------------------------------------
// Export helpers
// ---------------------------------------------------------------------------

/**
 * Returns receipts filtered by optional date range and status.
 */
export async function listReceiptsForExport(opts: {
  from?: string;
  to?: string;
  status?: Status;
}): Promise<Receipt[]> {
  const db = await getDb();
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (opts.from) {
    conditions.push("date(created_at) >= ?");
    params.push(opts.from);
  }
  if (opts.to) {
    conditions.push("date(created_at) <= ?");
    params.push(opts.to);
  }
  if (opts.status) {
    conditions.push("status = ?");
    params.push(opts.status);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = await db.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM receipts ${where} ORDER BY created_at DESC`,
    params as import('expo-sqlite').SQLiteBindParams,
  );
  return rows.map(hydrateRow);
}

// ---------------------------------------------------------------------------
// Debug helpers
// ---------------------------------------------------------------------------

export async function clearAllReceipts(): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM pending_reviews', []);
    await db.runAsync('DELETE FROM receipts', []);
  });
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function hydrateRow(row: Record<string, unknown>): Receipt {
  return {
    ...(row as unknown as Receipt),
    tags: parseTags(row.tags as string | null),
    extra_data: parseExtraData(row.extra_data as string | null),
  };
}
