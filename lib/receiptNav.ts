/**
 * lib/receiptNav.ts
 * Lista de navegación efímera para el detalle de comprobante.
 *
 * La pantalla que abre el detalle (historial, pendientes) guarda acá el orden
 * visible (filtrado + ordenado) al momento de tocar una card; el detalle lo
 * usa para el swipe al comprobante anterior/siguiente. Vive en memoria de
 * módulo: no persiste ni necesita hacerlo.
 */

let navIds: string[] = [];

export function setReceiptNavIds(ids: string[]): void {
  navIds = ids;
}

export interface ReceiptNavInfo {
  prevId: string | null;
  nextId: string | null;
  /** -1 si el comprobante no está en la lista (ej: se llegó desde captura). */
  index: number;
  total: number;
}

export function getReceiptNav(id: string): ReceiptNavInfo {
  const i = navIds.indexOf(id);
  if (i === -1) return { prevId: null, nextId: null, index: -1, total: navIds.length };
  return {
    prevId: i > 0 ? navIds[i - 1] : null,
    nextId: i < navIds.length - 1 ? navIds[i + 1] : null,
    index: i,
    total: navIds.length,
  };
}
