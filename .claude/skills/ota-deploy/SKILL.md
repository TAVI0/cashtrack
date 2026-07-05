---
name: ota-deploy
description: "Trigger: OTA, eas update, mandar por ota, publicar update, deploy a expo. Publica un OTA con guardia obligatoria de migraciones destructivas de la DB."
license: Apache-2.0
metadata:
  author: gentleman-programming
  version: "1.0"
---

## Activation Contract

Aplicar SIEMPRE antes de correr `eas update` (cualquier variante: "manda por ota", "publicá", "deploy"). Los datos de la DB del usuario son valiosos y NO se regeneran: toda publicación pasa por la guardia de migraciones primero.

## Hard Rules

- NUNCA publicar sin revisar antes las migraciones nuevas en `lib/db.ts`.
- Si una migración pendiente de publicar contiene `DROP TABLE`, `DELETE FROM`, `ALTER TABLE ... DROP`, o reemplaza/renombra tablas con datos de usuario: **AVISAR EN MAYÚSCULAS** el riesgo concreto y ESPERAR confirmación explícita del usuario antes de publicar. Sugerir backup manual previo (Configuración → Datos → exportar).
- Migraciones sólo aditivas (`CREATE TABLE`, `ADD COLUMN`, seeds, índices): avisar normal, sin alarma.
- Cambios nativos (dependencia nueva con código nativo, config plugin, permisos) NO van por OTA: requieren `eas build` (APK nuevo). Verificar que el runtime version coincida.
- La app hace backup automático pre-migración (`backupBeforeMigrations` en `lib/db.ts`, retiene 5 en `SQLite/backups/`) — es red de seguridad, NO reemplaza la guardia.

## Execution Steps

1. `git log --oneline` + diff de `lib/db.ts` desde el último OTA publicado: identificar migraciones nuevas en el array `MIGRATIONS`.
2. Clasificar cada migración nueva: destructiva → frenar y avisar EN MAYÚSCULAS; aditiva → continuar.
3. Confirmar que no hay cambios nativos sin build (revisar package.json/app.json en el diff).
4. Publicar: `npx eas update --branch preview --environment preview --message "<mensaje>" --non-interactive`.
5. Reportar al usuario: canal, update group ID, y si hubo migraciones qué backup automático va a generarse al abrir la app.

## Output Contract

Antes de publicar: veredicto de la guardia (sin migraciones / aditivas / DESTRUCTIVAS + confirmación pedida). Después: canal, runtime version, update group ID.

## References

- `lib/db.ts` — array `MIGRATIONS` + `backupBeforeMigrations`.
- `comprobantes-app-base.md` §4 — schema y datos que hay que proteger.
