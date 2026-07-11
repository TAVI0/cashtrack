import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from './db';
import { serializeTags, serializeExtraData, parseTags, parseExtraData } from './json';
import { findTagByName } from './tagsRepo';
import { getAliasTagsForName, buildAliasResolver } from './aliasesRepo';
import { bumpVersion } from './dataVersion';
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
  opts: {
    imageUri?: string;
    imageHash?: string;
    description?: string;
    tags?: string[];
    /** Evento activo al momento de la captura (checkbox marcado). */
    eventId?: string;
    /** Tracking de la extracción (modelo, tokens, costo, ancho de envío). */
    aiModel?: string | null;
    aiInputTokens?: number | null;
    aiOutputTokens?: number | null;
    aiCostUsd?: number | null;
    aiImageWidth?: number | null;
  } = {},
): Promise<{ id: string; status: 'pending' | 'confirmed' | 'ignored'; needsReview: 0 | 1 }> {
  const db = await getDb();
  const id = uuidv4();
  const now = new Date().toISOString();
  const aiRaw = JSON.stringify(extracted);

  // Tags elegidas explícitamente por el usuario en la captura. Se persisten
  // tal cual (ya son nombres reales seleccionados desde el TagPicker).
  const matchedTagNames: string[] = [];
  for (const t of opts.tags ?? []) {
    const name = t.trim();
    if (name && !matchedTagNames.some((x) => x.toLowerCase() === name.toLowerCase())) {
      matchedTagNames.push(name);
    }
  }

  // Tags configuradas a mano por el usuario para el Alias al que resuelve la
  // contraparte (Configuración → Alias). Es la ÚNICA fuente de auto-tagging —
  // ya no se auto-matchean category_suggestion/tags_suggestion de Claude.
  const rawCandidates: string[] = (await getAliasTagsForName(extracted.counterparty_name))
    .map((s) => s.trim())
    .filter(Boolean);
  for (const candidate of rawCandidates) {
    const tag = await findTagByName(candidate);
    if (tag && !matchedTagNames.some((x) => x.toLowerCase() === tag.name.toLowerCase())) {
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
        counterparty_name, counterparty_cuit, counterparty_type,
        counterparty_alias, counterparty_cbu, counterparty_bank, counterparty_account,
        counterparty_address, counterparty_phone, counterparty_email,
        payment_platform,
        receipt_number, reference_code,
        payment_method, payment_type, document_type,
        category, subcategory, tags, description,
        status, ai_confidence, ai_raw_response, needs_review,
        image_uri, image_hash, extra_data, event_id,
        ai_model, ai_input_tokens, ai_output_tokens, ai_cost_usd, ai_image_width
      ) VALUES (
        ?, ?, ?,
        ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?,
        ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?
      )`,
      [
        id, now, now,
        extracted.receipt_date, extracted.receipt_time,
        extracted.amount, extracted.currency ?? 'ARS', extracted.amount_usd, extracted.exchange_rate,
        extracted.counterparty_name, extracted.counterparty_cuit, extracted.counterparty_type,
        extracted.counterparty_alias, extracted.counterparty_cbu, extracted.counterparty_bank, extracted.counterparty_account,
        extracted.counterparty_address, extracted.counterparty_phone, extracted.counterparty_email,
        extracted.payment_platform,
        extracted.receipt_number, extracted.reference_code,
        extracted.payment_method, normalizedPaymentType, extracted.document_type,
        null, null, serializeTags(matchedTagNames), opts.description ?? null,
        status, extracted.confidence, aiRaw, needsReview,
        opts.imageUri ?? null, opts.imageHash ?? null,
        serializeExtraData(extracted.extra_data ?? {}),
        opts.eventId ?? null,
        opts.aiModel ?? null, opts.aiInputTokens ?? null, opts.aiOutputTokens ?? null,
        opts.aiCostUsd ?? null, opts.aiImageWidth ?? null,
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

  bumpVersion('receipts');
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
    'counterparty_name', 'counterparty_cuit', 'counterparty_type',
    'counterparty_alias', 'counterparty_cbu', 'counterparty_bank', 'counterparty_account',
    'counterparty_address', 'counterparty_phone', 'counterparty_email',
    'payment_platform',
    'receipt_number', 'reference_code', 'payment_method', 'payment_type', 'document_type',
    'category', 'subcategory', 'tags', 'description',
    'status', 'ai_confidence', 'ai_raw_response', 'needs_review',
    'image_uri', 'image_hash', 'extra_data', 'event_id',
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
  bumpVersion('receipts');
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
  bumpVersion('receipts');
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
  bumpVersion('receipts');
}

// ---------------------------------------------------------------------------
// Dashboard stats
// ---------------------------------------------------------------------------

export interface DashboardStats {
  total: number;
  confirmed: number;
  pending: number;
  /** Balance firmado acumulado de TODA la historia (excluye ignorados). */
  allTimeTotal: number;
}

export async function getDashboardStats(): Promise<DashboardStats> {
  const db = await getDb();

  const totRow = await db.getFirstAsync<{ total: number; confirmed: number; pending: number }>(
    `SELECT
       COUNT(*) as total,
       SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END) as confirmed,
       SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending
     FROM receipts`,
    [],
  );

  // Balance histórico: suma firmada de todos los comprobantes no ignorados,
  // sin filtro de fecha — es el acumulado de siempre.
  const balanceRow = await db.getFirstAsync<{ allTimeTotal: number }>(
    `SELECT COALESCE(SUM(CASE WHEN payment_type IN ('ingreso','devolucion') THEN amount ELSE -amount END), 0) as allTimeTotal
     FROM receipts
     WHERE status != 'ignored'`,
    [],
  );

  return {
    total: totRow?.total ?? 0,
    confirmed: totRow?.confirmed ?? 0,
    pending: totRow?.pending ?? 0,
    allTimeTotal: balanceRow?.allTimeTotal ?? 0,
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
 * Groups by the first tag in each receipt's tags JSON array, over ALL history.
 * Receipts with no tags fall into "Sin etiqueta".
 */
export async function getCategoryBreakdown(): Promise<CategoryBreakdown[]> {
  const db = await getDb();
  // Fetch all non-ignored receipts (todo el histórico) and group in JS
  // (SQLite json_each is available but Expo SQLite's JS API makes it easier
  // to keep it simple here and avoid cross-platform JSON_EACH quirks).
  const rows = await db.getAllAsync<{ tags: string | null; amount: number | null; payment_type: string | null }>(
    `SELECT tags, amount, payment_type
     FROM receipts
     WHERE status != 'ignored'`,
    [],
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
 * Exact duplicate lookup by image hash (SHA-256 of the manipulated base64).
 * Unlike findRecentDuplicate this is byte-exact and has no time window: the
 * same picture uploaded twice always matches, regardless of status.
 */
export async function findReceiptByImageHash(hash: string): Promise<Receipt | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<Record<string, unknown>>(
    'SELECT * FROM receipts WHERE image_hash = ? ORDER BY created_at DESC LIMIT 1',
    [hash],
  );
  return row ? hydrateRow(row) : null;
}

/**
 * Looks for a recently-inserted receipt that appears to be a duplicate.
 * Matches on: amount (±0.01), receipt_date (within 1 day), AND
 * counterparty_name (same value, case-insensitive).
 * Only considers receipts created in the last 30 days.
 */
export async function findRecentDuplicate(args: {
  amount: number | null;
  receipt_date: string | null;
  counterparty_name: string | null;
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

  if (args.counterparty_name) {
    conditions.push('LOWER(counterparty_name) = LOWER(?)');
    params.push(args.counterparty_name);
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
  bumpVersion('receipts');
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
    'counterparty_name', 'counterparty_cuit', 'counterparty_type',
    'counterparty_alias', 'counterparty_cbu', 'counterparty_bank', 'counterparty_account',
    'counterparty_address', 'counterparty_phone', 'counterparty_email',
    'payment_platform',
    'receipt_number', 'reference_code', 'payment_method', 'payment_type', 'document_type',
    'category', 'subcategory', 'tags', 'description',
    'image_uri', 'image_hash', 'extra_data', 'event_id',
  ]);

  const safe = Object.fromEntries(
    Object.entries(patch).filter(([k]) => WHITELIST.has(k)),
  ) as Partial<Receipt>;

  await db.runAsync(
    `INSERT INTO receipts (
      id, created_at, updated_at,
      receipt_date, receipt_time,
      amount, currency, amount_usd, exchange_rate,
      counterparty_name, counterparty_cuit, counterparty_type,
      counterparty_alias, counterparty_cbu, counterparty_bank, counterparty_account,
      counterparty_address, counterparty_phone, counterparty_email,
      payment_platform,
      receipt_number, reference_code,
      payment_method, payment_type, document_type,
      category, subcategory, tags, description,
      status, ai_confidence, ai_raw_response, needs_review,
      image_uri, image_hash, extra_data, event_id
    ) VALUES (
      ?, ?, ?,
      ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?,
      ?,
      ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?,
      'confirmed', NULL, NULL, 0,
      ?, ?, ?, ?
    )`,
    [
      id, now, now,
      safe.receipt_date ?? null, safe.receipt_time ?? null,
      safe.amount ?? null, safe.currency ?? 'ARS', safe.amount_usd ?? null, safe.exchange_rate ?? null,
      safe.counterparty_name ?? null, safe.counterparty_cuit ?? null, safe.counterparty_type ?? null,
      safe.counterparty_alias ?? null, safe.counterparty_cbu ?? null, safe.counterparty_bank ?? null, safe.counterparty_account ?? null,
      safe.counterparty_address ?? null, safe.counterparty_phone ?? null, safe.counterparty_email ?? null,
      safe.payment_platform ?? null,
      safe.receipt_number ?? null, safe.reference_code ?? null,
      safe.payment_method ?? null, safe.payment_type ?? null, safe.document_type ?? null,
      safe.category ?? null, safe.subcategory ?? null,
      serializeTags(Array.isArray(safe.tags) ? safe.tags : []),
      safe.description ?? null,
      safe.image_uri ?? null, safe.image_hash ?? null,
      serializeExtraData(safe.extra_data ?? {}),
      safe.event_id ?? null,
    ],
  );

  bumpVersion('receipts');
  return { id };
}

// ---------------------------------------------------------------------------
// Tag spend breakdown (pie chart source)
// ---------------------------------------------------------------------------

/** One slice of the pie: a tag and its attributed spend. */
export interface SpendSlice {
  /** Tag name as displayed, or the residual bucket label. */
  label: string;
  /** Attributed spend (absolute ARS). Full amount per receipt (not split). */
  total: number;
  /** How many receipts contributed to this slice. */
  count: number;
  /** True when this is the residual "Sin (otra) etiqueta" bucket. */
  residual: boolean;
}

export interface SpendBreakdown {
  /** The tag the breakdown is filtered by, or null for the global view. */
  filterTag: string | null;
  /** True total spend (egresos, absolute) of the matched receipts. */
  totalSpend: number;
  /** True total income (ingresos/devoluciones) of the matched receipts. */
  totalIncome: number;
  /** Number of spend receipts matched. */
  spendCount: number;
  /** totalSpend / spendCount (0 when no spend). */
  avgSpend: number;
  /** The single biggest spend receipt matched, if any. */
  biggest: { name: string | null; amount: number } | null;
  /** Co-tag (or per-tag) slices, sorted desc by total; residual bucket last. */
  slices: SpendSlice[];
  /** Top transfer destinations (alias, else name) by spend. Desc, capped. */
  topAliases: AliasStat[];
}

/** A transfer destination aggregated by alias (or counterparty name). */
export interface AliasStat {
  /** Alias when present, otherwise the counterparty name. */
  alias: string;
  /** Whether `alias` came from counterparty_alias (true) or the name (false). */
  isAlias: boolean;
  total: number;
  count: number;
}

const isIncomeType = (pt: string | null): boolean =>
  pt === 'ingreso' || pt === 'devolucion';

/**
 * Aggregates spend by tag. PURE — no DB, fully testable.
 *
 * Attribution model (FULL attribution — each tag gets the full amount):
 *  - Only "spend" receipts feed the pie (payment_type NOT ingreso/devolucion);
 *    absolute amounts are used.
 *  - When `filterTag` is set, only receipts carrying that tag count, and EACH
 *    of the receipt's OTHER tags gets the FULL amount. Receipts with no other
 *    tag fall into the "Sin otra etiqueta" residual bucket.
 *  - When `filterTag` is null (global view), ALL of the receipt's tags each
 *    get the FULL amount; untagged receipts go to "Sin etiqueta".
 *
 * `totalSpend` counts each receipt ONCE (real total). Slice totals may exceed
 * totalSpend when a receipt has multiple tags.
 * Tag matching/grouping is case-insensitive; the first-seen casing is shown.
 * An optional `monthFilter` ('YYYY-MM') limits rows to that month, using the
 * OPERATION date (receipt_date) with created_at as fallback — the period means
 * "when the payment happened", not "when it was uploaded".
 */
export function aggregateSpendByTag(
  rows: Array<{
    tags: string[];
    amount: number | null;
    payment_type: string | null;
    counterparty_name: string | null;
    counterparty_alias: string | null;
    created_at?: string;
    receipt_date?: string | null;
  }>,
  filterTag: string | null,
  monthFilter?: string,
  /**
   * Resolver nombre→alias (buildAliasResolver). La columna
   * receipts.counterparty_alias puede quedar desincronizada de las
   * asignaciones hechas en alias_names — el resolver es la fuente de verdad
   * para agrupar destinatarios; la columna queda de fallback.
   */
  aliasResolver?: (name: string | null | undefined) => string | null,
): SpendBreakdown {
  const norm = (s: string) => s.trim().toLowerCase();
  const filterNorm = filterTag ? norm(filterTag) : null;
  const residualLabel = filterTag ? 'Sin otra etiqueta' : 'Sin etiqueta';

  // key (normalized) -> { label (first-seen), total, count }
  const sliceMap = new Map<string, { label: string; total: number; count: number }>();
  const bump = (key: string, label: string, amount: number) => {
    const entry = sliceMap.get(key);
    if (entry) {
      entry.total += amount;
      entry.count += 1;
    } else {
      sliceMap.set(key, { label, total: amount, count: 1 });
    }
  };

  // Top transfer destinations: full (unsplit) amount per receipt, keyed by
  // alias when present, otherwise the counterparty name.
  const aliasMap = new Map<
    string,
    { label: string; isAlias: boolean; total: number; count: number }
  >();

  let totalSpend = 0;
  let totalIncome = 0;
  let spendCount = 0;
  let biggest: { name: string | null; amount: number } | null = null;

  for (const row of rows) {
    // Month filter: skip rows outside the requested month. The month comes
    // from the operation date; upload date only when the receipt has none.
    const occurred = row.receipt_date || row.created_at;
    if (monthFilter && occurred) {
      if (occurred.slice(0, 7) !== monthFilter) continue;
    }

    const tags = row.tags ?? [];
    if (filterNorm && !tags.some((t) => norm(t) === filterNorm)) continue;

    const amt = row.amount ?? 0;
    if (isIncomeType(row.payment_type)) {
      totalIncome += Math.abs(amt);
      continue; // income never feeds the spend pie
    }

    const abs = Math.abs(amt);
    totalSpend += abs;
    spendCount += 1;
    if (abs > 0 && (!biggest || abs > biggest.amount)) {
      biggest = { name: row.counterparty_name, amount: abs };
    }

    // Destination aggregation (full amount, not split).
    const resolvedAlias = aliasResolver ? aliasResolver(row.counterparty_name) : null;
    const aliasRaw = (resolvedAlias ?? row.counterparty_alias)?.trim();
    const nameRaw = row.counterparty_name?.trim();
    const destLabel = aliasRaw || nameRaw;
    if (abs > 0 && destLabel) {
      const destKey = destLabel.toLowerCase();
      const existing = aliasMap.get(destKey);
      if (existing) {
        existing.total += abs;
        existing.count += 1;
      } else {
        aliasMap.set(destKey, {
          label: destLabel,
          isAlias: !!aliasRaw,
          total: abs,
          count: 1,
        });
      }
    }

    // FULL ATTRIBUTION: each bucket gets the FULL abs amount (not divided).
    // Buckets = other tags when filtering, all tags when global view.
    const seen = new Set<string>();
    const buckets: Array<{ key: string; label: string }> = [];
    for (const raw of tags) {
      const label = raw.trim();
      if (!label) continue;
      const key = norm(label);
      if (filterNorm && key === filterNorm) continue; // drop the selected tag itself
      if (seen.has(key)) continue;
      seen.add(key);
      buckets.push({ key, label });
    }

    if (buckets.length === 0) {
      bump(' residual', residualLabel, abs);
    } else {
      for (const b of buckets) bump(b.key, b.label, abs);
    }
  }

  const slices: SpendSlice[] = Array.from(sliceMap.entries())
    .map(([key, v]) => ({
      label: v.label,
      total: v.total,
      count: v.count,
      residual: key === ' residual',
    }))
    .sort((a, b) => {
      if (a.residual !== b.residual) return a.residual ? 1 : -1; // residual last
      return b.total - a.total;
    });

  const topAliases: AliasStat[] = Array.from(aliasMap.values())
    .map((v) => ({ alias: v.label, isAlias: v.isAlias, total: v.total, count: v.count }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);

  return {
    filterTag,
    totalSpend,
    totalIncome,
    spendCount,
    avgSpend: spendCount > 0 ? totalSpend / spendCount : 0,
    biggest,
    slices,
    topAliases,
  };
}

/**
 * DB-backed wrapper around aggregateSpendByTag. Reads all non-ignored receipts
 * and groups them. `filterTag = null` → global per-tag view.
 * `monthFilter` ('YYYY-MM') limits to a specific month.
 */
export async function getSpendByTag(
  filterTag: string | null,
  monthFilter?: string,
): Promise<SpendBreakdown> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
    tags: string | null;
    amount: number | null;
    payment_type: string | null;
    counterparty_name: string | null;
    counterparty_alias: string | null;
    created_at: string | null;
    receipt_date: string | null;
  }>(
    `SELECT tags, amount, payment_type, counterparty_name, counterparty_alias, created_at, receipt_date
     FROM receipts
     WHERE status != 'ignored'`,
    [],
  );
  const parsed = rows.map((r) => ({
    tags: parseTags(r.tags),
    amount: r.amount,
    payment_type: r.payment_type,
    counterparty_name: r.counterparty_name,
    counterparty_alias: r.counterparty_alias,
    created_at: r.created_at ?? undefined,
    receipt_date: r.receipt_date,
  }));
  const resolver = await buildAliasResolver().catch(() => null);
  return aggregateSpendByTag(parsed, filterTag, monthFilter, resolver ?? undefined);
}

/**
 * Returns distinct 'YYYY-MM' months from non-ignored receipts, sorted DESC.
 * Months come from the OPERATION date (receipt_date), falling back to the
 * upload date only when the receipt has none — same semantics as the stats
 * aggregations.
 */
export async function listAvailableMonths(): Promise<string[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ month: string }>(
    `SELECT DISTINCT substr(COALESCE(NULLIF(receipt_date, ''), created_at), 1, 7) as month
     FROM receipts
     WHERE status != 'ignored'
     ORDER BY month DESC`,
    [],
  );
  return rows.map((r) => r.month);
}

// ---------------------------------------------------------------------------
// Monthly trend (income vs expense) — bar chart source
// ---------------------------------------------------------------------------

export interface MonthTrend {
  /** 'YYYY-MM'. */
  month: string;
  /** Sum of ingreso/devolucion amounts (absolute). */
  income: number;
  /** Sum of egreso/ajuste amounts (absolute). */
  expense: number;
}

/**
 * Aggregates income vs expense per calendar month. PURE — no DB, testable.
 * Income = ingreso/devolucion; expense = everything else (egreso/ajuste/null).
 * Both are absolute sums. Returns the LAST `months` months that have data,
 * sorted ascending (oldest → newest) for left-to-right bar rendering.
 * The month comes from the OPERATION date (receipt_date), with created_at as
 * fallback — same semantics as aggregateSpendByTag.
 */
export function aggregateMonthlyTrend(
  rows: Array<{
    created_at: string | null;
    amount: number | null;
    payment_type: string | null;
    receipt_date?: string | null;
  }>,
  months: number,
): MonthTrend[] {
  const byMonth = new Map<string, { income: number; expense: number }>();
  for (const row of rows) {
    const occurred = row.receipt_date || row.created_at;
    if (!occurred) continue;
    const month = occurred.slice(0, 7);
    if (month.length !== 7) continue;
    const abs = Math.abs(row.amount ?? 0);
    const entry = byMonth.get(month) ?? { income: 0, expense: 0 };
    if (isIncomeType(row.payment_type)) entry.income += abs;
    else entry.expense += abs;
    byMonth.set(month, entry);
  }

  return Array.from(byMonth.entries())
    .map(([month, v]) => ({ month, income: v.income, expense: v.expense }))
    .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0))
    .slice(-months);
}

/**
 * DB wrapper for aggregateMonthlyTrend. Reads non-ignored receipts and returns
 * the last `months` months of income/expense totals (ascending).
 */
export async function getMonthlyTrend(months: number): Promise<MonthTrend[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
    created_at: string | null;
    amount: number | null;
    payment_type: string | null;
    receipt_date: string | null;
  }>(
    `SELECT created_at, amount, payment_type, receipt_date FROM receipts WHERE status != 'ignored'`,
    [],
  );
  return aggregateMonthlyTrend(rows, months);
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
  bumpVersion('receipts');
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
