import { formatMoney, formatSignedAmount, HIDDEN_AMOUNT } from '../format';
import { colors } from '../theme';

describe('formatMoney — es-AR separators (. thousands, , decimals)', () => {
  it('formats thousands with "." and decimals with ","', () => {
    expect(formatMoney(1234.56)).toBe('1.234,56 ARS');
  });

  it('groups millions', () => {
    expect(formatMoney(1234567.8)).toBe('1.234.567,80 ARS');
  });

  it('always shows 2 decimals', () => {
    expect(formatMoney(50)).toBe('50,00 ARS');
    expect(formatMoney(0)).toBe('0,00 ARS');
  });

  it('negatives get a "-" sign', () => {
    expect(formatMoney(-1000)).toBe('-1.000,00 ARS');
  });

  it('signed mode forces "+" on positives', () => {
    expect(formatMoney(1000, { signed: true })).toBe('+1.000,00 ARS');
    expect(formatMoney(-1000, { signed: true })).toBe('-1.000,00 ARS');
  });

  it('respects a custom currency', () => {
    expect(formatMoney(100, { currency: 'USD' })).toBe('100,00 USD');
  });

  it('hidden returns the privacy placeholder', () => {
    expect(formatMoney(9999, { hidden: true })).toBe(HIDDEN_AMOUNT);
  });

  it('null amount renders as em dash', () => {
    expect(formatMoney(null)).toBe('—');
  });
});

describe('formatSignedAmount — receipt visualisation', () => {
  it('ingreso → green and "+"', () => {
    const r = formatSignedAmount({ amount: 1000, payment_type: 'ingreso', currency: 'ARS' });
    expect(r.text).toBe('+1.000,00 ARS');
    expect(r.color).toBe(colors.success);
  });

  it('egreso → red and "-" (amount stored positive)', () => {
    const r = formatSignedAmount({ amount: 1234.5, payment_type: 'egreso', currency: 'ARS' });
    expect(r.text).toBe('-1.234,50 ARS');
    expect(r.color).toBe(colors.danger);
  });

  it('null amount → em dash, muted', () => {
    const r = formatSignedAmount({ amount: null, payment_type: 'egreso', currency: 'ARS' });
    expect(r.text).toBe('—');
  });
});
