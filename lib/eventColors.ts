/**
 * lib/eventColors.ts
 * Colores seleccionables para eventos + variantes a tono (chip, fondo de card,
 * borde) derivadas del hex base, y un resolver compartido event_id → Event
 * con el mismo patrón de cache por versión que lib/useAliasResolver.ts.
 */

import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { listEvents, type Event } from './eventsRepo';
import { getVersion } from './dataVersion';
import { colors } from './theme';

/** Paleta seleccionable en el form de evento. El primero es el default. */
export const EVENT_COLORS = [
  '#4f8ef7', // azul
  '#2ebd85', // verde
  '#f59e0b', // ámbar
  '#ef5350', // rojo
  '#a855f7', // violeta
  '#ec4899', // rosa
  '#14b8a6', // teal
  '#f97316', // naranja
] as const;

export interface EventTone {
  /** Texto e íconos. */
  main: string;
  /** Fondo de chip/globito. */
  bg: string;
  /** Fondo sutil para cards. */
  bgSoft: string;
  /** Borde de cards. */
  border: string;
  /** Fondo SÓLIDO de card: bgElevated mezclado con el color (para no perder
      la elevación al tintar las cajas del detalle). */
  card: string;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** Variantes a tono del color del evento. NULL/inválido cae en el accent. */
export function eventTone(color: string | null | undefined): EventTone {
  const base = (color && hexToRgb(color) ? color : colors.accent) as string;
  const { r, g, b } = hexToRgb(base)!;
  const el = hexToRgb(colors.bgElevated)!;
  const mix = (a: number, c: number) => Math.round(a + (c - a) * 0.08);
  return {
    main: base,
    bg: `rgba(${r},${g},${b},0.15)`,
    bgSoft: `rgba(${r},${g},${b},0.06)`,
    border: `rgba(${r},${g},${b},0.45)`,
    card: `rgb(${mix(el.r, r)},${mix(el.g, g)},${mix(el.b, b)})`,
  };
}

export type EventResolver = (eventId: string | null | undefined) => Event | null;

const NOOP: EventResolver = () => null;

let _pending: { version: number; promise: Promise<EventResolver> } | null = null;
let _resolved: { version: number; resolver: EventResolver } | null = null;

function buildResolver(events: Event[]): EventResolver {
  const byId = new Map(events.map((e) => [e.id, e]));
  return (eventId) => (eventId ? byId.get(eventId) ?? null : null);
}

function getSharedResolver(): Promise<EventResolver> {
  // Los eventos bumpean la versión 'receipts' (ver eventsRepo).
  const v = getVersion('receipts');
  if (!_pending || _pending.version !== v) {
    const promise = listEvents()
      .then((events) => {
        const r = buildResolver(events);
        _resolved = { version: v, resolver: r };
        return r;
      })
      .catch((err) => {
        if (_pending?.version === v) _pending = null;
        throw err;
      });
    _pending = { version: v, promise };
  }
  return _pending.promise;
}

/**
 * Resolver compartido para que cada ReceiptCard muestre el evento (nombre y
 * color) sin que la pantalla padre tenga que pasar la lista de eventos.
 */
export function useEventResolver(): EventResolver {
  const [resolver, setResolver] = useState<EventResolver>(() =>
    _resolved && _resolved.version === getVersion('receipts') ? _resolved.resolver : NOOP,
  );

  const subscribe = useCallback(() => {
    let cancelled = false;
    getSharedResolver()
      .then((r) => {
        if (!cancelled) setResolver(() => r);
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(subscribe, [subscribe]);
  useFocusEffect(subscribe);

  return resolver;
}
