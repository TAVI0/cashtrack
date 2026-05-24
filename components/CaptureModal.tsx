import { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Alert,
  StyleSheet,
  Platform,
} from 'react-native';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system/legacy';
import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import { colors } from '../lib/theme';
import { extractReceipt } from '../lib/extractReceipt';
import { insertReceipt, findRecentDuplicate } from '../lib/receipts';
import { schedulePendingReminderIfNeeded } from '../lib/notifications';

interface Props {
  visible: boolean;
  pickedUri: string | null;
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

export default function CaptureModal({ visible, pickedUri, onClose, onSuccess }: Props) {
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleProcess() {
    if (!pickedUri) return;

    const manipulated = await ImageManipulator.manipulateAsync(
      pickedUri,
      [{ resize: { width: 1024 } }],
      {
        compress: 0.7,
        format: ImageManipulator.SaveFormat.JPEG,
        base64: true,
      },
    );

    const imageBase64 = manipulated.base64!;

    setLoading(true);
    try {
      const extracted = await extractReceipt({ imageBase64, mediaType: 'image/jpeg' });

      const duplicate = await findRecentDuplicate({
        amount: extracted.amount,
        receipt_date: extracted.receipt_date,
        recipient_name: extracted.recipient_name,
        issuer_name: extracted.issuer_name,
      });

      if (duplicate) {
        const dupDate = duplicate.created_at.slice(0, 10).split('-').reverse().join('/');
        await new Promise<void>((resolve, reject) => {
          Alert.alert(
            'Posible duplicado',
            `Este comprobante parece igual a uno cargado el ${dupDate}. ¿Cargar igual?`,
            [
              { text: 'Cancelar', style: 'cancel', onPress: () => reject(new Error('cancelled')) },
              { text: 'Cargar igual', onPress: () => resolve() },
            ],
          );
        });
      }

      const fileId = uuidv4();
      const persistedUri = await persistImage(pickedUri, fileId);

      const { status } = await insertReceipt(extracted, {
        imageUri: persistedUri,
        description: note.trim() || undefined,
      });
      schedulePendingReminderIfNeeded().catch(() => null);

      const mensaje =
        status === 'confirmed'
          ? 'Comprobante guardado y confirmado automáticamente.'
          : 'Comprobante guardado. Necesita revisión manual.';

      Alert.alert('Listo', mensaje);
      setNote('');
      onSuccess();
    } catch (err) {
      if ((err as Error).message !== 'cancelled') {
        Alert.alert('Error', (err as Error).message);
      }
    } finally {
      setLoading(false);
    }
  }

  function handleDiscard() {
    setNote('');
    onClose();
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleDiscard}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>Vista previa</Text>

          {pickedUri && (
            <Image
              source={{ uri: pickedUri }}
              style={styles.preview}
              resizeMode="contain"
            />
          )}

          <Text style={styles.noteLabel}>Nota</Text>
          <TextInput
            style={styles.noteInput}
            value={note}
            onChangeText={setNote}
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
              <Text style={styles.loadingText}>Analizando comprobante…</Text>
            </View>
          ) : null}

          <TouchableOpacity
            style={[styles.btnProcess, loading && styles.btnDisabled]}
            onPress={handleProcess}
            disabled={loading}
            activeOpacity={0.75}
          >
            <Text style={styles.btnProcessText}>Procesar comprobante</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.btnDiscard, loading && styles.btnDisabled]}
            onPress={handleDiscard}
            disabled={loading}
            activeOpacity={0.75}
          >
            <Text style={styles.btnDiscardText}>Descartar</Text>
          </TouchableOpacity>
        </View>
      </View>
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
    gap: 12,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.border,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
    marginBottom: 4,
  },
  preview: {
    width: '100%',
    height: 200,
    borderRadius: 8,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  noteLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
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
