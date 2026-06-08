/**
 * lib/export.ts
 * CSV export helpers. Uses expo-file-system + expo-sharing.
 */

import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { listReceiptsForExport } from './receipts';
import type { Status, Receipt } from './types';

const CSV_COLUMNS: Array<keyof Receipt> = [
  'id',
  'created_at',
  'receipt_date',
  'amount',
  'currency',
  'payment_type',
  'payment_method',
  'document_type',
  'category',
  'counterparty_name',
  'payment_platform',
  'description',
  'status',
];

/** RFC 4180: wrap value in quotes if it contains comma, newline or quote. */
function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function csvRow(values: unknown[]): string {
  return values.map(csvCell).join(',');
}

/** Builds and returns a CSV string from filtered receipts. */
export async function buildReceiptsCsv(opts: {
  from?: string;
  to?: string;
  status?: Status;
}): Promise<string> {
  const receipts = await listReceiptsForExport(opts);

  const header = CSV_COLUMNS.join(',');
  const rows = receipts.map((r) => csvRow(CSV_COLUMNS.map((col) => r[col])));

  return [header, ...rows].join('\r\n');
}

/** Writes CSV to a temp file and opens the OS share sheet. */
export async function shareReceiptsCsv(opts: {
  from?: string;
  to?: string;
  status?: Status;
}): Promise<void> {
  const csv = await buildReceiptsCsv(opts);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const path = `${FileSystem.documentDirectory}cashtrack-export-${timestamp}.csv`;
  await FileSystem.writeAsStringAsync(path, csv, { encoding: FileSystem.EncodingType.UTF8 });

  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error('La función de compartir no está disponible en este dispositivo.');
  }

  await Sharing.shareAsync(path, {
    mimeType: 'text/csv',
    dialogTitle: 'Exportar comprobantes',
    UTI: 'public.comma-separated-values-text',
  });
}
