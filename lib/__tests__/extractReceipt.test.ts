import {
  stripMarkdownFences,
  parseExtractionResponse,
  ExtractError,
  buildExtractionPrompt,
  extractReceipt,
  normalizeAmount,
  normalizeReceiptDate,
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
  counterparty_name: 'Supermercado X',
  counterparty_cuit: null,
  counterparty_type: null,
  counterparty_alias: null,
  counterparty_cbu: null,
  counterparty_bank: null,
  counterparty_account: null,
  counterparty_address: null,
  counterparty_phone: null,
  counterparty_email: null,
  payment_platform: null,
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

  const asVisionResult = (text: string) => ({ text, usage: null, model: null });

  it('passes a date-anchored prompt and correct mediaType to callClaudeVision', async () => {
    mockCallClaudeVision.mockResolvedValueOnce(asVisionResult(VALID_FIXTURE));

    await extractReceipt({ imageBase64: 'base64data', mediaType: 'image/jpeg' });

    expect(mockCallClaudeVision).toHaveBeenCalledTimes(1);
    const callArgs = mockCallClaudeVision.mock.calls[0][0];
    // El prompt lleva la fecha de hoy inyectada (sin placeholders sin resolver).
    expect(callArgs.prompt).toContain('comprobantes de pago argentinos');
    expect(callArgs.prompt).toContain(String(new Date().getFullYear()));
    expect(callArgs.prompt).not.toContain('{TODAY}');
    expect(callArgs.prompt).not.toContain('{YEAR}');
    expect(callArgs.mediaType).toBe('image/jpeg');
    expect(callArgs.imageBase64).toBe('base64data');
  });

  it('returns the parsed receipt plus the AI usage metadata', async () => {
    mockCallClaudeVision.mockResolvedValueOnce({
      text: VALID_FIXTURE,
      usage: { input_tokens: 3200, output_tokens: 410 },
      model: 'claude-haiku-4-5',
    });

    const result = await extractReceipt({ imageBase64: 'b64', mediaType: 'image/png' });

    expect(result.receipt.confidence).toBe(0.9);
    expect(result.receipt.needs_review).toBe(false);
    expect(result.ai).toEqual({
      model: 'claude-haiku-4-5',
      inputTokens: 3200,
      outputTokens: 410,
    });
  });

  it('reports null usage when the proxy does not include it', async () => {
    mockCallClaudeVision.mockResolvedValueOnce(asVisionResult(VALID_FIXTURE));

    const result = await extractReceipt({ imageBase64: 'b64', mediaType: 'image/png' });

    expect(result.ai).toEqual({ model: null, inputTokens: null, outputTokens: null });
  });

  it('propagates ExtractError when Claude returns malformed JSON', async () => {
    mockCallClaudeVision.mockResolvedValueOnce(asVisionResult('not json at all'));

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

// ---------------------------------------------------------------------------
// normalizeReceiptDate — future-year defense
// ---------------------------------------------------------------------------

describe('normalizeReceiptDate', () => {
  const now = new Date(2026, 6, 2); // 2026-07-02 (local)

  it('returns null for null/undefined', () => {
    expect(normalizeReceiptDate(null, now)).toBeNull();
    expect(normalizeReceiptDate(undefined, now)).toBeNull();
  });

  it('leaves unrecognized formats untouched', () => {
    expect(normalizeReceiptDate('02/07/2026', now)).toBe('02/07/2026');
    expect(normalizeReceiptDate('ayer', now)).toBe('ayer');
  });

  it('respects past and present dates', () => {
    expect(normalizeReceiptDate('2026-07-02', now)).toBe('2026-07-02');
    expect(normalizeReceiptDate('2025-01-15', now)).toBe('2025-01-15');
    expect(normalizeReceiptDate('2020-12-31', now)).toBe('2020-12-31');
  });

  it('rolls a future year back to the current year', () => {
    expect(normalizeReceiptDate('2027-03-10', now)).toBe('2026-03-10');
    expect(normalizeReceiptDate('2099-01-01', now)).toBe('2026-01-01');
  });

  it('rolls to previous year when current-year date would still be in the future', () => {
    // Comprobante de diciembre cargado el 2 de julio: dic/2026 aún es futuro → 2025.
    expect(normalizeReceiptDate('2030-12-20', now)).toBe('2025-12-20');
  });
});
