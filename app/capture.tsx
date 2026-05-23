import { useState, useEffect, useRef } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { colors } from '../lib/theme';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Image,
  StyleSheet,
  ScrollView,
  Platform,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system/legacy';
import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import { extractReceipt } from '../lib/extractReceipt';
import { insertReceipt, findRecentDuplicate } from '../lib/receipts';
import { schedulePendingReminderIfNeeded } from '../lib/notifications';

type LastResult = { status: string; needsReview: 0 | 1 } | null;

async function persistImage(pickerUri: string, id: string): Promise<string> {
  const dir = `${FileSystem.documentDirectory}receipts/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  const dest = `${dir}${id}.jpg`;
  await FileSystem.copyAsync({ from: pickerUri, to: dest });
  return dest;
}

export default function CaptureScreen() {
  const { source } = useLocalSearchParams<{ source?: 'camera' | 'library' }>();
  const [loading, setLoading] = useState(false);
  const [lastResult, setLastResult] = useState<LastResult>(null);
  const [pickedUri, setPickedUri] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const autoPicked = useRef(false);

  // Si llegamos con ?source=camera o ?source=library, disparamos el picker
  // automáticamente al entrar — el usuario ya eligió en el home.
  useEffect(() => {
    if (autoPicked.current) return;
    if (source === 'camera' || source === 'library') {
      autoPicked.current = true;
      handlePick(source);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  async function handlePick(source: 'camera' | 'library') {
    if (source === 'camera') {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Permiso denegado',
          'Para tomar fotos necesitás autorizar el acceso a la cámara en la configuración de tu dispositivo.',
        );
        return;
      }
    } else {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Permiso denegado',
          'Para elegir imágenes necesitás autorizar el acceso a la galería en la configuración de tu dispositivo.',
        );
        return;
      }
    }

    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });

    if (result.canceled) return;
    setPickedUri(result.assets[0].uri);
    setLastResult(null);
  }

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

      // --- Feature 4: duplicate detection ---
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

      // --- Feature 1: persist image before inserting ---
      const fileId = uuidv4();
      const persistedUri = await persistImage(pickedUri, fileId);

      const { status, needsReview } = await insertReceipt(extracted, {
        imageUri: persistedUri,
        description: note.trim() || undefined,
      });
      schedulePendingReminderIfNeeded().catch(() => null);

      const mensaje =
        status === 'confirmed'
          ? 'Comprobante guardado y confirmado automáticamente.'
          : 'Comprobante guardado. Necesita revisión manual.';

      Alert.alert('Listo', mensaje);
      setLastResult({ status, needsReview });
      setPickedUri(null);
      setNote('');
    } catch (err) {
      if ((err as Error).message !== 'cancelled') {
        Alert.alert('Error', (err as Error).message);
      }
    } finally {
      setLoading(false);
    }
  }

  function handleDiscard() {
    setPickedUri(null);
    setNote('');
    setLastResult(null);
  }

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.title}>Capturar comprobante</Text>
      <Text style={styles.subtitle}>Tomá una foto o elegí una imagen de tu galería.</Text>

      <TouchableOpacity
        style={[styles.button, loading && styles.buttonDisabled]}
        onPress={() => handlePick('camera')}
        disabled={loading}
        activeOpacity={0.75}
      >
        <Text style={styles.buttonText}>📷  Tomar foto</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.button, styles.buttonSecondary, loading && styles.buttonDisabled]}
        onPress={() => handlePick('library')}
        disabled={loading}
        activeOpacity={0.75}
      >
        <Text style={[styles.buttonText, styles.buttonTextSecondary]}>🖼  Elegir de galería</Text>
      </TouchableOpacity>

      {pickedUri && (
        <>
          <Image source={{ uri: pickedUri }} style={styles.preview} resizeMode="contain" />

          <Text style={styles.noteLabel}>Nota</Text>
          <TextInput
            style={styles.noteInput}
            value={note}
            onChangeText={setNote}
            placeholder="Notas opcionales para identificar este comprobante…"
            placeholderTextColor="#9ca3af"
            multiline
            numberOfLines={Platform.OS === 'ios' ? undefined : 3}
            textAlignVertical="top"
          />

          <TouchableOpacity
            style={[styles.button, styles.buttonProcess, (!pickedUri || loading) && styles.buttonDisabled]}
            onPress={handleProcess}
            disabled={!pickedUri || loading}
            activeOpacity={0.75}
          >
            <Text style={styles.buttonText}>Procesar comprobante</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.button, styles.buttonDiscard]}
            onPress={handleDiscard}
            disabled={loading}
            activeOpacity={0.75}
          >
            <Text style={[styles.buttonText, styles.buttonTextDiscard]}>Descartar</Text>
          </TouchableOpacity>
        </>
      )}

      {loading && (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={styles.loadingText}>Analizando comprobante…</Text>
        </View>
      )}

      {!loading && lastResult && (
        <View style={styles.resultBadge}>
          <Text style={styles.resultText}>
            {lastResult.status === 'confirmed' ? '✅ Confirmado' : '⏳ Pendiente de revisión'}
          </Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  container: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
    padding: 24,
    paddingTop: Platform.OS === 'ios' ? 60 : 40,
    paddingBottom: 40,
    gap: 16,
    backgroundColor: colors.bg,
  },
  title: {
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 4,
    textAlign: 'center',
    color: colors.text,
  },
  subtitle: {
    fontSize: 15,
    color: colors.textMuted,
    textAlign: 'center',
    marginBottom: 12,
  },
  button: {
    width: '100%',
    paddingVertical: 18,
    borderRadius: 12,
    backgroundColor: colors.accent,
    alignItems: 'center',
  },
  buttonSecondary: {
    backgroundColor: 'transparent',
    borderWidth: 2,
    borderColor: colors.accent,
  },
  buttonProcess: {
    backgroundColor: colors.success,
  },
  buttonDiscard: {
    backgroundColor: 'transparent',
    borderWidth: 2,
    borderColor: colors.border,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonText: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.accentText,
  },
  buttonTextSecondary: {
    color: colors.accent,
  },
  buttonTextDiscard: {
    color: colors.textMuted,
  },
  preview: {
    width: 200,
    height: 200,
    borderRadius: 8,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  noteLabel: {
    alignSelf: 'flex-start',
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
    marginBottom: 4,
  },
  noteInput: {
    width: '100%',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.bgInput,
    minHeight: 80,
  },
  loadingRow: {
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  loadingText: {
    fontSize: 14,
    color: colors.textMuted,
  },
  resultBadge: {
    marginTop: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: colors.statusConfirmedBg,
    borderWidth: 1,
    borderColor: colors.statusConfirmedText,
  },
  resultText: {
    fontSize: 15,
    color: colors.statusConfirmedText,
  },
});
