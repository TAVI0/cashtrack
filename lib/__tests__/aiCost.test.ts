import { computeAiCostUsd } from '../aiCost';

describe('computeAiCostUsd — costo snapshot de extracción', () => {
  it('computes haiku 4.5 pricing ($1 in / $5 out per MTok)', () => {
    // 3.000 in + 400 out → 0.003 + 0.002 = 0.005
    expect(computeAiCostUsd('claude-haiku-4-5', 3000, 400)).toBe(0.005);
  });

  it('returns null for unknown models or missing tokens', () => {
    expect(computeAiCostUsd('modelo-desconocido', 1000, 100)).toBeNull();
    expect(computeAiCostUsd(null, 1000, 100)).toBeNull();
    expect(computeAiCostUsd('claude-haiku-4-5', null, 100)).toBeNull();
    expect(computeAiCostUsd('claude-haiku-4-5', 1000, null)).toBeNull();
  });
});
