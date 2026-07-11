# Backend Supabase — Fase 1 (proxy de extracción + auth)

La Edge Function `extract` es el proxy que guarda la key de Anthropic en el
servidor (deuda técnica #2 del doc de diseño). La app le pega con el JWT del
usuario; sin sesión válida no hay extracción.

## Setup (una sola vez)

1. **Crear el proyecto** en https://supabase.com/dashboard (tier gratis).

2. **Deshabilitar el registro público** (crítico mientras el endpoint acepta
   prompt del cliente): Dashboard → Authentication → Sign In / Up →
   desactivar "Allow new users to sign up".

3. **Crear tu usuario a mano**: Dashboard → Authentication → Users →
   "Add user" → email + contraseña (marcar auto-confirm).

4. **Guardar la key de Anthropic como secret** (una key NUEVA — la que estuvo
   en el cliente se rota y se revoca en la consola de Anthropic):

   ```sh
   npx supabase login
   npx supabase link --project-ref <PROJECT_REF>
   npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
   ```

5. **Deployar la función**:

   ```sh
   npx supabase functions deploy extract
   ```

6. **Configurar la app** — agregar al `.env` (el anon key es público por
   diseño, puede viajar en el cliente):

   ```
   EXPO_PUBLIC_SUPABASE_URL=https://<PROJECT_REF>.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon key>
   ```

   Y borrar `EXPO_PUBLIC_ANTHROPIC_API_KEY`.

7. Reiniciar `npx expo start` para levantar los env nuevos. La app requiere
   estas variables: el camino legacy (key de Anthropic en el cliente) fue
   ELIMINADO el 10/7/2026 tras verificar el proxy en producción — sin backend
   configurado no hay extracción por IA (las cargas manuales siguen andando).

## Notas

- El modelo y `max_tokens` se pinean en la función; el cliente no los elige.
- La función loguea `usage` (tokens) por usuario — base del futuro metering
  de créditos (fase 3).
- Rate limit best-effort en memoria (40/h por usuario, por instancia). El
  límite real llega con el ledger de créditos.
