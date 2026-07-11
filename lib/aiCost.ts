/**
 * lib/aiCost.ts
 * Costo estimado en USD de una extracción, según el modelo y los tokens que
 * reporta la API. Precios hardcodeados ($/millón de tokens) — actualizar al
 * cambiar de modelo. Se guarda el costo SNAPSHOT al momento de la llamada
 * (los precios cambian; los tokens crudos permiten recalcular).
 */

const PRICES_PER_MTOK: Record<string, { input: number; output: number }> = {
  'claude-haiku-4-5': { input: 1, output: 5 },
  'claude-sonnet-4-6': { input: 3, output: 15 },
  'claude-sonnet-5': { input: 3, output: 15 },
};

export function computeAiCostUsd(
  model: string | null,
  inputTokens: number | null,
  outputTokens: number | null,
): number | null {
  if (!model || inputTokens == null || outputTokens == null) return null;
  const price = PRICES_PER_MTOK[model];
  if (!price) return null;
  const cost = (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
  // 6 decimales alcanzan para centésimas de centavo sin ruido de float.
  return Math.round(cost * 1_000_000) / 1_000_000;
}
