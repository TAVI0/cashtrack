import { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  StyleSheet,
  Platform,
} from 'react-native';
import { Picker } from '@react-native-picker/picker';
import { useRouter } from 'expo-router';
import { createManualReceipt } from '../../lib/receipts';
import { listCategories, type Category } from '../../lib/categoriesRepo';
import { listLookups, type LookupValue } from '../../lib/lookups';
import { colors } from '../../lib/theme';

export default function NewReceiptScreen() {
  const router = useRouter();

  const [saving, setSaving] = useState(false);

  // Lookup data
  const [categories, setCategories] = useState<Category[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<LookupValue[]>([]);
  const [paymentTypes, setPaymentTypes] = useState<LookupValue[]>([]);
  const [documentTypes, setDocumentTypes] = useState<LookupValue[]>([]);
  const [lookupsLoading, setLookupsLoading] = useState(true);

  // Form fields
  const [receiptDate, setReceiptDate] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('ARS');
  const [issuerName, setIssuerName] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [category, setCategory] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [paymentType, setPaymentType] = useState('');
  const [documentType, setDocumentType] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    Promise.all([
      listCategories(),
      listLookups('payment_method'),
      listLookups('payment_type'),
      listLookups('document_type'),
    ])
      .then(([cats, pms, pts, dts]) => {
        setCategories(cats);
        setPaymentMethods(pms);
        setPaymentTypes(pts);
        setDocumentTypes(dts);
      })
      .finally(() => setLookupsLoading(false));
  }, []);

  async function handleSave() {
    setSaving(true);
    try {
      const parsedAmount = amount !== '' ? parseFloat(amount) : null;
      const { id } = await createManualReceipt({
        receipt_date: receiptDate || null,
        amount: parsedAmount !== null && !isNaN(parsedAmount) ? parsedAmount : null,
        currency: currency || 'ARS',
        issuer_name: issuerName || null,
        recipient_name: recipientName || null,
        category: category || null,
        payment_method: paymentMethod || null,
        payment_type: paymentType || null,
        document_type: documentType || null,
        description: description || null,
      });
      // Navigate to the newly-created receipt so user can review it
      router.replace(`/receipt/${id}`);
    } catch (err) {
      Alert.alert('Error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.title}>Nuevo comprobante</Text>
        <Text style={styles.subtitle}>Ingresá los datos manualmente</Text>
      </View>

      {lookupsLoading ? (
        <ActivityIndicator size="small" color={colors.accent} style={{ marginTop: 24 }} />
      ) : null}

      <Text style={styles.label}>Fecha del comprobante</Text>
      <TextInput
        style={styles.input}
        value={receiptDate}
        onChangeText={setReceiptDate}
        placeholder="YYYY-MM-DD"
        placeholderTextColor={colors.textMuted}
      />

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

      <Text style={styles.label}>Emisor</Text>
      <TextInput
        style={styles.input}
        value={issuerName}
        onChangeText={setIssuerName}
        placeholder="Nombre del emisor"
        placeholderTextColor={colors.textMuted}
      />

      <Text style={styles.label}>Destinatario</Text>
      <TextInput
        style={styles.input}
        value={recipientName}
        onChangeText={setRecipientName}
        placeholder="Nombre del destinatario"
        placeholderTextColor={colors.textMuted}
      />

      <Text style={styles.label}>Categoría</Text>
      <View style={styles.pickerWrapper}>
        <Picker
          selectedValue={category}
          onValueChange={(v) => setCategory(v)}
          style={styles.picker}
          mode="dropdown"
          dropdownIconColor={colors.text}
        >
          <Picker.Item label="Sin categoría" value="" />
          {categories.map((cat) => (
            <Picker.Item key={cat.id} label={cat.name} value={cat.name} />
          ))}
        </Picker>
      </View>

      <Text style={styles.label}>Método de pago</Text>
      <View style={styles.pickerWrapper}>
        <Picker
          selectedValue={paymentMethod}
          onValueChange={(v) => setPaymentMethod(v)}
          style={styles.picker}
          mode="dropdown"
          dropdownIconColor={colors.text}
        >
          <Picker.Item label="Sin especificar" value="" />
          {paymentMethods.map((m) => (
            <Picker.Item key={m.id} label={m.label} value={m.value} />
          ))}
        </Picker>
      </View>

      <Text style={styles.label}>Tipo de operación</Text>
      <View style={styles.pickerWrapper}>
        <Picker
          selectedValue={paymentType}
          onValueChange={(v) => setPaymentType(v)}
          style={styles.picker}
          mode="dropdown"
          dropdownIconColor={colors.text}
        >
          <Picker.Item label="Sin especificar" value="" />
          {paymentTypes.map((t) => (
            <Picker.Item key={t.id} label={t.label} value={t.value} />
          ))}
        </Picker>
      </View>

      <Text style={styles.label}>Tipo de documento</Text>
      <View style={styles.pickerWrapper}>
        <Picker
          selectedValue={documentType}
          onValueChange={(v) => setDocumentType(v)}
          style={styles.picker}
          mode="dropdown"
          dropdownIconColor={colors.text}
        >
          <Picker.Item label="Sin especificar" value="" />
          {documentTypes.map((d) => (
            <Picker.Item key={d.id} label={d.label} value={d.value} />
          ))}
        </Picker>
      </View>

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
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    padding: 20,
    paddingTop: Platform.OS === 'ios' ? 60 : 40,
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
    borderRadius: 8,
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
