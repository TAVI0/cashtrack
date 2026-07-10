/**
 * lib/imageHash.ts
 * Huella digital de la imagen del comprobante para deduplicación exacta.
 *
 * Se hashea el base64 de la imagen YA manipulada (resize 1024 + compress 0.7),
 * que de todas formas se genera para mandar a Claude. Mismo archivo de origen
 * en el mismo dispositivo → misma salida del manipulador → mismo hash. El
 * chequeo corre ANTES de llamar a la IA: un duplicado exacto no gasta tokens.
 *
 * js-sha256 es JS puro (sin módulo nativo) — compatible con updates OTA.
 */

import { sha256 } from 'js-sha256';

/** SHA-256 (hex) del contenido base64 de una imagen. */
export function hashImageBase64(base64: string): string {
  return sha256(base64);
}
