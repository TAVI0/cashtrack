import { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  StyleSheet,
  Platform,
  KeyboardAvoidingView,
  ScrollView,
} from 'react-native';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system/legacy';
import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../lib/theme';
import { alert } from '../lib/dialog';
import { extractReceipt } from '../lib/extractReceipt';
import { insertReceipt, findRecentDuplicate, findReceiptByImageHash } from '../lib/receipts';
import { hashImageBase64 } from '../lib/imageHash';
import { formatMoney } from '../lib/format';
import { getActiveEvent, type Event } from '../lib/eventsRepo';
import { getSendWidth, DEFAULT_SEND_WIDTH, type SendWidth } from '../lib/captureSettings';
import { computeAiCostUsd } from '../lib/aiCost';
import { Ionicons } from '@expo/vector-icons';
import { schedulePendingReminderIfNeeded } from '../lib/notifications';
import TagPicker from './TagPicker';

interface Props {
  visible: boolean;
  pickedUris: string[] | null;
  onClose: () => void;
  onSuccess: () => void;
}

async function persistImage(pickerUri: string, id: string): Promise<string> {
  const dir = `${FileSystem.documentDirectory}receipts/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  const dest = `${dir}${id}.jpg`;
  await FileSystem.copyAsync({ from: pickerUri, to: dest });
  return dest;
}

interface ProcessOutcome {
  uri: string;
  ok: boolean;
  id?: string;
  status?: 'pending' | 'confirmed' | 'ignored';
  error?: string;
}

export default function CaptureModal({ visible, pickedUris, onClose, onSuccess }: Props) {
  const router = useRouter();
  const uris = pickedUris ?? [];
  const total = uris.length;

  const [notes, setNotes] = useState<string[]>([]);
  const [tagsByImage, setTagsByImage] = useState<string[][]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const insets = useSafeAreaInsets();

  // Evento activo ("el de hoy"): pre-marca el checkbox de cada imagen,
  // pero cada una se puede destildar individualmente (no es un toggle grupal).
  const [activeEvent, setActiveEvent] = useState<Event | null>(null);
  const [includeInEventByImage, setIncludeInEventByImage] = useState<boolean[]>([]);

  // Ancho de envío configurado en Ajustes → Captura (se persiste por
  // comprobante en ai_image_width para saber cómo viajó cada imagen).
  const [sendWidth, setSendWidth] = useState<SendWidth>(DEFAULT_SEND_WIDTH);

  // Cuando cambian las URIs (modal recién abierto), reseteamos estado.
  useEffect(() => {
    if (uris.length > 0) {
      setNotes(new Array(uris.length).fill(''));
      setTagsByImage(uris.map(() => []));
      setCurrentIndex(0);
      setProgress(null);
      setIncludeInEventByImage(uris.map(() => true));
      getActiveEvent()
        .then(setActiveEvent)
        .catch(() => setActiveEvent(null));
      getSendWidth()
        .then(setSendWidth)
        .catch(() => setSendWidth(DEFAULT_SEND_WIDTH));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedUris]);

  function updateNoteAt(idx: number, value: string) {
    setNotes((prev) => {
      const next = [...prev];
      next[idx] = value;
      return next;
    });
  }

  function updateTagsAt(idx: number, value: string[]) {
    setTagsByImage((prev) => {
      const next = [...prev];
      next[idx] = value;
      return next;
    });
  }

  function toggleIncludeInEventAt(idx: number) {
    setIncludeInEventByImage((prev) => {
      const next = [...prev];
      next[idx] = !next[idx];
      return next;
    });
  }

  function goPrev() {
    if (currentIndex > 0) setCurrentIndex(currentIndex - 1);
  }
  function goNext() {
    if (currentIndex < total - 1) setCurrentIndex(currentIndex + 1);
  }

  async function processOne(
    uri: string,
    note: string,
    tags: string[],
    includeInEvent: boolean,
  ): Promise<ProcessOutcome> {
    try {
      const manipulated = await ImageManipulator.manipulateAsync(
        uri,
        [{ resize: { width: sendWidth } }],
        { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true },
      );
      const imageBase64 = manipulated.base64!;

      // Dedup EXACTO por hash, ANTES de llamar a la IA: la misma imagen
      // subida dos veces se detecta sin gastar tokens. El chequeo difuso
      // (monto/fecha/contraparte) de más abajo queda como red para capturas
      // distintas del mismo pago.
      const imageHash = hashImageBase64(imageBase64);
      const exactDup = await findReceiptByImageHash(imageHash);
      if (exactDup) {
        const dupDate = exactDup.created_at.slice(0, 10).split('-').reverse().join('/');
        const dupAmount =
          exactDup.amount !== null ? formatMoney(exactDup.amount, { currency: exactDup.currency }) : 'sin monto';
        const shouldContinue = await new Promise<boolean>((resolve) => {
          alert(
            'Comprobante repetido',
            `Esta imagen exacta ya fue cargada el ${dupDate} (${dupAmount}). ¿Procesar igual?`,
            [
              { text: 'Saltar', style: 'cancel', onPress: () => resolve(false) },
              { text: 'Procesar igual', onPress: () => resolve(true) },
            ],
          );
        });
        if (!shouldContinue) return { uri, ok: false, error: 'duplicado_exacto_saltado' };
      }

      const { receipt: extracted, ai } = await extractReceipt({ imageBase64, mediaType: 'image/jpeg' });

      const duplicate = await findRecentDuplicate({
        amount: extracted.amount,
        receipt_date: extracted.receipt_date,
        counterparty_name: extracted.counterparty_name,
      });

      if (duplicate) {
        const dupDate = duplicate.created_at.slice(0, 10).split('-').reverse().join('/');
        const shouldContinue = await new Promise<boolean>((resolve) => {
          alert(
            'Posible duplicado',
            `Este comprobante parece igual a uno cargado el ${dupDate}. ¿Cargar igual?`,
            [
              { text: 'Saltar', style: 'cancel', onPress: () => resolve(false) },
              { text: 'Cargar igual', onPress: () => resolve(true) },
            ],
          );
        });
        if (!shouldContinue) return { uri, ok: false, error: 'duplicado_saltado' };
      }

      const fileId = uuidv4();
      const persistedUri = await persistImage(uri, fileId);

      const { id, status } = await insertReceipt(extracted, {
        imageUri: persistedUri,
        imageHash,
        description: note.trim() || undefined,
        tags,
        eventId: includeInEvent && activeEvent ? activeEvent.id : undefined,
        aiModel: ai.model,
        aiInputTokens: ai.inputTokens,
        aiOutputTokens: ai.outputTokens,
        aiCostUsd: computeAiCostUsd(ai.model, ai.inputTokens, ai.outputTokens),
        aiImageWidth: sendWidth,
      });
      return { uri, ok: true, id, status };
    } catch (err) {
      return { uri, ok: false, error: (err as Error).message };
    }
  }

  async function handleProcessAll() {
    if (uris.length === 0) return;
    setLoading(true);
    setProgress({ done: 0, total: uris.length });
    const outcomes: ProcessOutcome[] = [];

    for (let i = 0; i < uris.length; i++) {
      const outcome = await processOne(
        uris[i],
        notes[i] ?? '',
        tagsByImage[i] ?? [],
        includeInEventByImage[i] ?? true,
      );
      outcomes.push(outcome);
      setProgress({ done: i + 1, total: uris.length });
    }

    schedulePendingReminderIfNeeded().catch(() => null);

    const okCount = outcomes.filter((o) => o.ok).length;
    const failCount = outcomes.length - okCount;
    const confirmedCount = outcomes.filter((o) => o.status === 'confirmed').length;
    const pendingCount = outcomes.filter((o) => o.status === 'pending').length;

    setLoading(false);
    setProgress(null);
    setNotes([]);
    setTagsByImage([]);
    setIncludeInEventByImage([]);
    setCurrentIndex(0);

    // Single-image: navegar al detalle para que el usuario revise/corrija antes de dar por listo.
    if (uris.length === 1) {
      const o = outcomes[0];
      if (o.ok && o.id) {
        onSuccess();
        router.push({ pathname: '/receipt/[id]', params: { id: o.id, fromCapture: '1' } });
        return;
      } else {
        alert('Error al procesar', o.error ?? 'No se pudo procesar el comprobante.');
        onSuccess();
        return;
      }
    }

    // Multi-imagen: resumen y volver al listado.
    const lines = [
      `Procesados ${okCount} de ${uris.length}.`,
      `${confirmedCount} confirmados, ${pendingCount} pendientes.`,
    ];
    if (failCount > 0) lines.push(`${failCount} con error.`);
    alert('Procesamiento finalizado', lines.join('\n'));
    onSuccess();
  }

  function handleDiscard() {
    setNotes([]);
    setTagsByImage([]);
    setIncludeInEventByImage([]);
    setCurrentIndex(0);
    setProgress(null);
    onClose();
  }

  const currentUri = uris[currentIndex] ?? null;
  const showNav = total > 1;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={loading ? () => null : handleDiscard}
    >
      {/* El KAV sube el sheet sobre el teclado (descripción visible). Usamos
          "padding" en ambas plataformas: en Android, "height" redimensiona el
          alto y oscila al cerrar el teclado. Se DESACTIVA mientras el TagPicker
          está abierto (ese modal tiene su propio KAV). */}
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior="padding"
        enabled={!tagPickerOpen}
      >
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]}>
          <Text style={styles.title}>
            {showNav ? `Comprobante ${currentIndex + 1} de ${total}` : 'Vista previa'}
          </Text>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.sheetScroll}
          >
            <View style={styles.previewRow}>
              {showNav && (
                <TouchableOpacity
                  style={[styles.navBtn, currentIndex === 0 && styles.navBtnDisabled]}
                  onPress={goPrev}
                  disabled={currentIndex === 0 || loading}
                  activeOpacity={0.7}
                >
                  <Text style={styles.navBtnText}>‹</Text>
                </TouchableOpacity>
              )}

              {currentUri && (
                <Image
                  source={{ uri: currentUri }}
                  style={styles.preview}
                  resizeMode="contain"
                />
              )}

              {showNav && (
                <TouchableOpacity
                  style={[styles.navBtn, currentIndex === total - 1 && styles.navBtnDisabled]}
                  onPress={goNext}
                  disabled={currentIndex === total - 1 || loading}
                  activeOpacity={0.7}
                >
                  <Text style={styles.navBtnText}>›</Text>
                </TouchableOpacity>
              )}
            </View>

            <Text style={styles.noteLabel}>Etiquetas</Text>
            <TagPicker
              selected={tagsByImage[currentIndex] ?? []}
              onChange={(t) => updateTagsAt(currentIndex, t)}
              onOpenChange={setTagPickerOpen}
            />

            {activeEvent && (
              <TouchableOpacity
                style={styles.eventRow}
                onPress={() => toggleIncludeInEventAt(currentIndex)}
                activeOpacity={0.7}
                disabled={loading}
              >
                <Ionicons
                  name={includeInEventByImage[currentIndex] ?? true ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={includeInEventByImage[currentIndex] ?? true ? colors.accent : colors.textMuted}
                />
                <Text style={styles.eventRowText} numberOfLines={1}>
                  Parte de «{activeEvent.name}»
                </Text>
              </TouchableOpacity>
            )}

            <Text style={styles.noteLabel}>Nota</Text>
            <TextInput
              style={styles.noteInput}
              value={notes[currentIndex] ?? ''}
              onChangeText={(v) => updateNoteAt(currentIndex, v)}
              placeholder="Notas opcionales…"
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={Platform.OS === 'ios' ? undefined : 3}
              textAlignVertical="top"
              editable={!loading}
            />

            {loading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="large" color={colors.accent} />
                <Text style={styles.loadingText}>
                  {progress
                    ? `Procesando ${progress.done + 1} de ${progress.total}…`
                    : 'Analizando comprobante…'}
                </Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={[styles.btnProcess, loading && styles.btnDisabled]}
              onPress={handleProcessAll}
              disabled={loading}
              activeOpacity={0.75}
            >
              <Text style={styles.btnProcessText}>
                {total > 1 ? `Procesar ${total} comprobantes` : 'Procesar comprobante'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.btnDiscard, loading && styles.btnDisabled]}
              onPress={handleDiscard}
              disabled={loading}
              activeOpacity={0.75}
            >
              <Text style={styles.btnDiscardText}>Descartar</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.bgElevated,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 20,
    paddingBottom: 36,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.border,
    maxHeight: '90%',
  },
  sheetScroll: {
    gap: 12,
    paddingBottom: 4,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
    marginBottom: 4,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  preview: {
    flex: 1,
    height: 200,
    borderRadius: 8,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  navBtn: {
    width: 40,
    height: 64,
    borderRadius: 8,
    backgroundColor: colors.bgInput,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navBtnDisabled: {
    opacity: 0.3,
  },
  navBtnText: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '700',
    lineHeight: 28,
  },
  noteLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
  eventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
  },
  eventRowText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  noteInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.bgInput,
    minHeight: 72,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    justifyContent: 'center',
    paddingVertical: 4,
  },
  loadingText: {
    fontSize: 14,
    color: colors.textMuted,
  },
  btnProcess: {
    backgroundColor: colors.success,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  btnProcessText: {
    color: colors.accentText,
    fontSize: 16,
    fontWeight: '700',
  },
  btnDiscard: {
    backgroundColor: 'transparent',
    borderWidth: 2,
    borderColor: colors.border,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  btnDiscardText: {
    color: colors.textMuted,
    fontSize: 15,
    fontWeight: '600',
  },
  btnDisabled: {
    opacity: 0.5,
  },
});
