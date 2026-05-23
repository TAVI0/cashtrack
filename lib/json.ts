/**
 * lib/json.ts
 * Pure JSON helpers for serializing/deserializing stored fields.
 * No imports from expo-sqlite or project modules — fully testable in isolation.
 */

export function parseTags(raw: string | null | undefined): string[] {
  if (raw == null || raw === '') return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((t): t is string => typeof t === 'string');
  } catch {
    return [];
  }
}

export function serializeTags(tags: string[] | null | undefined): string {
  if (tags == null) return '[]';
  return JSON.stringify(tags);
}

export function parseExtraData(
  raw: string | null | undefined,
): Record<string, unknown> {
  if (raw == null || raw === '') return {};
  try {
    const parsed = JSON.parse(raw);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return {};
    }
    return parsed as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function serializeExtraData(
  data: Record<string, unknown> | null | undefined,
): string {
  if (data == null) return '{}';
  return JSON.stringify(data);
}
