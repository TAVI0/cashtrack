/**
 * lib/importDb.ts
 * Importa una base SQLite existente, reemplazando la actual.
 *
 * Flujo seguro:
 *  1. El usuario elige un archivo (DocumentPicker, copiado a cache).
 *  2. Se valida que sea un SQLite real (magic header).
 *  3. Se hace backup de la base actual.
 *  4. Se cierra el handle vivo y se reemplaza el archivo + se borran los
 *     sidecars WAL/SHM.
 *  5. Se reabre (corre migraciones para alinear el schema).
 *  6. Si algo falla, se restaura el backup.
 */

import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { closeDb, getDb, DB_NAME } from './db';

const SQLITE_DIR = `${FileSystem.documentDirectory}SQLite/`;
const DB_PATH = `${SQLITE_DIR}${DB_NAME}`;

// base64 de los primeros 15 bytes ASCII "SQLite format 3" — firma de todo
// archivo de base SQLite válido.
const SQLITE_MAGIC_B64 = 'U1FMaXRlIGZvcm1hdCAz';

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

/** Lee los primeros bytes y verifica la firma SQLite. */
async function isSqliteFile(uri: string): Promise<boolean> {
  try {
    const header = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
      position: 0,
      length: 15,
    });
    return header === SQLITE_MAGIC_B64;
  } catch {
    return false;
  }
}

async function removeDbFiles(): Promise<void> {
  await FileSystem.deleteAsync(DB_PATH, { idempotent: true });
  await FileSystem.deleteAsync(`${DB_PATH}-wal`, { idempotent: true });
  await FileSystem.deleteAsync(`${DB_PATH}-shm`, { idempotent: true });
}

/**
 * Reemplaza la base actual por la del archivo elegido por el usuario.
 * Lanza un Error con mensaje legible si el archivo no es válido o si la
 * importación falla (en ese caso restaura la base previa).
 */
export async function importDatabase(): Promise<ImportResult> {
  const uri = await pickDatabaseFile();
  if (!uri) return { status: 'canceled' };

  if (!(await isSqliteFile(uri))) {
    throw new Error('El archivo elegido no es una base SQLite válida.');
  }

  // expo-sqlite guarda las bases en este subdirectorio; nos aseguramos de que exista.
  await FileSystem.makeDirectoryAsync(SQLITE_DIR, { intermediates: true }).catch(() => null);

  // Cerramos el handle vivo para poder pisar el archivo.
  await closeDb();

  // Backup de la base actual para poder volver atrás si algo sale mal.
  const backupPath = `${DB_PATH}.bak`;
  const existing = await FileSystem.getInfoAsync(DB_PATH);
  if (existing.exists) {
    await FileSystem.deleteAsync(backupPath, { idempotent: true });
    await FileSystem.copyAsync({ from: DB_PATH, to: backupPath });
  }

  try {
    await removeDbFiles();
    await FileSystem.copyAsync({ from: uri, to: DB_PATH });

    // Reabre y corre migraciones. Si la base está corrupta, esto tira y
    // caemos al rollback.
    const db = await getDb();
    await db.getFirstAsync('SELECT 1');

    // Éxito: descartamos el backup.
    await FileSystem.deleteAsync(backupPath, { idempotent: true });
    return { status: 'imported' };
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
