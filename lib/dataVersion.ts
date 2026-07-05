/**
 * lib/dataVersion.ts
 * Contadores de versión en memoria para invalidación de caches de pantalla.
 *
 * Cada mutación en la capa repo bumpea el scope que corresponda; las pantallas
 * comparan el snapshot de su última carga contra la versión actual en cada
 * focus y sólo refetchean si hubo un cambio real. Mismo patrón de singleton a
 * nivel módulo que lib/hideAmounts.ts.
 *
 * Scopes:
 *  - 'receipts': filas de comprobantes (captura, edición, confirmación, etc.)
 *  - 'catalog' : aliases, tags, presupuestos, recurrentes — datos de referencia
 *    que cambian poco; separado para que una captura no invalide el cache del
 *    alias resolver.
 */

export type DataScope = 'receipts' | 'catalog';

export interface DataVersions {
  receipts: number;
  catalog: number;
}

let _versions: DataVersions = { receipts: 0, catalog: 0 };

export function getVersion(scope: DataScope): number {
  return _versions[scope];
}

export function getVersions(): DataVersions {
  return { ..._versions };
}

export function bumpVersion(...scopes: DataScope[]): void {
  for (const s of scopes) {
    _versions = { ..._versions, [s]: _versions[s] + 1 };
  }
}

export function bumpAll(): void {
  bumpVersion('receipts', 'catalog');
}

export function versionsEqual(a: DataVersions | null, b: DataVersions): boolean {
  return !!a && a.receipts === b.receipts && a.catalog === b.catalog;
}
