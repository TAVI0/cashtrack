import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from './db';
import { serializeTags, serializeExtraData, parseTags, parseExtraData } from './json';
import type { ExtractedReceipt, Receipt, Status } from './types';

// ---------------------------------------------------------------------------
// Status decision (pure function — fully testable without DB)
// ---------------------------------------------------------------------------

/**
 * Determines the initial status of a receipt based on Claude's extraction result.
 *
 * Rules (deterministic, ADR-3):
 *  1. `needs_review === true`  → always pending, regardless of confidence.
 *  2. `confidence >= 0.85`
 *     AND `category_suggestion` is not null/undefined
 *     AND `needs_review !== true`  → confirmed/0.
 *  3. Everything else           → pending/1.
 *
 * `needs_review === null | undefined` is treated as NOT true (conservative:
 * falls to the confidence check rather than automatically triggering review).
 */
export function decideStatus(
  extracted: Pick<ExtractedReceipt, 'confidence' | 'needs_review' | 'category_suggestion'>,
): { status: Status; needsReview: 0 | 1 } {
  if (extracted.needs_review === true) {
    return { status: 'pending', needsReview: 1 };
  }
  if (
    extracted.confidence >= 0.85 &&
    extracted.category_suggestion !== null &&
    extracted.category_suggestion !== undefined
  ) {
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

  // Validamos la categoría sugerida contra las categorías existentes.
  // Si Claude sugiere una categoría que no existe en la app, guardamos null
  // (el detalle la mostrará como "Sin categoría" y el usuario la asigna).
  // El match es case-insensitive y tolera espacios al principio/final.
  const suggested = extracted.category_suggestion?.trim().toLowerCase() ?? null;
  let matchedCategory: string | null = null;
  if (suggested) {
    const row = await db.getFirstAsync<{ name: string }>(
      'SELECT name FROM categories WHERE LOWER(name) = ? LIMIT 1',
      [suggested],
    );
    matchedCategory = row?.name ?? null;
  }

  // decideStatus debe ver la categoría EFECTIVA (la matcheada), no la cruda
  // que sugirió Claude — si no matchea, el comprobante debe entrar a revisión.
  const { status, needsReview } = decideStatus({
    confidence: extracted.confidence,
    needs_review: extracted.needs_review,
    category_suggestion: matchedCategory,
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
        extracted.payment_method, extracted.payment_type, extracted.document_type,
        matchedCategory, null, serializeTags(extracted.tags_suggestion ?? []), opts.description ?? null,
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
    `SELECT COALESCE(SUM(amount), 0) as monthTotal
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

export async function getMonthCategoryBreakdown(): Promise<CategoryBreakdown[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ category: string | null; total: number; count: number }>(
    `SELECT category, SUM(amount) as total, COUNT(*) as count
     FROM receipts
     WHERE substr(created_at, 1, 7) = ?
       AND status != 'ignored'
     GROUP BY category
     ORDER BY total DESC
     LIMIT 5`,
    [monthPrefix()],
  );
  return rows;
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
