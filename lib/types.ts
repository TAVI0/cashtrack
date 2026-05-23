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

export type IssuerType = 'empresa' | 'particular' | 'banco' | 'billetera' | 'other';

export type RecipientType = 'empresa' | 'particular' | 'banco' | 'other';

export type PaymentMethod =
  | 'transferencia'
  | 'debito'
  | 'credito'
  | 'efectivo'
  | 'qr'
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

  issuer_name: string | null;
  issuer_cuit: string | null;
  issuer_type: string | null;
  issuer_platform: string | null;
  issuer_address: string | null;
  issuer_phone: string | null;
  issuer_email: string | null;

  recipient_name: string | null;
  recipient_cuit: string | null;
  recipient_alias: string | null;
  recipient_cbu: string | null;
  recipient_bank: string | null;
  recipient_account: string | null;
  recipient_type: string | null;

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
// Receipt — mirrors the `receipts` table columns from lib/db.ts migrateV1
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
  issuer_name: string | null;
  issuer_cuit: string | null;
  issuer_type: string | null;
  issuer_platform: string | null;
  issuer_address: string | null;
  issuer_phone: string | null;
  issuer_email: string | null;
  recipient_name: string | null;
  recipient_cuit: string | null;
  recipient_alias: string | null;
  recipient_cbu: string | null;
  recipient_bank: string | null;
  recipient_account: string | null;
  recipient_type: string | null;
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
}
