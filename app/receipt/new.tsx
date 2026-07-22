import { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  KeyboardAvoidingView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { alert } from '../../lib/dialog';
import { createManualReceipt } from '../../lib/receipts';
import { getActiveEvent, type Event } from '../../lib/eventsRepo';
import { Ionicons } from '@expo/vector-icons';
import TagPicker from '../../components/TagPicker';
import TypeToggle from '../../components/TypeToggle';
import DateTimeField from '../../components/DateTimeField';
import { colors } from '../../lib/theme';

export default function NewReceiptScreen() {
  const router = useRouter();

  const [saving, setSaving] = useState(false);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);

  // Form fields
  const [receiptDate, setReceiptDate] = useState('');
  const [receiptTime, setReceiptTime] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('ARS');
  const [counterpartyName, setCounterpartyName] = useState('');
  const [paymentPlatform, setPaymentPlatform] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [paymentType, setPaymentType] = useState('egreso');
  const [description, setDescription] = useState('');

  // Evento activo: pre-marca "parte del evento" como en la captura con foto.
  const [activeEvent, setActiveEvent] = useState<Event | null>(null);
  const [includeInEvent, setIncludeInEvent] = useState(true);
  useEffect(() => {
    getActiveEvent()
      .then(setActiveEvent)
      .catch(() => setActiveEvent(null));
  }, []);

  async function handleSave() {
    setSaving(true);
    try {
      const parsedAmount = amount !== '' ? parseFloat(amount) : null;
      const { id } = await createManualReceipt({
        receipt_date: receiptDate || null,
        receipt_time: receiptTime || null,
        amount: parsedAmount !== null && !isNaN(parsedAmount) ? parsedAmount : null,
        currency: currency || 'ARS',
        counterparty_name: counterpartyName || null,
        payment_platform: paymentPlatform || null,
        tags,
        payment_type: paymentType || null,
        description: description || null,
        event_id: includeInEvent && activeEvent ? activeEvent.id : null,
      });
      // Navigate to the newly-created receipt so user can review it
      router.replace(`/receipt/${id}`);
    } catch (err) {
      alert('Error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    // KAV "padding" en AMBAS plataformas (mismo sistema que CaptureModal):
    // en Android edge-to-edge adjustResize no redimensiona, y "height" oscila.
    // Se desactiva mientras el TagPicker está abierto (su modal trae su KAV).
    <KeyboardAvoidingView
      style={styles.kavWrapper}
      behavior="padding"
      enabled={!tagPickerOpen}
    >
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <Text style={styles.title}>Nuevo comprobante</Text>
        <Text style={styles.subtitle}>Ingresá los datos manualmente</Text>
      </View>

      <Text style={styles.label}>Tipo de operación</Text>
      <TypeToggle value={paymentType} onChange={setPaymentType} />

      <Text style={styles.label}>Fecha del comprobante</Text>
      <DateTimeField
        date={receiptDate}
        time={receiptTime}
        onChangeDate={setReceiptDate}
        onChangeTime={setReceiptTime}
      />

      <Text style={styles.label}>Etiquetas</Text>
      <TagPicker selected={tags} onChange={setTags} onOpenChange={setTagPickerOpen} />

      <Text style={styles.label}>Monto</Text>
      <TextInput
        style={styles.input}
        value={amount}
        onChangeText={setAmount}
        placeholder="0.00"
        placeholderTextColor={colors.textMuted}
        keyboardType="decimal-pad"
      />

      <Text style={styles.label}>Moneda</Text>
      <TextInput
        style={styles.input}
        value={currency}
        onChangeText={setCurrency}
        placeholder="ARS"
        placeholderTextColor={colors.textMuted}
        autoCapitalize="characters"
      />

      <Text style={styles.label}>Contraparte</Text>
      <TextInput
        style={styles.input}
        value={counterpartyName}
        onChangeText={setCounterpartyName}
        placeholder={
          paymentType === 'ingreso' || paymentType === 'devolucion'
            ? 'Quién te mandó la plata'
            : 'A quién le pagaste'
        }
        placeholderTextColor={colors.textMuted}
      />

      <Text style={styles.label}>Plataforma / billetera</Text>
      <TextInput
        style={styles.input}
        value={paymentPlatform}
        onChangeText={setPaymentPlatform}
        placeholder="mercadopago, modo, galicia…"
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
      />

      <Text style={styles.label}>Descripción</Text>
      <TextInput
        style={[styles.input, styles.inputMultiline]}
        value={description}
        onChangeText={setDescription}
        placeholder="Descripción opcional"
        placeholderTextColor={colors.textMuted}
        multiline
        numberOfLines={3}
        textAlignVertical="top"
      />

      {activeEvent && (
        <TouchableOpacity
          style={styles.eventRow}
          onPress={() => setIncludeInEvent((v) => !v)}
          activeOpacity={0.7}
        >
          <Ionicons
            name={includeInEvent ? 'checkbox' : 'square-outline'}
            size={20}
            color={includeInEvent ? colors.accent : colors.textMuted}
          />
          <Text style={styles.eventRowText} numberOfLines={1}>
            Parte de «{activeEvent.name}»
          </Text>
        </TouchableOpacity>
      )}

      <View style={styles.actions}>
        <TouchableOpacity
          style={[styles.btn, styles.btnPrimary, saving && styles.btnDisabled]}
          onPress={handleSave}
          disabled={saving}
          activeOpacity={0.75}
        >
          {saving ? (
            <ActivityIndicator size="small" color={colors.accentText} />
          ) : (
            <Text style={styles.btnPrimaryText}>Guardar comprobante</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.btn, styles.btnBack]}
          onPress={() => router.back()}
          activeOpacity={0.75}
          disabled={saving}
        >
          <Text style={styles.btnBackText}>Cancelar</Text>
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
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.bgInput,
  },
  inputMultiline: {
    height: 80,
    textAlignVertical: 'top',
  },
  eventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 16,
  },
  eventRowText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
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
