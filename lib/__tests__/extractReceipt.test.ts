import {
  stripMarkdownFences,
  parseExtractionResponse,
  ExtractError,
  EXTRACTION_PROMPT,
  extractReceipt,
  normalizeAmount,
} from '../extractReceipt';
import { callClaudeVision } from '../claude';

jest.mock('../claude', () => ({
  callClaudeVision: jest.fn(),
}));

const mockCallClaudeVision = callClaudeVision as jest.MockedFunction<typeof callClaudeVision>;

// ---------------------------------------------------------------------------
// stripMarkdownFences
// ---------------------------------------------------------------------------

describe('stripMarkdownFences', () => {
  it('returns unchanged text when there are no fences', () => {
    expect(stripMarkdownFences('{"a":1}')).toBe('{"a":1}');
  });

  it('strips ```json ... ``` fences', () => {
    const input = '```json\n{"a":1}\n```';
    expect(stripMarkdownFences(input)).toBe('{"a":1}');
  });

  it('strips ``` ... ``` fences (no language tag)', () => {
    const input = '```\n{"a":1}\n```';
    expect(stripMarkdownFences(input)).toBe('{"a":1}');
  });

  it('trims surrounding whitespace and newlines', () => {
    const input = '  \n```json\n  {"a":1}  \n```\n  ';
    expect(stripMarkdownFences(input)).toBe('{"a":1}');
  });
});

// ---------------------------------------------------------------------------
// parseExtractionResponse
// ---------------------------------------------------------------------------

const VALID_FIXTURE = JSON.stringify({
  receipt_date: null,
  receipt_time: null,
  amount: 100,
  currency: 'ARS',
  amount_usd: null,
  exchange_rate: null,
  issuer_name: 'Supermercado X',
  issuer_cuit: null,
  issuer_type: null,
  issuer_platform: null,
  issuer_address: null,
  issuer_phone: null,
  issuer_email: null,
  recipient_name: null,
  recipient_cuit: null,
  recipient_alias: null,
  recipient_cbu: null,
  recipient_bank: null,
  recipient_account: null,
  recipient_type: null,
  receipt_number: null,
  reference_code: null,
  payment_method: null,
  payment_type: null,
  document_type: null,
  category_suggestion: 'comida',
  tags_suggestion: [],
  confidence: 0.9,
  needs_review: false,
  review_reason: null,
  extra_data: null,
});

describe('parseExtractionResponse', () => {
  it('throws ExtractError with rawText when JSON is malformed', () => {
    const raw = 'Lo siento, no puedo procesar este comprobante.';
    expect(() => parseExtractionResponse(raw)).toThrow(ExtractError);
    try {
      parseExtractionResponse(raw);
    } catch (e) {
      expect((e as ExtractError).rawText).toBe(raw);
    }
  });

  it('returns object for valid JSON without fence', () => {
    const result = parseExtractionResponse(VALID_FIXTURE);
    expect(result).toMatchObject({ confidence: 0.9, needs_review: false });
  });

  it('returns object for fenced + valid JSON', () => {
    const fenced = '```json\n' + VALID_FIXTURE + '\n```';
    const result = parseExtractionResponse(fenced);
    expect(result).toMatchObject({ confidence: 0.9, needs_review: false });
  });

  it('throws ExtractError when `confidence` key is missing', () => {
    const noConfidence = JSON.stringify({ needs_review: false, amount: 100 });
    expect(() => parseExtractionResponse(noConfidence)).toThrow(ExtractError);
    try {
      parseExtractionResponse(noConfidence);
    } catch (e) {
      expect((e as ExtractError).message).toContain('confidence');
    }
  });

  it('throws ExtractError when `needs_review` key is missing', () => {
    const noNeedsReview = JSON.stringify({ confidence: 0.9, amount: 100 });
    expect(() => parseExtractionResponse(noNeedsReview)).toThrow(ExtractError);
    try {
      parseExtractionResponse(noNeedsReview);
    } catch (e) {
      expect((e as ExtractError).message).toContain('needs_review');
    }
  });

  it('accepts needs_review=null (key present, value null) without throwing', () => {
    const withNull = JSON.stringify({ confidence: 0.9, needs_review: null });
    // null is present as a key — should NOT throw
    expect(() => parseExtractionResponse(withNull)).not.toThrow();
  });

  it('throws ExtractError when response parses to a non-object (e.g. a string)', () => {
    expect(() => parseExtractionResponse('"just a string"')).toThrow(ExtractError);
  });
});

// ---------------------------------------------------------------------------
// extractReceipt (integration light — mocked callClaudeVision)
// ---------------------------------------------------------------------------

describe('extractReceipt', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('passes EXTRACTION_PROMPT and correct mediaType to callClaudeVision', async () => {
    mockCallClaudeVision.mockResolvedValueOnce(VALID_FIXTURE);

    await extractReceipt({ imageBase64: 'base64data', mediaType: 'image/jpeg' });

    expect(mockCallClaudeVision).toHaveBeenCalledTimes(1);
    const callArgs = mockCallClaudeVision.mock.calls[0][0];
    expect(callArgs.prompt).toBe(EXTRACTION_PROMPT);
    expect(callArgs.mediaType).toBe('image/jpeg');
    expect(callArgs.imageBase64).toBe('base64data');
  });

  it('returns a parsed ExtractedReceipt on success', async () => {
    mockCallClaudeVision.mockResolvedValueOnce(VALID_FIXTURE);

    const result = await extractReceipt({ imageBase64: 'b64', mediaType: 'image/png' });

    expect(result.confidence).toBe(0.9);
    expect(result.needs_review).toBe(false);
  });

  it('propagates ExtractError when Claude returns malformed JSON', async () => {
    mockCallClaudeVision.mockResolvedValueOnce('not json at all');

    await expect(
      extractReceipt({ imageBase64: 'b64', mediaType: 'image/jpeg' }),
    ).rejects.toBeInstanceOf(ExtractError);
  });
});

// ---------------------------------------------------------------------------
// normalizeAmount — Argentine number-format defense
// ---------------------------------------------------------------------------

describe('normalizeAmount', () => {
  it('returns null for null/undefined', () => {
    expect(normalizeAmount(null)).toBeNull();
    expect(normalizeAmount(undefined)).toBeNull();
  });

  it('returns 0 unchanged', () => {
    expect(normalizeAmount(0)).toBe(0);
  });

  it('returns integers unchanged', () => {
    expect(normalizeAmount(100)).toBe(100);
    expect(normalizeAmount(26857)).toBe(26857);
  });

  it('returns amounts with 1 or 2 decimals unchanged', () => {
    expect(normalizeAmount(100.5)).toBe(100.5);
    expect(normalizeAmount(1234.50)).toBe(1234.50);
    expect(normalizeAmount(99.99)).toBe(99.99);
  });

  it('fixes 5-decimal misparse: 26.85738 → 26857.38', () => {
    expect(normalizeAmount(26.85738)).toBe(26857.38);
  });

  it('fixes 3-decimal misparse: 12.345 → 123.45 (shift to 2 decimals)', () => {
    expect(normalizeAmount(12.345)).toBe(123.45);
  });

  it('fixes 4-decimal misparse: 1.2345 → 123.45', () => {
    expect(normalizeAmount(1.2345)).toBe(123.45);
  });

  it('handles negative amounts', () => {
    expect(normalizeAmount(-26.85738)).toBe(-26857.38);
  });

  it('rejects non-finite values', () => {
    expect(normalizeAmount(Infinity)).toBeNull();
    expect(normalizeAmount(NaN)).toBeNull();
  });
});
