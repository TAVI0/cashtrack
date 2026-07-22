/**
 * lib/eventsRepo.ts
 * Eventos: agrupar comprobantes por ocasión de la vida real (cumple, salida,
 * viaje) para comparar costos en estadísticas.
 *
 * Modelo (spec aprobada 10/7/2026):
 * - Ciclo de vida: open | closed. Cerrado = archivado, no aparece en la lista
 *   principal, REABRIBLE.
 * - Activación: is_active marca "el evento de HOY" — A LO SUMO UNO activo
 *   (invariante mantenida acá: activar uno desactiva el resto; cerrar
 *   también desactiva). El activo pre-marca el checkbox en la captura.
 * - La asignación de comprobantes existentes admite cualquier evento ABIERTO.
 */

import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from './db';
import { bumpVersion } from './dataVersion';

export interface Event {
  id: string;
  name: string;
  /** Breve, opcional — se muestra en el menú de long-press del chip. */
  description: string | null;
  /** Hex de la paleta de lib/eventColors.ts. NULL = tono accent por defecto. */
  color: string | null;
  status: 'open' | 'closed';
  is_active: 0 | 1;
  created_at: string;
  closed_at: string | null;
}

export async function createEvent(
  name: string,
  description?: string,
  color?: string,
): Promise<Event> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('El evento necesita un nombre.');
  const db = await getDb();
  const now = new Date().toISOString();
  const event: Event = {
    id: uuidv4(),
    name: trimmed,
    description: description?.trim() || null,
    color: color ?? null,
    status: 'open',
    is_active: 0,
    created_at: now,
    closed_at: null,
  };
  await db.runAsync(
    `INSERT INTO events (id, name, description, color, status, is_active, created_at, closed_at, updated_at)
     VALUES (?, ?, ?, ?, 'open', 0, ?, NULL, ?)`,
    [event.id, event.name, event.description, event.color, event.created_at, now],
  );
  bumpVersion('receipts');
  return event;
}

/** Edita nombre, descripción y/o color del evento. */
export async function updateEvent(
  id: string,
  patch: { name?: string; description?: string | null; color?: string | null },
): Promise<void> {
  const db = await getDb();
  const sets: string[] = [];
  const params: (string | null)[] = [];
  if (patch.name !== undefined) {
    const trimmed = patch.name.trim();
    if (!trimmed) throw new Error('El evento necesita un nombre.');
    sets.push('name = ?');
    params.push(trimmed);
  }
  if (patch.description !== undefined) {
    sets.push('description = ?');
    params.push(patch.description?.trim() || null);
  }
  if (patch.color !== undefined) {
    sets.push('color = ?');
    params.push(patch.color);
  }
  if (sets.length === 0) return;
  sets.push('updated_at = ?');
  params.push(new Date().toISOString());
  params.push(id);
  await db.runAsync(`UPDATE events SET ${sets.join(', ')} WHERE id = ?`, params);
  bumpVersion('receipts');
}

/** Lista eventos; sin filtro devuelve todos (abiertos primero, más nuevos arriba). */
export async function listEvents(status?: 'open' | 'closed'): Promise<Event[]> {
  const db = await getDb();
  const where = status ? `WHERE status = ?` : '';
  const params = status ? [status] : [];
  const rows = await db.getAllAsync<Event>(
    `SELECT * FROM events ${where}
     ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, is_active DESC, created_at DESC`,
    params,
  );
  return rows;
}

/** El evento activo ("de hoy"), o null. */
export async function getActiveEvent(): Promise<Event | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<Event>(
    `SELECT * FROM events WHERE is_active = 1 AND status = 'open' LIMIT 1`,
  );
  return row ?? null;
}

/** Activa un evento abierto y desactiva cualquier otro (invariante: uno solo). */
export async function activateEvent(id: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync(`UPDATE events SET is_active = 0, updated_at = ? WHERE is_active = 1`, [now]);
    await db.runAsync(
      `UPDATE events SET is_active = 1, updated_at = ? WHERE id = ? AND status = 'open'`,
      [now, id],
    );
  });
  bumpVersion('receipts');
}

export async function deactivateEvent(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`UPDATE events SET is_active = 0, updated_at = ? WHERE id = ?`, [new Date().toISOString(), id]);
  bumpVersion('receipts');
}

/** Cierra (archiva) el evento. Deja de estar activo; sus comprobantes lo conservan. */
export async function closeEvent(id: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.runAsync(
    `UPDATE events SET status = 'closed', is_active = 0, closed_at = ?, updated_at = ? WHERE id = ?`,
    [now, now, id],
  );
  bumpVersion('receipts');
}

export async function reopenEvent(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE events SET status = 'open', closed_at = NULL, updated_at = ? WHERE id = ?`,
    [new Date().toISOString(), id],
  );
  bumpVersion('receipts');
}
