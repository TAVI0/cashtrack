/**
 * lib/useAliasResolver.ts
 * Hook que entrega el AliasResolver desde un cache COMPARTIDO a nivel módulo,
 * invalidado por la versión de catálogo (lib/dataVersion.ts).
 *
 * Antes cada card construía su propio resolver con una query completa en cada
 * focus (N cards = N queries + parpadeo nombre-crudo→alias). Ahora todas las
 * cards comparten UNA promise por versión de catálogo, y si el resolver ya
 * está resuelto el useState arranca con él de forma síncrona → la primera
 * pintada ya muestra el alias, sin parpadeo.
 */

import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { buildAliasResolver, type AliasResolver } from './aliasesRepo';
import { getVersion } from './dataVersion';

const NOOP: AliasResolver = () => null;

let _pending: { version: number; promise: Promise<AliasResolver> } | null = null;
let _resolved: { version: number; resolver: AliasResolver } | null = null;

function getSharedResolver(): Promise<AliasResolver> {
  const v = getVersion('catalog');
  if (!_pending || _pending.version !== v) {
    const promise = buildAliasResolver()
      .then((r) => {
        _resolved = { version: v, resolver: r };
        return r;
      })
      .catch((err) => {
        // Limpia el cache para que el próximo caller reintente.
        if (_pending?.version === v) _pending = null;
        throw err;
      });
    _pending = { version: v, promise };
  }
  return _pending.promise;
}

export function useAliasResolver(): AliasResolver {
  const [resolver, setResolver] = useState<AliasResolver>(() =>
    _resolved && _resolved.version === getVersion('catalog') ? _resolved.resolver : NOOP,
  );

  const subscribe = useCallback(() => {
    let cancelled = false;
    getSharedResolver()
      .then((r) => {
        // Si el resolver no cambió, setState con la misma referencia hace
        // bail-out de React → cero re-render.
        if (!cancelled) setResolver(() => r);
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, []);

  // Al MONTAR: cubre las cards pre-montadas en background (pestaña con
  // lazy:false) para que el alias ya esté aplicado antes del primer focus.
  useEffect(subscribe, [subscribe]);
  // Al recuperar FOCUS: cubre invalidaciones del catálogo entre visitas.
  useFocusEffect(subscribe);

  return resolver;
}
