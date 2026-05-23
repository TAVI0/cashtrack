import {
  parseTags,
  serializeTags,
  parseExtraData,
  serializeExtraData,
} from '../json';

describe('parseTags', () => {
  it('returns [] for null', () => {
    expect(parseTags(null)).toEqual([]);
  });

  it('returns [] for undefined', () => {
    expect(parseTags(undefined)).toEqual([]);
  });

  it('returns [] for empty string', () => {
    expect(parseTags('')).toEqual([]);
  });

  it('parses a valid JSON array of strings', () => {
    expect(parseTags('["uber","taxi"]')).toEqual(['uber', 'taxi']);
  });

  it('returns [] for invalid JSON', () => {
    expect(parseTags('not-json')).toEqual([]);
  });
});

describe('serializeTags', () => {
  it('serializes a string array to JSON', () => {
    expect(serializeTags(['uber'])).toBe('["uber"]');
  });

  it('returns "[]" for null', () => {
    expect(serializeTags(null as unknown as string[])).toBe('[]');
  });
});

describe('parseExtraData', () => {
  it('returns {} for null', () => {
    expect(parseExtraData(null)).toEqual({});
  });

  it('parses a valid JSON object', () => {
    expect(parseExtraData('{"foo":"bar"}')).toEqual({ foo: 'bar' });
  });

  it('returns {} for malformed JSON', () => {
    expect(parseExtraData('bad{')).toEqual({});
  });
});

describe('serializeExtraData', () => {
  it('returns "{}" for null', () => {
    expect(serializeExtraData(null)).toBe('{}');
  });

  it('serializes an object to JSON', () => {
    expect(serializeExtraData({ a: 1 })).toBe('{"a":1}');
  });
});
