/**
 * lib/importDb.ts
 * Importa un backup, reemplazando los datos actuales.
 *
 * Acepta dos formatos:
 *  - `.zip` (backup nuevo): contiene `cashtrack.db` + `receipts/<id>.jpg`.
 *    Restaura la base Y las imágenes.
 *  - `.db` (backup viejo): solo la base SQLite.
 *
 * Flujo seguro para la base:
 *  1. Se elige un archivo (DocumentPicker, copiado a cache).
 *  2. Se clasifica por magic bytes (ZIP `PK\3\4` vs SQLite).
 *  3. Se hace backup de la base actual.
 *  4. Se cierra el handle vivo y se reemplaza el archivo + se borran los
 *     sidecars WAL/SHM.
 *  5. Se reabre (corre migraciones para alinear el schema).
 *  6. Si algo falla, se restaura el backup.
 *  7. (ZIP) recién con la base OK, se vuelcan las imágenes (best-effort).
 */

import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import JSZip from 'jszip';
import { closeDb, getDb, DB_NAME } from './db';
import { bumpAll } from './dataVersion';

const SQLITE_DIR = `${FileSystem.documentDirectory}SQLite/`;
const DB_PATH = `${SQLITE_DIR}${DB_NAME}`;
const RECEIPTS_DIR = `${FileSystem.documentDirectory}receipts/`;

// base64 de los primeros 15 bytes ASCII "SQLite format 3" — firma de toda
// base SQLite válida.
const SQLITE_MAGIC_B64 = 'U1FMaXRlIGZvcm1hdCAz';
// base64 de los primeros 3 bytes de la firma ZIP "PK\x03" (de "PK\x03\x04").
const ZIP_MAGIC_PREFIX = 'UEsD';

export type ImportResult = { status: 'imported' } | { status: 'canceled' };

/** Abre el selector de archivos y devuelve la URI elegida (o null si canceló). */
async function pickDatabaseFile(): Promise<string | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
  });
  if (res.canceled || !res.assets?.[0]) return null;
  return res.assets[0].uri;
}

/** Lee los primeros bytes (base64) para clasificar el archivo. */
async function readHead(uri: string, length: number): Promise<string> {
  try {
    return await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
      position: 0,
      length,
    });
  } catch {
    return '';
  }
}

async function isSqliteFile(uri: string): Promise<boolean> {
  return (await readHead(uri, 15)) === SQLITE_MAGIC_B64;
}

async function removeDbFiles(): Promise<void> {
  await FileSystem.deleteAsync(DB_PATH, { idempotent: true });
  await FileSystem.deleteAsync(`${DB_PATH}-wal`, { idempotent: true });
  await FileSystem.deleteAsync(`${DB_PATH}-shm`, { idempotent: true });
}

/**
 * Reemplaza la base actual con respaldo + rollback. `writeNewDb` es responsable
 * de dejar el nuevo archivo en DB_PATH (copiar o escribir bytes). Si la reapertura
 * falla, restaura la base previa y lanza un error legible.
 */
async function withDbReplace(writeNewDb: () => Promise<void>): Promise<void> {
  // expo-sqlite guarda las bases en este subdirectorio; aseguramos que exista.
  await FileSystem.makeDirectoryAsync(SQLITE_DIR, { intermediates: true }).catch(() => null);

  // Cerramos el handle vivo para poder pisar el archivo.
  await closeDb();

  const backupPath = `${DB_PATH}.bak`;
  const existing = await FileSystem.getInfoAsync(DB_PATH);
  if (existing.exists) {
    await FileSystem.deleteAsync(backupPath, { idempotent: true });
    await FileSystem.copyAsync({ from: DB_PATH, to: backupPath });
  }

  try {
    await removeDbFiles();
    await writeNewDb();

    // Reabre y corre migraciones. Si la base está corrupta, esto tira y
    // caemos al rollback.
    const db = await getDb();
    await db.getFirstAsync('SELECT 1');

    await FileSystem.deleteAsync(backupPath, { idempotent: true });
  } catch (err) {
    // Rollback: restauramos la base previa.
    await closeDb();
    const bak = await FileSystem.getInfoAsync(backupPath);
    if (bak.exists) {
      await removeDbFiles();
      await FileSystem.copyAsync({ from: backupPath, to: DB_PATH });
      await FileSystem.deleteAsync(backupPath, { idempotent: true });
    }
    await getDb().catch(() => null); // reabrir la base previa
    throw new Error(
      'No se pudo importar la base. Se restauró la anterior. ' +
        (err instanceof Error ? err.message : String(err)),
    );
  }
}

/** Busca la entrada de base de datos dentro del zip. */
function findDbEntry(zip: JSZip): JSZip.JSZipObject | null {
  const exact = zip.files[DB_NAME];
  if (exact && !exact.dir) return exact;
  const candidate = Object.values(zip.files).find(
    (f) => !f.dir && f.name.toLowerCase().endsWith('.db'),
  );
  return candidate ?? null;
}

/** Vuelca las imágenes `receipts/*` del zip al directorio local. Best-effort. */
async function extractImages(zip: JSZip): Promise<void> {
  const entries = Object.values(zip.files).filter(
    (f) => !f.dir && f.name.startsWith('receipts/'),
  );
  if (entries.length === 0) return;

  await FileSystem.makeDirectoryAsync(RECEIPTS_DIR, { intermediates: true }).catch(() => null);
  for (const entry of entries) {
    const base = entry.name.slice('receipts/'.length);
    if (!base) continue;
    const b64 = await entry.async('base64');
    await FileSystem.writeAsStringAsync(`${RECEIPTS_DIR}${base}`, b64, {
      encoding: FileSystem.EncodingType.Base64,
    });
  }
}

async function importFromZip(uri: string): Promise<void> {
  const wholeB64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(wholeB64, { base64: true });
  } catch {
    throw new Error('No se pudo abrir el archivo .zip.');
  }

  const dbEntry = findDbEntry(zip);
  if (!dbEntry) {
    throw new Error('El .zip no contiene una base de datos (cashtrack.db).');
  }
  const dbB64 = await dbEntry.async('base64');

  await withDbReplace(async () => {
    await FileSystem.writeAsStringAsync(DB_PATH, dbB64, {
      encoding: FileSystem.EncodingType.Base64,
    });
  });

  // Recién con la base importada OK, restauramos las imágenes. Que esto falle
  // no debe deshacer una base ya importada correctamente.
  try {
    await extractImages(zip);
  } catch (err) {
    console.warn('[import] no se pudieron restaurar algunas imágenes', err);
  }
}

/**
 * Importa un backup (.zip o .db) elegido por el usuario.
 * Lanza un Error con mensaje legible si el archivo no es válido o si la
 * importación falla (en ese caso restaura la base previa).
 */
export async function importDatabase(): Promise<ImportResult> {
  const uri = await pickDatabaseFile();
  if (!uri) return { status: 'canceled' };

  const head = await readHead(uri, 4);
  if (head.startsWith(ZIP_MAGIC_PREFIX)) {
    await importFromZip(uri);
    bumpAll(); // se reemplazó la base entera → invalidar todos los caches
    return { status: 'imported' };
  }

  if (!(await isSqliteFile(uri))) {
    throw new Error('El archivo elegido no es un backup válido (.zip o base SQLite).');
  }

  await withDbReplace(() => FileSystem.copyAsync({ from: uri, to: DB_PATH }));
  bumpAll(); // se reemplazó la base entera → invalidar todos los caches
  return { status: 'imported' };
}
