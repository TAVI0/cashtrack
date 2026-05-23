/**
 * lib/format.ts
 * Display helpers — pure functions, no DB dependency.
 */

import { colors } from './theme';
import type { Receipt } from './types';

/**
 * Returns the signed display string and colour token for a receipt amount.
 *
 * Convention:
 *   ingreso | devolucion → positive  (+)  green (colors.success)
 *   egreso  | ajuste | null → negative (-)  red   (colors.danger)
 *
 * The DB always stores positive numbers; sign is a display concern only.
 */
export function formatSignedAmount(receipt: Pick<Receipt, 'amount' | 'payment_type' | 'currency'>): {
  text: string;
  color: string;
} {
  const isPositive =
    receipt.payment_type === 'ingreso' || receipt.payment_type === 'devolucion';

  if (receipt.amount === null) {
    return { text: '—', color: colors.textMuted };
  }

  const sign = isPositive ? '+' : '-';
  const color = isPositive ? colors.success : colors.danger;
  const text = `${sign}${receipt.amount.toFixed(2)} ${receipt.currency ?? 'ARS'}`;

  return { text, color };
}
