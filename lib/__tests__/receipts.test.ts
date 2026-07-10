// Mock native dependencies so Node/Jest never loads expo-sqlite or its chain.
jest.mock('../db', () => ({ getDb: jest.fn() }));
jest.mock('../tagsRepo', () => ({ findTagByName: jest.fn() }));

import { decideStatus, aggregateSpendByTag, aggregateMonthlyTrend } from '../receipts';

// ---------------------------------------------------------------------------
// decideStatus — 8 pure function cases (no DB required)
// New signature: { confidence, needs_review, hasMatchedTags }
// ---------------------------------------------------------------------------

describe('decideStatus', () => {
  // Case 1: needs_review=true with high confidence → pending (flag wins)
  it('case 1: needs_review=true, conf=0.99, hasMatchedTags=true → pending/1', () => {
    expect(
      decideStatus({ needs_review: true, confidence: 0.99, hasMatchedTags: true }),
    ).toEqual({ status: 'pending', needsReview: 1 });
  });

  // Case 2: needs_review=true with medium confidence → pending
  it('case 2: needs_review=true, conf=0.50, hasMatchedTags=true → pending/1', () => {
    expect(
      decideStatus({ needs_review: true, confidence: 0.5, hasMatchedTags: true }),
    ).toEqual({ status: 'pending', needsReview: 1 });
  });

  // Case 3: needs_review=true with zero confidence → pending
  it('case 3: needs_review=true, conf=0.0, hasMatchedTags=false → pending/1', () => {
    expect(
      decideStatus({ needs_review: true, confidence: 0.0, hasMatchedTags: false }),
    ).toEqual({ status: 'pending', needsReview: 1 });
  });

  // Case 4: boundary — exactly 0.85 confidence, matched tag, no review flag → confirmed
  it('case 4: needs_review=false, conf=0.85, hasMatchedTags=true → confirmed/0 (boundary)', () => {
    expect(
      decideStatus({ needs_review: false, confidence: 0.85, hasMatchedTags: true }),
    ).toEqual({ status: 'confirmed', needsReview: 0 });
  });

  // Case 5: just below threshold → pending
  it('case 5: needs_review=false, conf=0.84, hasMatchedTags=true → pending/1', () => {
    expect(
      decideStatus({ needs_review: false, confidence: 0.84, hasMatchedTags: true }),
    ).toEqual({ status: 'pending', needsReview: 1 });
  });

  // Case 6: full confidence, matched tag, no review flag → confirmed
  it('case 6: needs_review=false, conf=1.0, hasMatchedTags=true → confirmed/0', () => {
    expect(
      decideStatus({ needs_review: false, confidence: 1.0, hasMatchedTags: true }),
    ).toEqual({ status: 'confirmed', needsReview: 0 });
  });

  // Case 7: zero confidence, matched tag, no review flag → pending
  it('case 7: needs_review=false, conf=0.0, hasMatchedTags=true → pending/1', () => {
    expect(
      decideStatus({ needs_review: false, confidence: 0.0, hasMatchedTags: true }),
    ).toEqual({ status: 'pending', needsReview: 1 });
  });

  // Case 8: needs_review=null treated as not-true → falls to confidence check
  it('case 8: needs_review=null, conf=0.9, hasMatchedTags=true → confirmed/0', () => {
    expect(
      decideStatus({
        needs_review: null as unknown as boolean,
        confidence: 0.9,
        hasMatchedTags: true,
      }),
    ).toEqual({ status: 'confirmed', needsReview: 0 });
  });

  // Bonus: no matched tags with high confidence → pending
  it('bonus: needs_review=false, conf=0.9, hasMatchedTags=false → pending/1', () => {
    expect(
      decideStatus({ needs_review: false, confidence: 0.9, hasMatchedTags: false }),
    ).toEqual({ status: 'pending', needsReview: 1 });
  });
});

// ---------------------------------------------------------------------------
// aggregateSpendByTag — pure spend/pie aggregation (no DB)
// ---------------------------------------------------------------------------

type Row = {
  tags: string[];
  amount: number | null;
  payment_type: string | null;
  counterparty_name: string | null;
  counterparty_alias: string | null;
  created_at?: string;
};

const row = (
  tags: string[],
  amount: number | null,
  payment_type: string | null = 'egreso',
  counterparty_name: string | null = null,
  counterparty_alias: string | null = null,
  created_at?: string,
): Row => ({ tags, amount, payment_type, counterparty_name, counterparty_alias, created_at });

describe('aggregateSpendByTag', () => {
  it('filters by tag and buckets co-tags (full attribution); solo-tag receipts go to residual', () => {
    const rows: Row[] = [
      row(['transporte'], 1000), // → "Sin otra etiqueta"
      row(['transporte', 'ocio'], 500), // → ocio gets FULL 500
      row(['transporte', 'salud'], 300), // → salud gets FULL 300
      row(['otra'], 999), // not matched, ignored
    ];
    const r = aggregateSpendByTag(rows, 'transporte');

    expect(r.totalSpend).toBe(1800);
    expect(r.spendCount).toBe(3);
    const byLabel = Object.fromEntries(r.slices.map((s) => [s.label, s.total]));
    expect(byLabel['ocio']).toBe(500);
    expect(byLabel['salud']).toBe(300);
    expect(byLabel['Sin otra etiqueta']).toBe(1000);
    // Residual bucket is always last.
    expect(r.slices[r.slices.length - 1].residual).toBe(true);
  });

  it('gives FULL amount to each secondary tag (full attribution model)', () => {
    const rows: Row[] = [row(['transporte', 'ocio', 'salud'], 900)];
    const r = aggregateSpendByTag(rows, 'transporte');
    const byLabel = Object.fromEntries(r.slices.map((s) => [s.label, s.total]));
    // Each co-tag gets the FULL 900 (not 450 each as in equal-split)
    expect(byLabel['ocio']).toBe(900);
    expect(byLabel['salud']).toBe(900);
    expect(r.totalSpend).toBe(900);
  });

  it('excludes income from the pie but reports it separately', () => {
    const rows: Row[] = [
      row(['transporte'], 1000, 'egreso'),
      row(['transporte'], 5000, 'ingreso'),
      row(['transporte'], 200, 'devolucion'),
    ];
    const r = aggregateSpendByTag(rows, 'transporte');
    expect(r.totalSpend).toBe(1000);
    expect(r.totalIncome).toBe(5200);
    expect(r.spendCount).toBe(1);
  });

  it('matches tags case-insensitively', () => {
    const rows: Row[] = [row(['Transporte', 'Ocio'], 400)];
    const r = aggregateSpendByTag(rows, 'transporte');
    expect(r.totalSpend).toBe(400);
    expect(r.slices.some((s) => s.label === 'Ocio')).toBe(true);
  });

  it('global view (null filter) gives FULL amount to each tag (full attribution)', () => {
    const rows: Row[] = [
      row(['comida', 'super'], 200),
      row([], 100),
    ];
    const r = aggregateSpendByTag(rows, null);
    const byLabel = Object.fromEntries(r.slices.map((s) => [s.label, s.total]));
    // Each tag gets the FULL 200, not 100 each
    expect(byLabel['comida']).toBe(200);
    expect(byLabel['super']).toBe(200);
    expect(byLabel['Sin etiqueta']).toBe(100);
    expect(r.totalSpend).toBe(300); // real total counts each receipt once
  });

  it('global vs filtered consistency: $1000 [ocio,entretenido]', () => {
    const rows: Row[] = [row(['ocio', 'entretenido'], 1000)];
    const global = aggregateSpendByTag(rows, null);
    const filtered = aggregateSpendByTag(rows, 'entretenido');

    const globalByLabel = Object.fromEntries(global.slices.map((s) => [s.label, s.total]));
    expect(globalByLabel['ocio']).toBe(1000);
    expect(globalByLabel['entretenido']).toBe(1000);
    expect(global.totalSpend).toBe(1000);

    const filteredByLabel = Object.fromEntries(filtered.slices.map((s) => [s.label, s.total]));
    expect(filteredByLabel['ocio']).toBe(1000);
    expect(filtered.totalSpend).toBe(1000);
  });

  it('monthFilter skips rows from other months', () => {
    const rows: Row[] = [
      row(['comida'], 500, 'egreso', null, null, '2026-05-15T10:00:00.000Z'),
      row(['comida'], 800, 'egreso', null, null, '2026-06-10T10:00:00.000Z'),
      row(['comida'], 300, 'egreso', null, null, '2026-06-20T10:00:00.000Z'),
    ];
    const r = aggregateSpendByTag(rows, null, '2026-06');
    expect(r.totalSpend).toBe(1100); // only june rows
    expect(r.spendCount).toBe(2);
  });

  it('monthFilter uses the OPERATION date (receipt_date) over created_at', () => {
    const rows = [
      // Ocurrió en junio pero se cargó en julio → cuenta en JUNIO.
      { ...row(['comida'], 500, 'egreso', null, null, '2026-07-02T10:00:00.000Z'), receipt_date: '2026-06-28' },
      // Sin receipt_date → fallback a created_at (julio).
      { ...row(['comida'], 800, 'egreso', null, null, '2026-07-10T10:00:00.000Z'), receipt_date: null },
    ];
    expect(aggregateSpendByTag(rows, null, '2026-06').totalSpend).toBe(500);
    expect(aggregateSpendByTag(rows, null, '2026-07').totalSpend).toBe(800);
  });

  it('groups destinations via aliasResolver even when counterparty_alias column is stale', () => {
    const rows: Row[] = [
      // Mismo humano, dos nombres distintos, columna alias vacía (desincronizada).
      row(['transporte'], 1000, 'egreso', 'JUAN S ARAUJO', null),
      row(['transporte'], 500, 'egreso', 'Juan Steven Araujo Oporto', null),
      row(['transporte'], 300, 'egreso', 'Kiosco', null),
    ];
    const resolver = (name: string | null | undefined) => {
      const n = (name ?? '').toLowerCase();
      return n.includes('araujo') ? 'AutoXapp' : null;
    };
    const r = aggregateSpendByTag(rows, 'transporte', undefined, resolver);
    expect(r.topAliases[0]).toMatchObject({ alias: 'AutoXapp', isAlias: true, total: 1500, count: 2 });
    expect(r.topAliases[1]).toMatchObject({ alias: 'Kiosco', isAlias: false, total: 300 });
  });

  it('ranks top destinations by full (unsplit) amount, alias preferred over name', () => {
    const rows: Row[] = [
      row(['transporte', 'ocio'], 1000, 'egreso', 'Juan Perez', 'juan.mp'),
      row(['transporte'], 500, 'egreso', 'Juan Perez', 'juan.mp'),
      row(['transporte'], 800, 'egreso', 'Kiosco', null),
    ];
    const r = aggregateSpendByTag(rows, 'transporte');
    expect(r.topAliases[0]).toMatchObject({ alias: 'juan.mp', isAlias: true, total: 1500, count: 2 });
    expect(r.topAliases[1]).toMatchObject({ alias: 'Kiosco', isAlias: false, total: 800, count: 1 });
  });

  it('tracks the biggest single spend', () => {
    const rows: Row[] = [
      row(['x'], 100, 'egreso', 'chico'),
      row(['x'], 9000, 'egreso', 'grande'),
    ];
    const r = aggregateSpendByTag(rows, 'x');
    expect(r.biggest).toEqual({ name: 'grande', amount: 9000 });
    expect(r.avgSpend).toBe(4550);
  });
});

// ---------------------------------------------------------------------------
// aggregateMonthlyTrend — pure income/expense per month (no DB)
// ---------------------------------------------------------------------------

describe('aggregateMonthlyTrend', () => {
  const tr = (created_at: string | null, amount: number | null, payment_type: string | null) =>
    ({ created_at, amount, payment_type });

  it('splits income vs expense per month, ascending', () => {
    const rows = [
      tr('2026-05-10T10:00:00.000Z', 1000, 'ingreso'),
      tr('2026-05-12T10:00:00.000Z', 300, 'egreso'),
      tr('2026-06-01T10:00:00.000Z', 500, 'egreso'),
      tr('2026-06-02T10:00:00.000Z', 200, 'devolucion'),
    ];
    expect(aggregateMonthlyTrend(rows, 6)).toEqual([
      { month: '2026-05', income: 1000, expense: 300 },
      { month: '2026-06', income: 200, expense: 500 },
    ]);
  });

  it('keeps only the last N months', () => {
    const rows = [
      tr('2026-01-01T00:00:00.000Z', 1, 'egreso'),
      tr('2026-02-01T00:00:00.000Z', 1, 'egreso'),
      tr('2026-03-01T00:00:00.000Z', 1, 'egreso'),
    ];
    expect(aggregateMonthlyTrend(rows, 2).map((m) => m.month)).toEqual(['2026-02', '2026-03']);
  });

  it('ignores rows without created_at', () => {
    expect(aggregateMonthlyTrend([tr(null, 5, 'egreso')], 6)).toEqual([]);
  });

  it('uses the OPERATION date (receipt_date) over created_at', () => {
    const rows = [
      // Ocurrió en junio, cargado en julio → barra de JUNIO.
      { ...tr('2026-07-02T10:00:00.000Z', 400, 'egreso'), receipt_date: '2026-06-30' },
      // Sin receipt_date → fallback a created_at (julio).
      { ...tr('2026-07-05T10:00:00.000Z', 100, 'egreso'), receipt_date: null },
    ];
    expect(aggregateMonthlyTrend(rows, 6)).toEqual([
      { month: '2026-06', income: 0, expense: 400 },
      { month: '2026-07', income: 0, expense: 100 },
    ]);
  });
});
