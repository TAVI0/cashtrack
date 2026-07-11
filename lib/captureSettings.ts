/**
 * lib/captureSettings.ts
 * Preferencias de captura. Hoy: ancho al que se redimensiona la imagen antes
 * de mandarla a la IA. El costo de tokens de imagen depende de los PÍXELES
 * (~ancho×alto/750), no de la compresión: 768px ahorra ~45% de tokens vs
 * 1024px, con riesgo en dígitos chicos (CUIT/CBU) para fotos de baja calidad.
 * El ancho usado queda guardado por comprobante (receipts.ai_image_width).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'cashtrack.capture.send-width';

export const SEND_WIDTH_OPTIONS = [768, 1024] as const;
export type SendWidth = (typeof SEND_WIDTH_OPTIONS)[number];
export const DEFAULT_SEND_WIDTH: SendWidth = 1024;

export async function getSendWidth(): Promise<SendWidth> {
  try {
    const stored = await AsyncStorage.getItem(KEY);
    const parsed = stored ? parseInt(stored, 10) : NaN;
    return (SEND_WIDTH_OPTIONS as readonly number[]).includes(parsed)
      ? (parsed as SendWidth)
      : DEFAULT_SEND_WIDTH;
  } catch {
    return DEFAULT_SEND_WIDTH;
  }
}

export async function setSendWidth(width: SendWidth): Promise<void> {
  await AsyncStorage.setItem(KEY, String(width));
}
