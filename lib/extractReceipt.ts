/**
 * lib/extractReceipt.ts
 * Orchestrates Claude vision call + JSON extraction for receipt images.
 */

import { callClaudeVision } from './claude';
import type { ExtractedReceipt } from './types';

// ---------------------------------------------------------------------------
// Extraction prompt (verbatim §6 from design doc)
// ---------------------------------------------------------------------------

export const EXTRACTION_PROMPT = `Sos un asistente especializado en extraer información de comprobantes de pago argentinos.
Analizá el siguiente comprobante y extraé TODA la información disponible.
Respondé ÚNICAMENTE con un objeto JSON válido, sin explicaciones ni markdown.

IMPORTANTE — FORMATO DE NÚMEROS ARGENTINOS:
En Argentina los comprobantes usan formato europeo:
- El punto (.) es separador de miles. Ejemplo: "100.000" significa cien mil (100000), NO cien.
- La coma (,) es separador decimal. Ejemplo: "1.234,50" significa mil doscientos treinta y cuatro con cincuenta (1234.50).
- Los centavos a veces aparecen en superíndice o fuente más chica. Ejemplo: "$1.234⁵⁰" o "$1.234 50" → interpretar como 1234.50.
- Cuando devuelvas el campo "amount" en el JSON, hacelo en formato decimal estándar con punto (.) como separador decimal y sin separadores de miles. Ejemplo: 1234.50, no 1.234,50.
- Si ves un número como "100.000", asumí que son miles a menos que el contexto sea claramente otro (ej: una factura de café por $100.00 sería raro en pesos argentinos).

El JSON debe seguir exactamente esta estructura (usá null para campos no encontrados):

{
  "receipt_date": "YYYY-MM-DD o null",
  "receipt_time": "HH:MM o null",
  "amount": número o null,
  "currency": "ARS|USD|otro o null",
  "amount_usd": número o null,
  "exchange_rate": número o null,

  "issuer_name": "string o null",
  "issuer_cuit": "string o null",
  "issuer_type": "empresa|particular|banco|billetera o null",
  "issuer_platform": "mercadopago|naranja|brubank|hsbc|bbva|galicia|santander|uala|modo|otro o null",
  "issuer_address": "string o null",
  "issuer_phone": "string o null",
  "issuer_email": "string o null",

  "recipient_name": "string o null",
  "recipient_cuit": "string o null",
  "recipient_alias": "string o null",
  "recipient_cbu": "string o null",
  "recipient_bank": "string o null",
  "recipient_account": "string o null",
  "recipient_type": "empresa|particular|banco o null",

  "receipt_number": "string o null",
  "reference_code": "string o null",
  "payment_method": "transferencia|debito|credito|efectivo|qr|otro o null",
  "payment_type": "ingreso|egreso|devolucion|ajuste o null",
  "document_type": "factura|recibo|ticket|comprobante_transferencia|recibo_sueldo|otro o null",

  "category_suggestion": "string o null",
  "tags_suggestion": ["array", "de", "strings"] o [],
  "confidence": número entre 0.0 y 1.0,
  "needs_review": true o false,
  "review_reason": "string explicando por qué necesita revisión, o null",

  "extra_data": {} o null
}`;

// ---------------------------------------------------------------------------
// Error type
// ---------------------------------------------------------------------------

export class ExtractError extends Error {
  rawText: string;
  constructor(message: string, rawText: string) {
    super(message);
    this.name = 'ExtractError';
    this.rawText = rawText;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Removes leading/trailing markdown code fences (```json ... ``` or ``` ... ```)
 * and trims surrounding whitespace.
 */
export function stripMarkdownFences(text: string): string {
  let t = text.trim();
  // Remove leading ```json or ``` (with optional newline)
  t = t.replace(/^```(?:json)?\s*\n?/i, '');
  // Remove trailing ```
  t = t.replace(/\n?```\s*$/i, '');
  return t.trim();
}

/**
 * Strips markdown fences, parses JSON, validates the minimum required keys,
 * and returns the typed `ExtractedReceipt`.
 *
 * Throws `ExtractError` on any parse or validation failure.
 */
export function parseExtractionResponse(text: string): ExtractedReceipt {
  const stripped = stripMarkdownFences(text);

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripped);
  } catch (e) {
    throw new ExtractError(
      `Invalid JSON from Claude: ${(e as Error).message}`,
      text,
    );
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new ExtractError('Claude response parsed to a non-object value', text);
  }

  const obj = parsed as Record<string, unknown>;

  if (!('confidence' in obj)) {
    throw new ExtractError('Missing required key: confidence', text);
  }
  if (!('needs_review' in obj)) {
    throw new ExtractError('Missing required key: needs_review', text);
  }

  return obj as unknown as ExtractedReceipt;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Sends the receipt image to Claude and returns a parsed `ExtractedReceipt`.
 *
 * The caller is responsible for providing the API key via
 * `EXPO_PUBLIC_ANTHROPIC_API_KEY` in the environment.
 */
export async function extractReceipt(args: {
  imageBase64: string;
  mediaType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
}): Promise<ExtractedReceipt> {
  const raw = await callClaudeVision({
    imageBase64: args.imageBase64,
    mediaType: args.mediaType,
    prompt: EXTRACTION_PROMPT,
  });
  return parseExtractionResponse(raw);
}
