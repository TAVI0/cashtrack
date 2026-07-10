/**
 * lib/supabase.ts
 * Cliente de Supabase (auth + Edge Functions). Fase 1 del plan multiusuario.
 *
 * Configuración por env: EXPO_PUBLIC_SUPABASE_URL + EXPO_PUBLIC_SUPABASE_ANON_KEY
 * (el anon key es público por diseño — la key sensible, la de Anthropic, vive
 * SOLO en los secrets del servidor).
 *
 * Si las env no están, `supabase` es null y la app corre en modo legacy
 * (login deshabilitado, extracción directa con la key del cliente). Eso
 * permite publicar este código por OTA ANTES de tener el backend arriba.
 */

import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = !!url && !!anonKey;

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url!, anonKey!, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null;

/** URL de la Edge Function de extracción (proxy con la key server-side). */
export function extractFunctionUrl(): string {
  return `${url}/functions/v1/extract`;
}

/** Access token de la sesión actual, o null si no hay sesión. */
export async function getAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}
