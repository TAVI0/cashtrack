/**
 * lib/claude.ts
 * Cliente de extracción con visión — SIEMPRE vía la Edge Function `extract`
 * (la key de Anthropic vive en los secrets del servidor; deuda #2 cerrada).
 * El camino legacy con EXPO_PUBLIC_ANTHROPIC_API_KEY fue eliminado el
 * 10/7/2026 tras verificar el proxy en producción.
 *
 * Devuelve además el `usage` (tokens) y el modelo que reporta el servidor,
 * para el tracking de costos por comprobante.
 */

import { isSupabaseConfigured, getAccessToken, extractFunctionUrl } from './supabase';

export interface ClaudeUsage {
  input_tokens: number;
  output_tokens: number;
}

export interface ClaudeVisionResult {
  text: string;
  usage: ClaudeUsage | null;
  model: string | null;
}

export interface ClaudeVisionArgs {
  imageBase64: string;
  mediaType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
  prompt: string;
}

export async function callClaudeVision(args: ClaudeVisionArgs): Promise<ClaudeVisionResult> {
  if (!isSupabaseConfigured) {
    throw new Error(
      'Backend no configurado (EXPO_PUBLIC_SUPABASE_URL/ANON_KEY). La extracción requiere el proxy.',
    );
  }

  const token = await getAccessToken();
  if (!token) {
    throw new Error('Sin sesión activa. Cerrá y volvé a abrir la app para iniciar sesión.');
  }

  const t0 = Date.now();
  console.log(
    '[claude] → proxy',
    JSON.stringify({
      mediaType: args.mediaType,
      imageBase64Bytes: args.imageBase64.length,
      promptChars: args.prompt.length,
    }),
  );

  const res = await fetch(extractFunctionUrl(), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      imageBase64: args.imageBase64,
      mediaType: args.mediaType,
      prompt: args.prompt,
    }),
  });

  const elapsedMs = Date.now() - t0;

  if (!res.ok) {
    const errText = (await res.text()).slice(0, 400);
    console.warn(`[claude] ← proxy ERROR ${res.status} (${elapsedMs}ms):`, errText);
    if (res.status === 429) {
      throw new Error('Límite de extracciones alcanzado. Probá de nuevo en un rato.');
    }
    throw new Error(`Extract proxy error ${res.status}: ${errText}`);
  }

  const data = (await res.json()) as {
    text: string;
    usage?: ClaudeUsage | null;
    model?: string | null;
  };
  if (typeof data?.text !== 'string') {
    throw new Error('Extract proxy response is missing text');
  }

  console.log(
    `[claude] ← proxy ${elapsedMs}ms`,
    JSON.stringify({ model: data.model ?? null, usage: data.usage ?? null }),
  );

  return {
    text: data.text,
    usage: data.usage ?? null,
    model: data.model ?? null,
  };
}
