/**
 * supabase/functions/extract/index.ts  (Deno — Supabase Edge Function)
 *
 * Proxy de extracción: la app manda { imageBase64, mediaType, prompt } con el
 * JWT del usuario; esta función valida la sesión, llama a la API de Anthropic
 * con la key del SERVIDOR (secret ANTHROPIC_API_KEY) y devuelve
 * { text, usage, model }.
 *
 * Resuelve la deuda técnica #2 del doc de diseño: la key de Anthropic ya no
 * viaja en el cliente. El modelo y max_tokens se pinean ACÁ — el cliente no
 * puede elegirlos. El prompt viene del cliente en fase 1 (única fuente de
 * verdad en lib/extractReceipt.ts §6); se endurece server-side en la fase de
 * créditos. Mientras tanto el registro de usuarios en Supabase Auth debe estar
 * DESHABILITADO: sólo las cuentas creadas a mano pueden usar este endpoint.
 *
 * Deploy: ver supabase/README.md
 */

import { createClient } from "npm:@supabase/supabase-js@2";

// Pineado server-side: el cliente no decide modelo ni presupuesto de salida.
const CLAUDE_MODEL = "claude-haiku-4-5";
const MAX_TOKENS = 1200;
const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

const ALLOWED_MEDIA = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

// Límites defensivos de payload.
const MAX_IMAGE_B64_CHARS = 8_000_000; // ~6MB de imagen
const MAX_PROMPT_CHARS = 20_000;

// Rate limit best-effort POR INSTANCIA (los isolates no comparten memoria).
// Suficiente contra loops accidentales; el límite real llega con créditos.
const RATE_LIMIT_PER_HOUR = 40;
const hits = new Map<string, number[]>();

function rateLimited(userId: string): boolean {
  const now = Date.now();
  const windowStart = now - 60 * 60 * 1000;
  const prev = (hits.get(userId) ?? []).filter((t) => t > windowStart);
  if (prev.length >= RATE_LIMIT_PER_HOUR) return true;
  prev.push(now);
  hits.set(userId, prev);
  return false;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return json(405, { error: "method_not_allowed" });
  }

  // --- Auth: exigir un usuario real (el anon key solo NO alcanza) ---
  const authHeader = req.headers.get("Authorization") ?? "";
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData?.user) {
    return json(401, { error: "unauthorized" });
  }
  const userId = userData.user.id;

  if (rateLimited(userId)) {
    return json(429, { error: "rate_limited" });
  }

  // --- Payload ---
  let body: { imageBase64?: string; mediaType?: string; prompt?: string };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "invalid_json" });
  }

  const { imageBase64, mediaType, prompt } = body;
  if (
    typeof imageBase64 !== "string" || imageBase64.length === 0 ||
    imageBase64.length > MAX_IMAGE_B64_CHARS ||
    typeof prompt !== "string" || prompt.length === 0 ||
    prompt.length > MAX_PROMPT_CHARS ||
    typeof mediaType !== "string" || !ALLOWED_MEDIA.has(mediaType)
  ) {
    return json(400, { error: "invalid_payload" });
  }

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    return json(500, { error: "server_misconfigured" });
  }

  // --- Llamada a Anthropic (misma forma que el cliente legacy) ---
  const res = await fetch(ANTHROPIC_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: MAX_TOKENS,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: {
                type: "base64",
                media_type: mediaType,
                data: imageBase64,
              },
            },
            { type: "text", text: prompt },
          ],
        },
      ],
    }),
  });

  if (!res.ok) {
    const errText = (await res.text()).slice(0, 400);
    console.error(`[extract] anthropic ${res.status} user=${userId}: ${errText}`);
    // No filtrar detalles del proveedor al cliente.
    return json(502, { error: "upstream_error", status: res.status });
  }

  const data = await res.json();
  const text = data?.content?.[0]?.text;
  if (typeof text !== "string") {
    console.error(`[extract] respuesta sin content[0].text user=${userId}`);
    return json(502, { error: "upstream_bad_response" });
  }

  // usage queda logueado server-side: es la base del metering de créditos.
  console.log(
    `[extract] ok user=${userId} model=${CLAUDE_MODEL}`,
    JSON.stringify(data.usage ?? null),
  );

  return json(200, {
    text,
    usage: data.usage ?? null,
    model: CLAUDE_MODEL,
  });
});
