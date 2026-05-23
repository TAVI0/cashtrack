// Mock native dependencies so Node/Jest never loads expo-sqlite or its chain.
jest.mock('../db', () => ({ getDb: jest.fn() }));

import { decideStatus } from '../receipts';

// ---------------------------------------------------------------------------
// decideStatus — 8 pure function cases (no DB required)
// ---------------------------------------------------------------------------

describe('decideStatus', () => {
  // Case 1: needs_review=true with high confidence → pending (flag wins)
  it('case 1: needs_review=true, conf=0.99 → pending/1', () => {
    expect(
      decideStatus({ needs_review: true, confidence: 0.99, category_suggestion: 'comida' }),
    ).toEqual({ status: 'pending', needsReview: 1 });
  });

  // Case 2: needs_review=true with medium confidence → pending
  it('case 2: needs_review=true, conf=0.50 → pending/1', () => {
    expect(
      decideStatus({ needs_review: true, confidence: 0.5, category_suggestion: 'transporte' }),
    ).toEqual({ status: 'pending', needsReview: 1 });
  });

  // Case 3: needs_review=true with zero confidence → pending
  it('case 3: needs_review=true, conf=0.0 → pending/1', () => {
    expect(
      decideStatus({ needs_review: true, confidence: 0.0, category_suggestion: null }),
    ).toEqual({ status: 'pending', needsReview: 1 });
  });

  // Case 4: boundary — exactly 0.85 confidence, no review flag → confirmed
  it('case 4: needs_review=false, conf=0.85 → confirmed/0 (boundary)', () => {
    expect(
      decideStatus({ needs_review: false, confidence: 0.85, category_suggestion: 'salud' }),
    ).toEqual({ status: 'confirmed', needsReview: 0 });
  });

  // Case 5: just below threshold → pending
  it('case 5: needs_review=false, conf=0.84 → pending/1', () => {
    expect(
      decideStatus({ needs_review: false, confidence: 0.84, category_suggestion: 'salud' }),
    ).toEqual({ status: 'pending', needsReview: 1 });
  });

  // Case 6: full confidence, no review flag → confirmed
  it('case 6: needs_review=false, conf=1.0 → confirmed/0', () => {
    expect(
      decideStatus({ needs_review: false, confidence: 1.0, category_suggestion: 'entretenimiento' }),
    ).toEqual({ status: 'confirmed', needsReview: 0 });
  });

  // Case 7: zero confidence, no review flag → pending
  it('case 7: needs_review=false, conf=0.0 → pending/1', () => {
    expect(
      decideStatus({ needs_review: false, confidence: 0.0, category_suggestion: 'comida' }),
    ).toEqual({ status: 'pending', needsReview: 1 });
  });

  // Case 8: needs_review=null treated as not-true → falls to confidence check
  it('case 8: needs_review=null, conf=0.9, category_suggestion set → confirmed/0', () => {
    expect(
      decideStatus({
        needs_review: null as unknown as boolean,
        confidence: 0.9,
        category_suggestion: 'supermercado',
      }),
    ).toEqual({ status: 'confirmed', needsReview: 0 });
  });

  // Bonus: category_suggestion=null with high confidence → pending (SC-04)
  it('bonus SC-04: needs_review=false, conf=0.9, category_suggestion=null → pending/1', () => {
    expect(
      decideStatus({ needs_review: false, confidence: 0.9, category_suggestion: null }),
    ).toEqual({ status: 'pending', needsReview: 1 });
  });
});
