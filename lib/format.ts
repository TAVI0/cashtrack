/**
 * lib/format.ts
 * Display helpers — pure functions, no DB dependency.
 */

import { colors } from './theme';
import type { Receipt } from './types';

/** Placeholder mostrado cuando los montos están ocultos (privacidad). */
export const HIDDEN_AMOUNT = '••••••';

/**
 * Formateador ÚNICO de montos para toda la app. Fuente de verdad del estilo
 * de número: separadores es-AR ("." miles, "," decimales) y 2 decimales fijos.
 *
 * Convención de salida: `[signo]1.234,56 ARS`.
 *
 *  - `hidden`  → devuelve el placeholder de privacidad.
 *  - `amount` null → devuelve "—".
 *  - `signed`  → fuerza el signo "+" en positivos (para balances). Sin él,
 *                sólo los negativos llevan "-".
 *  - `currency` → sufijo de moneda (default "ARS").
 */
export function formatMoney(
  amount: number | null,
  opts: { currency?: string | null; signed?: boolean; hidden?: boolean } = {},
): string {
  if (opts.hidden) return HIDDEN_AMOUNT;
  if (amount === null) return '—';

  const number = Math.abs(amount).toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const sign = amount < 0 ? '-' : opts.signed ? '+' : '';
  return `${sign}${number} ${opts.currency ?? 'ARS'}`;
}

/**
 * Returns the signed display string and colour token for a receipt amount.
 * Esta es la visualización canónica de comprobantes; delega el formato de
 * número en `formatMoney` para que todas las pantallas coincidan.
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

  const color = isPositive ? colors.success : colors.danger;
  // El monto se guarda siempre positivo; el signo es presentación.
  const signedValue = isPositive ? receipt.amount : -receipt.amount;
  const text = formatMoney(signedValue, { currency: receipt.currency, signed: true });

  return { text, color };
}
