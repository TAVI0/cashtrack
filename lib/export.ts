/**
 * lib/export.ts
 * CSV export helpers. Uses expo-file-system + expo-sharing.
 */

import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import JSZip from 'jszip';
import { listReceiptsForExport } from './receipts';
import { getDb, DB_NAME } from './db';
import type { Status, Receipt } from './types';

const SQLITE_DIR = `${FileSystem.documentDirectory}SQLite/`;
const DB_PATH = `${SQLITE_DIR}${DB_NAME}`;
const RECEIPTS_DIR = `${FileSystem.documentDirectory}receipts/`;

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

// ---------------------------------------------------------------------------
// Full backup (.zip) — base SQLite + imágenes. Par sin pérdida del import.
// ---------------------------------------------------------------------------

/**
 * Exporta un backup COMPLETO como `.zip`: la base SQLite (`cashtrack.db`) más
 * todas las imágenes de comprobantes (`receipts/<id>.jpg`). Es exactamente lo
 * que `importDatabase()` espera para restaurar sin perder nada.
 *
 * La base corre en modo WAL, así que primero hacemos un checkpoint (TRUNCATE)
 * para volcar el sidecar `-wal` al archivo principal antes de leerlo. Sin esto,
 * el backup podría quedar sin las escrituras recientes.
 *
 * jszip es JS puro (sin módulo nativo) → entregable por OTA.
 */
export async function shareDatabaseBackup(): Promise<void> {
  const db = await getDb();
  await db.execAsync('PRAGMA wal_checkpoint(TRUNCATE);');

  const info = await FileSystem.getInfoAsync(DB_PATH);
  if (!info.exists) {
    throw new Error('No se encontró la base de datos para exportar.');
  }

  const zip = new JSZip();

  // Base de datos.
  const dbB64 = await FileSystem.readAsStringAsync(DB_PATH, {
    encoding: FileSystem.EncodingType.Base64,
  });
  zip.file(DB_NAME, dbB64, { base64: true });

  // Imágenes de comprobantes (si las hay).
  const dirInfo = await FileSystem.getInfoAsync(RECEIPTS_DIR);
  if (dirInfo.exists && dirInfo.isDirectory) {
    const names = await FileSystem.readDirectoryAsync(RECEIPTS_DIR);
    for (const name of names) {
      const b64 = await FileSystem.readAsStringAsync(`${RECEIPTS_DIR}${name}`, {
        encoding: FileSystem.EncodingType.Base64,
      });
      zip.file(`receipts/${name}`, b64, { base64: true });
    }
  }

  const zipB64 = await zip.generateAsync({ type: 'base64' });

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dest = `${FileSystem.cacheDirectory}cashtrack-backup-${timestamp}.zip`;
  await FileSystem.deleteAsync(dest, { idempotent: true });
  await FileSystem.writeAsStringAsync(dest, zipB64, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error('La función de compartir no está disponible en este dispositivo.');
  }

  await Sharing.shareAsync(dest, {
    mimeType: 'application/zip',
    dialogTitle: 'Exportar backup (base + imágenes)',
    UTI: 'public.zip-archive',
  });
}
