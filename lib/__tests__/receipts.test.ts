// Mock native dependencies so Node/Jest never loads expo-sqlite or its chain.
jest.mock('../db', () => ({ getDb: jest.fn() }));
jest.mock('../tagsRepo', () => ({ findTagByName: jest.fn() }));

import { decideStatus } from '../receipts';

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
