/**
 * lib/claude.ts
 * Cliente de extracción con visión. Dos caminos:
 *
 * 1. PROXY (fase 1, preferido): si Supabase está configurado y hay sesión,
 *    la imagen va a la Edge Function `extract`, que guarda la key de
 *    Anthropic en el servidor (deuda #2 resuelta) y pinea modelo/max_tokens.
 * 2. LEGACY (transición): sin Supabase configurado, llamada directa a la API
 *    con EXPO_PUBLIC_ANTHROPIC_API_KEY — se elimina cuando el backend quede
 *    desplegado y la key del cliente esté rotada.
 */

import { isSupabaseConfigured, getAccessToken, extractFunctionUrl } from './supabase';

/**
 * Target model alias. Haiku 4.5 cuesta ~1/3 de Sonnet y rinde muy bien
 * para extracción estructurada de comprobantes con texto claro.
 * Si necesitás más precisión en facturas complejas, cambiá a
 * 'claude-sonnet-4-5'.
 */
export const CLAUDE_MODEL = 'claude-haiku-4-5';

export const CLAUDE_API_URL = 'https://api.anthropic.com/v1/messages';

export interface ClaudeVisionArgs {
  imageBase64: string;
  mediaType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
  prompt: string;
}

/**
 * Sends a base64-encoded image + text prompt to Claude and returns the
 * raw text of `content[0].text` from the response.
 *
 * Throws before fetching if the API key env var is absent or empty.
 * Throws on non-200 responses, including a body excerpt for debugging.
 */
export async function callClaudeVision(args: ClaudeVisionArgs): Promise<string> {
  // Camino proxy: backend configurado → la key nunca sale del servidor.
  if (isSupabaseConfigured) {
    return callViaProxy(args);
  }

  const apiKey = process.env.EXPO_PUBLIC_ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error('Missing EXPO_PUBLIC_ANTHROPIC_API_KEY — set this environment variable before calling callClaudeVision.');
  }

  const body = {
    model: CLAUDE_MODEL,
    max_tokens: 1200,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: args.mediaType,
              data: args.imageBase64,
            },
          },
          {
            type: 'text',
            text: args.prompt,
          },
        ],
      },
    ],
  };

  const t0 = Date.now();
  console.log(
    '[claude] →',
    JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: body.max_tokens,
      mediaType: args.mediaType,
      imageBase64Bytes: args.imageBase64.length,
      promptChars: args.prompt.length,
    }),
  );

  const res = await fetch(CLAUDE_API_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(body),
  });

  const elapsedMs = Date.now() - t0;

  if (!res.ok) {
    const errText = await res.text();
    const excerpt = errText.slice(0, 400);
    console.warn(`[claude] ← ERROR ${res.status} (${elapsedMs}ms):`, excerpt);
    throw new Error(`Claude API error ${res.status}: ${excerpt}`);
  }

  const data = (await res.json()) as {
    content: Array<{ text: string }>;
    usage?: { input_tokens: number; output_tokens: number };
    stop_reason?: string;
  };
  const text = data?.content?.[0]?.text;
  if (typeof text !== 'string') {
    console.warn('[claude] ← respuesta sin content[0].text', data);
    throw new Error('Claude response is missing content[0].text');
  }

  console.log(
    `[claude] ← ${elapsedMs}ms`,
    JSON.stringify({
      stop_reason: data.stop_reason ?? null,
      usage: data.usage ?? null,
    }),
  );
  console.log('[claude] ← raw text:\n' + text);

  return text;
}

/**
 * Camino fase 1: manda la imagen a la Edge Function `extract` con el JWT de
 * la sesión. La función valida el usuario, llama a Anthropic con la key del
 * servidor y devuelve { text, usage, model }.
 */
async function callViaProxy(args: ClaudeVisionArgs): Promise<string> {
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
    usage?: { input_tokens: number; output_tokens: number } | null;
    model?: string;
  };
  if (typeof data?.text !== 'string') {
    throw new Error('Extract proxy response is missing text');
  }

  console.log(
    `[claude] ← proxy ${elapsedMs}ms`,
    JSON.stringify({ model: data.model ?? null, usage: data.usage ?? null }),
  );

  return data.text;
}
