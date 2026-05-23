import { useState } from 'react';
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
import { extractReceipt } from '../../lib/extractReceipt';
import { insertReceipt } from '../../lib/receipts';
import { schedulePendingReminderIfNeeded } from '../../lib/notifications';

type LastResult = { status: string; needsReview: 0 | 1 } | null;

export default function CaptureScreen() {
  const [loading, setLoading] = useState(false);
  const [lastResult, setLastResult] = useState<LastResult>(null);
  const [pickedUri, setPickedUri] = useState<string | null>(null);
  const [note, setNote] = useState('');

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
      [{ resize: { width: 1568 } }],
      {
        compress: 0.85,
        format: ImageManipulator.SaveFormat.JPEG,
        base64: true,
      },
    );

    const imageBase64 = manipulated.base64!;

    setLoading(true);
    try {
      const extracted = await extractReceipt({ imageBase64, mediaType: 'image/jpeg' });
      const { status, needsReview } = await insertReceipt(extracted, {
        imageUri: pickedUri,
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
      Alert.alert('Error', (err as Error).message);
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
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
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
          <ActivityIndicator size="large" color="#2563eb" />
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
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    paddingTop: Platform.OS === 'ios' ? 60 : 40,
    paddingBottom: 40,
    gap: 16,
  },
  title: {
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 4,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 15,
    color: '#555',
    textAlign: 'center',
    marginBottom: 12,
  },
  button: {
    width: '100%',
    paddingVertical: 18,
    borderRadius: 12,
    backgroundColor: '#2563eb',
    alignItems: 'center',
  },
  buttonSecondary: {
    backgroundColor: '#fff',
    borderWidth: 2,
    borderColor: '#2563eb',
  },
  buttonProcess: {
    backgroundColor: '#16a34a',
  },
  buttonDiscard: {
    backgroundColor: '#fff',
    borderWidth: 2,
    borderColor: '#d1d5db',
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonText: {
    fontSize: 17,
    fontWeight: '600',
    color: '#fff',
  },
  buttonTextSecondary: {
    color: '#2563eb',
  },
  buttonTextDiscard: {
    color: '#6b7280',
  },
  preview: {
    width: 200,
    height: 200,
    borderRadius: 8,
    backgroundColor: '#f3f4f6',
  },
  noteLabel: {
    alignSelf: 'flex-start',
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 4,
  },
  noteInput: {
    width: '100%',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#111',
    backgroundColor: '#f9fafb',
    minHeight: 80,
  },
  loadingRow: {
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  loadingText: {
    fontSize: 14,
    color: '#555',
  },
  resultBadge: {
    marginTop: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  resultText: {
    fontSize: 15,
    color: '#166534',
  },
});
