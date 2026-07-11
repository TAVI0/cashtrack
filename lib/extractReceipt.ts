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

REGLA CRÍTICA — FECHA Y AÑO:

Hoy es {TODAY}. Usá esta fecha como referencia.
- Si el comprobante muestra el año explícitamente, usá ESE año.
- Si el comprobante NO muestra el año (muy común en tickets y transferencias),
  asumí el AÑO ACTUAL ({YEAR}). NO inventes años pasados.
- NUNCA devuelvas una fecha POSTERIOR a hoy ({TODAY}). Si el día/mes que leés
  cae después de hoy con el año actual, es del año anterior.
- Si no podés determinar el día y el mes con seguridad, dejá receipt_date = null
  y poné needs_review: true.

CONTEXTO — PERSPECTIVA DEL USUARIO:

El usuario de la app es el dueño del comprobante: es UNA de las dos partes de la transacción.
Hay una sola "contraparte" (counterparty) — la OTRA parte:
- En un INGRESO o DEVOLUCIÓN: counterparty = quien le envió la plata al usuario.
- En un EGRESO o AJUSTE: counterparty = quien recibió la plata del usuario (el comercio, el proveedor, la persona, etc.).

REGLA CRÍTICA — PLATAFORMA vs CONTRAPARTE:

NUNCA pongas la billetera, banco o red de pago como counterparty.
MercadoPago, MODO, Naranja X, Brubank, Ualá, BBVA, Galicia, Santander, HSBC, etc. NO son la contraparte — son el RAIL por el que viaja la plata.
Esa información va en "payment_platform".

Ejemplos:
- Recibís $50.000 desde MercadoPago, enviados por "Juan Pérez":
  → counterparty_name = "Juan Pérez", payment_platform = "mercadopago"
- Pagás $3.000 en un kiosco con MODO QR:
  → counterparty_name = "Kiosco San Martín" (o lo que aparezca), payment_platform = "modo"
- Recibís sueldo de "Empresa S.A." vía transferencia Galicia:
  → counterparty_name = "Empresa S.A.", payment_platform = "galicia"

Si el comprobante SÓLO muestra la plataforma y no a la otra persona/comercio (caso raro),
dejá counterparty_name = null y poné needs_review: true.

REGLA CRÍTICA — "TRANSFERENCIA ENVIADA" ES SIEMPRE EGRESO:

Prestá mucha atención al verbo que usa el comprobante, no sólo a la palabra "transferencia":
- "Transferencia ENVIADA", "Envío de dinero", "Pago enviado", "Le enviaste a…" →
  el usuario ENVIÓ la plata → payment_type = "egreso".
- "Transferencia RECIBIDA", "Dinero recibido", "Te enviaron", "Ingreso" →
  el usuario RECIBIÓ la plata → payment_type = "ingreso".

NUNCA marques como "ingreso" un comprobante que dice "enviada"/"enviado" sólo porque
la palabra "transferencia" aparece — el verbo (enviada vs recibida) es lo que define
la dirección del dinero, no el sustantivo.

REGLA CRÍTICA — FORMATO DE NÚMEROS ARGENTINOS (leer dos veces):

Los comprobantes argentinos usan formato europeo, OPUESTO al inglés/US:
- El PUNTO (.) es separador de MILES, no decimal.
- La COMA (,) es separador DECIMAL.
- Los centavos suelen ir en superíndice o tipografía más chica al final del número.

Convertí SIEMPRE a formato JSON estándar (punto como decimal, sin separador de miles), y NUNCA REDONDEES. Tenés que conservar los centavos exactos. Ejemplos obligatorios:

  Lo que ves en el comprobante  →  "amount" en el JSON
  ─────────────────────────────────────────────────────
  $100.000                       →  100000
  $100.000,50                    →  100000.50
  $1.234,56                      →  1234.56
  $269.575,38                    →  269575.38
  $269.575 (con "38" arriba)     →  269575.38
  $26.857,38                     →  26857.38
  $50,00                         →  50
  $1.500                         →  1500

PROHIBIDO:
- Devolver 269.58 cuando viste "$269.575,38" (¡eso sería doscientos sesenta y nueve, no doscientos sesenta y nueve mil!).
- Redondear a 2 decimales si los centavos están explícitos.
- Tratar el punto como decimal en pesos argentinos.

Si tenés DUDA sobre el monto, poné needs_review: true y explicá en review_reason.

El JSON debe seguir exactamente esta estructura (usá null para campos no encontrados):

{
  "receipt_date": "YYYY-MM-DD o null",
  "receipt_time": "HH:MM o null",
  "amount": número o null,
  "currency": "ARS|USD|otro o null",
  "amount_usd": número o null,
  "exchange_rate": número o null,

  "counterparty_name": "string o null",
  "counterparty_cuit": "string o null",
  "counterparty_type": "persona|empresa|gobierno|otro o null",
  "counterparty_alias": "string o null",
  "counterparty_cbu": "string o null",
  "counterparty_bank": "string o null",
  "counterparty_account": "string o null",
  "counterparty_address": "string o null",
  "counterparty_phone": "string o null",
  "counterparty_email": "string o null",

  "payment_platform": "mercadopago|naranja|brubank|hsbc|bbva|galicia|santander|uala|modo|otro o null",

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

/**
 * Rellena los placeholders de fecha del prompt con la fecha de hoy (local).
 * Se llama en cada extracción para anclar al modelo en el año correcto —
 * Claude no conoce "hoy" de forma confiable, así que se lo damos explícito.
 */
export function buildExtractionPrompt(now: Date = new Date()): string {
  const y = now.getFullYear();
  const today = toDateStr(now);
  return EXTRACTION_PROMPT.replace(/{TODAY}/g, today).replace(/{YEAR}/g, String(y));
}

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

/** Date (local) → 'YYYY-MM-DD'. */
function toDateStr(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Red de seguridad contra años mal leídos. Claude a veces devuelve una fecha
 * futura (típicamente un año equivocado en comprobantes sin año impreso).
 * Una fecha de comprobante NUNCA puede ser posterior a hoy:
 *
 *  - Formato inválido o null → se devuelve tal cual (no corrompemos nada).
 *  - Fecha <= hoy → se respeta.
 *  - Fecha futura → se reemplaza el año por el año actual; si sigue en el
 *    futuro (ej: un comprobante de diciembre cargado en enero), se resta 1 año.
 *
 * Exportada para tests. `now` inyectable para determinismo.
 */
export function normalizeReceiptDate(
  raw: string | null | undefined,
  now: Date = new Date(),
): string | null {
  if (raw == null) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!m) return raw; // no tocamos formatos que no reconocemos

  const [, , mm, dd] = m;
  const today = toDateStr(now);
  if (raw.trim() <= today) return raw.trim(); // pasado o presente → ok (ISO ordena lexicográficamente)

  // Fecha futura → reintentamos con el año actual.
  const currentYear = now.getFullYear();
  let candidate = `${currentYear}-${mm}-${dd}`;
  if (candidate > today) {
    candidate = `${currentYear - 1}-${mm}-${dd}`;
  }
  return candidate;
}

/**
 * Sanea un monto que Claude pudo haber malinterpretado por confundir el
 * separador europeo con el formato US. En pesos argentinos los montos
 * SIEMPRE tienen 0 o 2 decimales (centavos). Si recibimos algo como
 * 26.85738 (5 decimales), es casi seguro que el monto real es 26857.38 —
 * Claude movió el decimal a la izquierda. Shifteamos a la derecha hasta
 * quedar con exactamente 2 decimales.
 *
 * Exportada para tests.
 */
export function normalizeAmount(raw: number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (!isFinite(raw)) return null;
  if (raw === 0) return 0;

  const abs = Math.abs(raw);
  // Use toFixed para evitar artefactos de float (e.g. 0.1+0.2)
  const str = abs.toString();
  const dot = str.indexOf('.');
  if (dot === -1) return raw; // entero, no hay nada que arreglar

  const decimals = str.length - dot - 1;
  if (decimals <= 2) return raw; // 0, 1 o 2 decimales → ya está bien

  // Shift: queremos que queden 2 decimales. Multiplicamos por 10^(decimals - 2)
  // y redondeamos al céntimo para limpiar ruido de float.
  const shift = decimals - 2;
  const shifted = Math.round(raw * Math.pow(10, shift) * 100) / 100;
  return shifted;
}

/**
 * Strips markdown fences, parses JSON, validates the minimum required keys,
 * normalizes amount (Argentine format defense), and returns the typed receipt.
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

  const amountBefore = typeof obj.amount === 'number' ? obj.amount : null;
  const usdBefore = typeof obj.amount_usd === 'number' ? obj.amount_usd : null;

  // Defensa contra mala interpretación de formato europeo de números.
  if (typeof obj.amount === 'number') {
    obj.amount = normalizeAmount(obj.amount);
  }
  if (typeof obj.amount_usd === 'number') {
    obj.amount_usd = normalizeAmount(obj.amount_usd);
  }

  console.log(
    '[extract] parsed:',
    JSON.stringify({
      amount_raw: amountBefore,
      amount_normalized: obj.amount,
      amount_usd_raw: usdBefore,
      amount_usd_normalized: obj.amount_usd,
      currency: obj.currency ?? null,
      receipt_date: obj.receipt_date ?? null,
      counterparty_name: obj.counterparty_name ?? null,
      payment_platform: obj.payment_platform ?? null,
      category_suggestion: obj.category_suggestion ?? null,
      tags_suggestion: obj.tags_suggestion ?? null,
      payment_type: obj.payment_type ?? null,
      confidence: obj.confidence,
      needs_review: obj.needs_review,
      review_reason: obj.review_reason ?? null,
    }),
  );

  return obj as unknown as ExtractedReceipt;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Metadatos de la llamada a la IA, para el tracking de costos. */
export interface ExtractionAiMeta {
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
}

/**
 * Sends the receipt image to Claude (via the server proxy) and returns the
 * parsed `ExtractedReceipt` plus the AI usage metadata (model + tokens).
 */
export async function extractReceipt(args: {
  imageBase64: string;
  mediaType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
}): Promise<{ receipt: ExtractedReceipt; ai: ExtractionAiMeta }> {
  const result = await callClaudeVision({
    imageBase64: args.imageBase64,
    mediaType: args.mediaType,
    prompt: buildExtractionPrompt(),
  });
  const parsed = parseExtractionResponse(result.text);
  // Red de seguridad: corregí años futuros (año mal leído) al año de carga.
  parsed.receipt_date = normalizeReceiptDate(parsed.receipt_date);
  return {
    receipt: parsed,
    ai: {
      model: result.model,
      inputTokens: result.usage?.input_tokens ?? null,
      outputTokens: result.usage?.output_tokens ?? null,
    },
  };
}
