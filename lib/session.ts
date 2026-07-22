/**
 * lib/session.ts
 * Expone el user id de la sesión actual fuera de AuthGate, con el mismo
 * patrón de singleton módulo-level que lib/dialog.tsx (sin Context — no hace
 * falta más que esto para un solo consumidor real: lib/sync.ts).
 */

let currentUserId: string | null = null;
let listener: ((id: string | null) => void) | null = null;

export function setCurrentUserId(id: string | null): void {
  currentUserId = id;
  listener?.(id);
}

export function getCurrentUserId(): string | null {
  return currentUserId;
}

export function onUserIdChange(cb: (id: string | null) => void): void {
  listener = cb;
}
