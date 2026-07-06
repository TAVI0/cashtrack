// Paleta portada del diseño expense-tracker (v0/shadcn dark con tinte azul):
// background oklch(0.16 0.012 260), card oklch(0.205 0.014 260),
// primary oklch(0.62 0.17 255), success oklch(0.7 0.16 158),
// destructive oklch(0.65 0.22 22), border blanco al 10%.
export const colors = {
  bg: '#14161f',
  bgElevated: '#1d202b',
  bgInput: '#262a37',
  border: 'rgba(255,255,255,0.10)',
  text: '#f2f3f7',
  textMuted: '#9ba3b5',
  accent: '#4f8ef7',
  accentText: '#ffffff',
  statusConfirmedBg: 'rgba(46,189,133,0.15)',
  statusConfirmedText: '#2ebd85',
  statusPendingBg: 'rgba(251,191,36,0.15)',
  statusPendingText: '#fbbf24',
  statusIgnoredBg: 'rgba(155,163,181,0.15)',
  statusIgnoredText: '#9ba3b5',
  danger: '#ef5350',
  success: '#2ebd85',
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
