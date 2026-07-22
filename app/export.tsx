import { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { Picker } from '@react-native-picker/picker';
import { useRouter } from 'expo-router';
import { shareReceiptsCsv } from '../lib/export';
import type { Status } from '../lib/types';
import { colors } from '../lib/theme';
import { alert } from '../lib/dialog';

type StatusFilter = Status | '';

export default function ExportScreen() {
  const router = useRouter();

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [loading, setLoading] = useState(false);

  async function handleExport() {
    setLoading(true);
    try {
      await shareReceiptsCsv({
        from: from || undefined,
        to: to || undefined,
        status: status ? (status as Status) : undefined,
      });
    } catch (err) {
      alert('Error al exportar', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.kavWrapper}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <Text style={styles.title}>Exportar a CSV (Excel)</Text>
        <Text style={styles.subtitle}>
          Generá una planilla con tus comprobantes para abrir en Excel o Sheets.
          Es una vista parcial: para respaldar o restaurar tus datos usá
          «Exportar base de datos» en Ajustes.
        </Text>
      </View>

      <Text style={styles.label}>Desde (YYYY-MM-DD)</Text>
      <TextInput
        style={styles.input}
        value={from}
        onChangeText={setFrom}
        placeholder="Ej: 2025-01-01"
        placeholderTextColor={colors.textMuted}
      />

      <Text style={styles.label}>Hasta (YYYY-MM-DD)</Text>
      <TextInput
        style={styles.input}
        value={to}
        onChangeText={setTo}
        placeholder="Ej: 2025-12-31"
        placeholderTextColor={colors.textMuted}
      />

      <Text style={styles.label}>Estado</Text>
      <View style={styles.pickerWrapper}>
        <Picker
          selectedValue={status}
          onValueChange={(v) => setStatus(v as StatusFilter)}
          style={styles.picker}
          mode="dropdown"
          dropdownIconColor={colors.text}
        >
          <Picker.Item label="Todos" value="" />
          <Picker.Item label="Confirmados" value="confirmed" />
          <Picker.Item label="Pendientes" value="pending" />
          <Picker.Item label="Ignorados" value="ignored" />
        </Picker>
      </View>

      <View style={styles.hint}>
        <Text style={styles.hintText}>
          Si no especificás fechas, se exportan todos los comprobantes del filtro de estado
          seleccionado.
        </Text>
      </View>

      <View style={styles.actions}>
        <TouchableOpacity
          style={[styles.btn, styles.btnPrimary, loading && styles.btnDisabled]}
          onPress={handleExport}
          disabled={loading}
          activeOpacity={0.75}
        >
          {loading ? (
            <ActivityIndicator size="small" color={colors.accentText} />
          ) : (
            <Text style={styles.btnPrimaryText}>Generar y compartir CSV</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.btn, styles.btnBack]}
          onPress={() => router.back()}
          activeOpacity={0.75}
          disabled={loading}
        >
          <Text style={styles.btnBackText}>Volver</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  kavWrapper: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: 20,
    paddingTop: 20,
    paddingBottom: 48,
  },
  header: {
    marginBottom: 20,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.text,
  },
  subtitle: {
    fontSize: 13,
    color: colors.textMuted,
    marginTop: 4,
    lineHeight: 18,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
    marginBottom: 4,
    marginTop: 12,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.bgInput,
  },
  pickerWrapper: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: colors.bgInput,
    overflow: 'hidden',
    width: '100%',
  },
  picker: {
    width: '100%',
    height: Platform.OS === 'android' ? 52 : undefined,
    color: colors.text,
  },
  hint: {
    marginTop: 16,
    backgroundColor: colors.bgElevated,
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  hintText: {
    fontSize: 13,
    color: colors.textMuted,
    lineHeight: 18,
  },
  actions: {
    gap: 12,
    marginTop: 28,
  },
  btn: {
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  btnPrimary: {
    backgroundColor: colors.accent,
  },
  btnPrimaryText: {
    color: colors.accentText,
    fontWeight: '600',
    fontSize: 16,
  },
  btnBack: {
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  btnBackText: {
    color: colors.text,
    fontWeight: '600',
    fontSize: 16,
  },
  btnDisabled: {
    opacity: 0.5,
  },
});
