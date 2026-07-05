import {
  getVersion,
  getVersions,
  bumpVersion,
  bumpAll,
  versionsEqual,
} from '../dataVersion';

describe('dataVersion', () => {
  it('bumpVersion incrementa sólo el scope indicado', () => {
    const before = getVersions();
    bumpVersion('receipts');
    expect(getVersion('receipts')).toBe(before.receipts + 1);
    expect(getVersion('catalog')).toBe(before.catalog);
  });

  it('bumpAll incrementa ambos scopes', () => {
    const before = getVersions();
    bumpAll();
    expect(getVersion('receipts')).toBe(before.receipts + 1);
    expect(getVersion('catalog')).toBe(before.catalog + 1);
  });

  it('getVersions devuelve una copia (mutarla no afecta el estado interno)', () => {
    const snap = getVersions();
    snap.receipts = 9999;
    expect(getVersion('receipts')).not.toBe(9999);
  });

  it('versionsEqual: null nunca es igual (fuerza la primera carga)', () => {
    expect(versionsEqual(null, getVersions())).toBe(false);
  });

  it('versionsEqual: snapshot igual → true; tras un bump → false', () => {
    const snap = getVersions();
    expect(versionsEqual(snap, getVersions())).toBe(true);
    bumpVersion('catalog');
    expect(versionsEqual(snap, getVersions())).toBe(false);
  });
});
