/**
 * lib/hideAmounts.ts
 * Singleton hook for "ocultar montos" privacy toggle.
 * Persists to expo-secure-store; notifies all subscribers synchronously.
 */

import { useState, useEffect } from 'react';
import * as SecureStore from 'expo-secure-store';

const KEY = 'cashtrack.hide-amounts';

// Module-level singleton state
let _hidden = false;
const _listeners = new Set<() => void>();

function notify() {
  _listeners.forEach((fn) => fn());
}

// Async bootstrap — reads stored value once on first import
let _bootstrapped = false;
async function bootstrap() {
  if (_bootstrapped) return;
  _bootstrapped = true;
  try {
    const stored = await SecureStore.getItemAsync(KEY);
    if (stored === 'true') {
      _hidden = true;
      notify();
    }
  } catch {
    // ignore — default stays false
  }
}
bootstrap();

export function useHideAmounts(): { hidden: boolean; toggle: () => void } {
  const [hidden, setHidden] = useState(_hidden);

  useEffect(() => {
    // Sync with singleton on mount (bootstrap may have finished)
    setHidden(_hidden);

    const fn = () => setHidden(_hidden);
    _listeners.add(fn);
    return () => {
      _listeners.delete(fn);
    };
  }, []);

  function toggle() {
    _hidden = !_hidden;
    notify();
    SecureStore.setItemAsync(KEY, _hidden ? 'true' : 'false').catch(() => null);
  }

  return { hidden, toggle };
}
