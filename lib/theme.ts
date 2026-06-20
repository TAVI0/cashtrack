export const colors = {
  bg: '#0b0f17',
  bgElevated: '#141a24',
  bgInput: '#1a212e',
  border: '#222a38',
  text: '#e6e8eb',
  textMuted: '#8b94a3',
  accent: '#3b82f6',
  accentText: '#ffffff',
  statusConfirmedBg: '#0f2e1a',
  statusConfirmedText: '#34d399',
  statusPendingBg: '#2e2412',
  statusPendingText: '#fbbf24',
  statusIgnoredBg: '#1f2430',
  statusIgnoredText: '#9ca3af',
  danger: '#ef4444',
  success: '#22c55e',
} as const;

/**
 * Distinct, readable slice colours for charts (pie/donut).
 * Ordered for maximum contrast between adjacent slices. The last entry
 * (greyish) is reserved by convention for the "Sin otra etiqueta" bucket.
 */
export const chartPalette = [
  '#3b82f6', // azul
  '#f59e0b', // ámbar
  '#10b981', // esmeralda
  '#ef4444', // rojo
  '#a855f7', // violeta
  '#ec4899', // rosa
  '#14b8a6', // teal
  '#eab308', // amarillo
  '#6366f1', // índigo
  '#f97316', // naranja
] as const;

/** Colour used for the residual "Sin otra etiqueta" / "Sin etiqueta" slice. */
export const chartResidualColor = '#64748b';
