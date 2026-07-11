/**
 * lib/types.ts
 * Shared domain types. No imports from any project module.
 */

// ---------------------------------------------------------------------------
// Enums / union types
// ---------------------------------------------------------------------------

/** Status of a receipt in the review pipeline. */
export type Status = 'pending' | 'confirmed' | 'ignored';

/** Direction of the money flow. */
export type PaymentType = 'ingreso' | 'egreso' | 'devolucion' | 'ajuste';

export type DocumentType =
  | 'factura'
  | 'recibo'
  | 'ticket'
  | 'comprobante_transferencia'
  | 'recibo_sueldo'
  | 'otro';

/** Type of the other party in the transaction. */
export type CounterpartyType = 'persona' | 'empresa' | 'gobierno' | 'otro';

export type PaymentMethod =
  | 'transferencia'
  | 'debito'
  | 'credito'
  | 'efectivo'
  | 'qr'
  | 'otro';

/**
 * The wallet/bank/network used to move the money (the "rail").
 * Distinct from `payment_method`: a transferencia (method) can be sent
 * via MercadoPago, MODO, Brubank, etc. (platform).
 */
export type PaymentPlatform =
  | 'mercadopago'
  | 'naranja'
  | 'brubank'
  | 'hsbc'
  | 'bbva'
  | 'galicia'
  | 'santander'
  | 'uala'
  | 'modo'
  | 'otro';

// ---------------------------------------------------------------------------
// ExtractedReceipt — matches the §6 prompt JSON shape (flat keys)
// ---------------------------------------------------------------------------

/**
 * The JSON object returned by Claude after analysing a receipt image.
 * All fields are nullable except `confidence` (number) and `needs_review` (boolean).
 */
export interface ExtractedReceipt {
  receipt_date: string | null;
  receipt_time: string | null;
  amount: number | null;
  currency: string | null;
  amount_usd: number | null;
  exchange_rate: number | null;

  counterparty_name: string | null;
  counterparty_cuit: string | null;
  counterparty_type: string | null;
  counterparty_alias: string | null;
  counterparty_cbu: string | null;
  counterparty_bank: string | null;
  counterparty_account: string | null;
  counterparty_address: string | null;
  counterparty_phone: string | null;
  counterparty_email: string | null;

  payment_platform: string | null;

  receipt_number: string | null;
  reference_code: string | null;
  payment_method: string | null;
  payment_type: string | null;
  document_type: string | null;

  category_suggestion: string | null;
  tags_suggestion: string[] | null;
  confidence: number;
  needs_review: boolean;
  review_reason: string | null;

  extra_data: Record<string, unknown> | null;
}

// ---------------------------------------------------------------------------
// Receipt — mirrors the `receipts` table columns from lib/db.ts
// ---------------------------------------------------------------------------

/**
 * A persisted receipt row, with `tags` and `extra_data` deserialized from JSON
 * when returned from the DB layer.
 */
export interface Receipt {
  id: string;
  created_at: string;
  updated_at: string;
  receipt_date: string | null;
  receipt_time: string | null;
  amount: number | null;
  currency: string | null;
  amount_usd: number | null;
  exchange_rate: number | null;
  counterparty_name: string | null;
  counterparty_cuit: string | null;
  counterparty_type: string | null;
  counterparty_alias: string | null;
  counterparty_cbu: string | null;
  counterparty_bank: string | null;
  counterparty_account: string | null;
  counterparty_address: string | null;
  counterparty_phone: string | null;
  counterparty_email: string | null;
  payment_platform: string | null;
  receipt_number: string | null;
  reference_code: string | null;
  payment_method: string | null;
  payment_type: string | null;
  document_type: string | null;
  category: string | null;
  subcategory: string | null;
  /** Deserialized on read; serialized to JSON string on write. */
  tags: string[];
  description: string | null;
  status: Status;
  ai_confidence: number | null;
  ai_raw_response: string | null;
  needs_review: 0 | 1;
  image_uri: string | null;
  image_hash: string | null;
  /** Deserialized on read; serialized to JSON string on write. */
  extra_data: Record<string, unknown>;
  /** Evento al que pertenece la transacción (tabla events), o null. */
  event_id: string | null;
  /** Tracking de la extracción con IA (null en cargas manuales / pre-v14). */
  ai_model: string | null;
  ai_input_tokens: number | null;
  ai_output_tokens: number | null;
  /** Costo snapshot en USD al momento de la llamada. */
  ai_cost_usd: number | null;
  /** Ancho (px) al que se redimensionó la imagen enviada. */
  ai_image_width: number | null;
}
