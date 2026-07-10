import { hashImageBase64 } from '../imageHash';

describe('hashImageBase64 — huella para dedup exacto', () => {
  it('produces the canonical SHA-256 for a known vector', () => {
    // Vector estándar FIPS 180-2: sha256("abc")
    expect(hashImageBase64('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('is deterministic and input-sensitive', () => {
    const b64 = 'iVBORw0KGgoAAAANSUhEUg==';
    expect(hashImageBase64(b64)).toBe(hashImageBase64(b64));
    expect(hashImageBase64(b64)).not.toBe(hashImageBase64(b64 + 'A'));
  });
});
