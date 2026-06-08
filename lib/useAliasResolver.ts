/**
 * lib/useAliasResolver.ts
 * Hook que construye el AliasResolver una sola vez por foco de pantalla.
 * El resolver es una función pura sobre un Map en memoria — barato de invocar
 * desde cada render de card.
 */

import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { buildAliasResolver, type AliasResolver } from './aliasesRepo';

const NOOP: AliasResolver = () => null;

export function useAliasResolver(): AliasResolver {
  const [resolver, setResolver] = useState<AliasResolver>(() => NOOP);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      buildAliasResolver().then((r) => {
        if (!cancelled) setResolver(() => r);
      });
      return () => {
        cancelled = true;
      };
    }, []),
  );

  return resolver;
}
