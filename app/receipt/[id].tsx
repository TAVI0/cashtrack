import { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  Image,
  StyleSheet,
  Platform,
  Modal,
} from 'react-native';
import { Picker } from '@react-native-picker/picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { getReceipt, updateReceipt, confirmReceipt, ignoreReceipt, restoreReceipt } from '../../lib/receipts';
import { schedulePendingReminderIfNeeded } from '../../lib/notifications';
import { listLookups, type LookupValue } from '../../lib/lookups';
import { findOrCreateTag } from '../../lib/tagsRepo';
import TagPicker from '../../components/TagPicker';
import TypeToggle from '../../components/TypeToggle';
import type { Receipt } from '../../lib/types';
import { colors } from '../../lib/theme';
import { formatSignedAmount } from '../../lib/format';
import { useHideAmounts } from '../../lib/hideAmounts';

/** snake_case → "Snake Case" */
function formatExtraKey(k: string): string {
  return k
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Renderiza valores de extra_data como string legible. */
function formatExtraValue(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/** ISO 8601 → "YYYY-MM-DD HH:mm" in local time, fallback al string crudo. */
function formatStamp(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function ReceiptDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { hidden } = useHideAmounts();

  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [lightboxVisible, setLightboxVisible] = useState(false);

  // Lookup data
  const [paymentMethods, setPaymentMethods] = useState<LookupValue[]>([]);
  const [documentTypes, setDocumentTypes] = useState<LookupValue[]>([]);

  // Tag suggestion chip state (from ai_raw_response)
  const [tagSuggestion, setTagSuggestion] = useState<string | null>(null);

  // Editable fields
  const [receiptDate, setReceiptDate] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('ARS');
  const [issuerName, setIssuerName] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [paymentMethod, setPaymentMethod] = useState('');
  const [paymentType, setPaymentType] = useState('');
  const [documentType, setDocumentType] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (!id) return;

    Promise.all([
      getReceipt(id),
      listLookups('payment_method'),
      listLookups('document_type'),
    ])
      .then(([r, pms, dts]) => {
        setPaymentMethods(pms);
        setDocumentTypes(dts);

        if (!r) return;
        setReceipt(r);
        setReceiptDate(r.receipt_date ?? '');
        setAmount(r.amount !== null ? String(r.amount) : '');
        setCurrency(r.currency ?? 'ARS');
        setIssuerName(r.issuer_name ?? '');
        setRecipientName(r.recipient_name ?? '');
        setTags(r.tags ?? []);
        setPaymentMethod(r.payment_method ?? '');
        setPaymentType(r.payment_type ?? '');
        setDocumentType(r.document_type ?? '');
        setDescription(r.description ?? '');

        // Tag suggestion chip: show if category_suggestion isn't already in tags
        if (r.ai_raw_response) {
          try {
            const parsed = JSON.parse(r.ai_raw_response) as { category_suggestion?: string | null };
            const suggestion = parsed.category_suggestion?.trim() ?? null;
            if (suggestion && !(r.tags ?? []).some((t) => t.toLowerCase() === suggestion.toLowerCase())) {
              setTagSuggestion(suggestion);
            }
          } catch {
            // ignore malformed JSON
          }
        }
      })
      .finally(() => setLoading(false));
  }, [id]);

  async function handleAddSuggestedTag() {
    if (!tagSuggestion) return;
    try {
      // Crea la tag en la lista global si todavía no existe (case-insensitive).
      const tag = await findOrCreateTag(tagSuggestion);
      if (!tags.some((t) => t.toLowerCase() === tag.name.toLowerCase())) {
        setTags([...tags, tag.name]);
      }
    } catch (err) {
      console.warn('[detail] no se pudo crear la tag sugerida', err);
    } finally {
      setTagSuggestion(null);
    }
  }

  async function handleSave() {
    if (!id) return;
    setSaving(true);
    try {
      const parsedAmount = amount !== '' ? parseFloat(amount) : null;
      await updateReceipt(id, {
        receipt_date: receiptDate || null,
        amount: isNaN(parsedAmount as number) ? null : parsedAmount,
        currency: currency || null,
        issuer_name: issuerName || null,
        recipient_name: recipientName || null,
        tags,
        payment_method: paymentMethod || null,
        payment_type: paymentType || null,
        document_type: documentType || null,
        description: description || null,
      });
      router.back();
    } catch (err) {
      Alert.alert('Error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirm() {
    if (!id) return;
    setSaving(true);
    try {
      const parsedAmount = amount !== '' ? parseFloat(amount) : null;
      await updateReceipt(id, {
        receipt_date: receiptDate || null,
        amount: isNaN(parsedAmount as number) ? null : parsedAmount,
        currency: currency || null,
        issuer_name: issuerName || null,
        recipient_name: recipientName || null,
        tags,
        payment_method: paymentMethod || null,
        payment_type: paymentType || null,
        document_type: documentType || null,
        description: description || null,
      });
      await confirmReceipt(id);
      schedulePendingReminderIfNeeded().catch(() => null);
      router.back();
    } catch (err) {
      Alert.alert('Error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleIgnore() {
    if (!id) return;
    Alert.alert(
      'Ignorar comprobante',
      '¿Seguro que querés ignorar este comprobante?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Ignorar',
          style: 'destructive',
          onPress: async () => {
            setSaving(true);
            try {
              await ignoreReceipt(id);
              schedulePendingReminderIfNeeded().catch(() => null);
              router.back();
            } catch (err) {
              Alert.alert('Error', (err as Error).message);
            } finally {
              setSaving(false);
            }
          },
        },
      ],
    );
  }

  async function handleRestore() {
    if (!id) return;
    setSaving(true);
    try {
      await restoreReceipt(id);
      schedulePendingReminderIfNeeded().catch(() => null);
      router.back();
    } catch (err) {
      Alert.alert('Error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  if (!receipt) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>No se encontró el comprobante.</Text>
        <TouchableOpacity onPress={() => router.back()} style={styles.btnBack}>
          <Text style={styles.btnBackText}>Volver</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const isPending = receipt.status === 'pending';
  const isIgnored = receipt.status === 'ignored';

  // Signed amount for header display
  const { text: signedAmountText, color: signedAmountColor } = formatSignedAmount({
    amount: receipt.amount,
    payment_type: receipt.payment_type as import('../../lib/types').PaymentType | null,
    currency: receipt.currency,
  });

  return (
    <>
      {/* Image lightbox */}
      <Modal
        visible={lightboxVisible}
        presentationStyle="fullScreen"
        animationType="fade"
        onRequestClose={() => setLightboxVisible(false)}
      >
        <TouchableOpacity
          style={styles.lightboxBackdrop}
          activeOpacity={1}
          onPress={() => setLightboxVisible(false)}
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => setLightboxVisible(false)}
            style={styles.lightboxClose}
          >
            <Text style={styles.lightboxCloseText}>✕</Text>
          </TouchableOpacity>
          {receipt.image_uri ? (
            <Image
              source={{ uri: receipt.image_uri }}
              style={styles.lightboxImage}
              resizeMode="contain"
            />
          ) : null}
        </TouchableOpacity>
      </Modal>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {/* Read-only header */}
        <View style={styles.header}>
          <Text style={styles.headerDate}>
            Creado: {formatStamp(receipt.created_at)}
          </Text>
          {receipt.updated_at && receipt.updated_at !== receipt.created_at && (
            <Text style={styles.headerDate}>
              Modificado: {formatStamp(receipt.updated_at)}
            </Text>
          )}
          {receipt.ai_confidence !== null && (
            <Text style={styles.headerConf}>
              Confianza IA: {Math.round(receipt.ai_confidence * 100)}%
            </Text>
          )}
        </View>

        {/* Signed amount display */}
        <Text style={[styles.headerAmount, { color: signedAmountColor }]}>
          {hidden ? '••••••' : signedAmountText}
        </Text>

        {/* Image thumbnail — tappable */}
        {receipt.image_uri ? (
          <TouchableOpacity onPress={() => setLightboxVisible(true)} activeOpacity={0.85}>
            <Image
              source={{ uri: receipt.image_uri }}
              style={styles.image}
              resizeMode="contain"
            />
          </TouchableOpacity>
        ) : null}

        {/* Editable fields */}
        <Text style={styles.label}>Tipo de operación</Text>
        <TypeToggle value={paymentType} onChange={setPaymentType} />

        <Text style={styles.label}>Fecha del comprobante</Text>
        <TextInput
          style={styles.input}
          value={receiptDate}
          onChangeText={setReceiptDate}
          placeholder="YYYY-MM-DD"
          placeholderTextColor={colors.textMuted}
        />

        <Text style={styles.label}>Etiquetas</Text>

        {/* Tag suggestion chip from Claude */}
        {tagSuggestion && (
          <TouchableOpacity
            style={styles.suggestionChip}
            onPress={handleAddSuggestedTag}
            activeOpacity={0.75}
          >
            <Text style={styles.suggestionChipText}>
              Claude sugirió: <Text style={styles.suggestionChipBold}>{tagSuggestion}</Text> — agregar como etiqueta
            </Text>
          </TouchableOpacity>
        )}

        <TagPicker selected={tags} onChange={setTags} />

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

        {/* Datos extra (read-only): metadata adicional que devolvió la IA y no entra en ninguna columna */}
        {receipt.extra_data && Object.keys(receipt.extra_data).length > 0 && (
          <>
            <Text style={styles.label}>Datos extra</Text>
            <View style={styles.extraBox}>
              {Object.entries(receipt.extra_data).map(([k, v]) => (
                <View key={k} style={styles.extraRow}>
                  <Text style={styles.extraKey}>{formatExtraKey(k)}</Text>
                  <Text style={styles.extraValue} selectable>
                    {formatExtraValue(v)}
                  </Text>
                </View>
              ))}
            </View>
          </>
        )}

        {/* Actions */}
        <View style={styles.actions}>
          <TouchableOpacity
            style={[styles.btn, styles.btnPrimary, saving && styles.btnDisabled]}
            onPress={handleSave}
            disabled={saving}
            activeOpacity={0.75}
          >
            <Text style={styles.btnPrimaryText}>Guardar cambios</Text>
          </TouchableOpacity>

          {isPending && (
            <>
              <TouchableOpacity
                style={[styles.btn, styles.btnConfirm, saving && styles.btnDisabled]}
                onPress={handleConfirm}
                disabled={saving}
                activeOpacity={0.75}
              >
                <Text style={styles.btnPrimaryText}>Confirmar</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.btn, styles.btnIgnore, saving && styles.btnDisabled]}
                onPress={handleIgnore}
                disabled={saving}
                activeOpacity={0.75}
              >
                <Text style={styles.btnIgnoreText}>Ignorar</Text>
              </TouchableOpacity>
            </>
          )}

          {/* Feature 8: reactivate ignored receipt */}
          {isIgnored && (
            <TouchableOpacity
              style={[styles.btn, styles.btnRestore, saving && styles.btnDisabled]}
              onPress={handleRestore}
              disabled={saving}
              activeOpacity={0.75}
            >
              <Text style={styles.btnPrimaryText}>Reactivar</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.btn, styles.btnBack]}
            onPress={() => router.back()}
            activeOpacity={0.75}
          >
            <Text style={styles.btnBackText}>Volver</Text>
          </TouchableOpacity>
        </View>

        {saving && (
          <ActivityIndicator size="small" color={colors.accent} style={{ marginTop: 8 }} />
        )}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    padding: 20,
    paddingTop: 20,
    paddingBottom: 40,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    backgroundColor: colors.bg,
  },
  errorText: {
    fontSize: 15,
    color: colors.textMuted,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  headerDate: {
    fontSize: 12,
    color: colors.textMuted,
  },
  headerConf: {
    fontSize: 12,
    color: colors.textMuted,
  },
  headerAmount: {
    fontSize: 28,
    fontWeight: '700',
    marginBottom: 16,
  },
  image: {
    width: '100%',
    height: 200,
    borderRadius: 8,
    marginBottom: 16,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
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
  extraBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: colors.bgElevated,
    paddingVertical: 4,
    paddingHorizontal: 12,
  },
  extraRow: {
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  extraKey: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  extraValue: {
    fontSize: 14,
    color: colors.text,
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
  suggestionChip: {
    backgroundColor: colors.statusPendingBg,
    borderWidth: 1,
    borderColor: colors.statusPendingText,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
  },
  suggestionChipText: {
    fontSize: 13,
    color: colors.statusPendingText,
  },
  suggestionChipBold: {
    fontWeight: '700',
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
  btnConfirm: {
    backgroundColor: colors.success,
  },
  btnIgnore: {
    backgroundColor: 'transparent',
    borderWidth: 2,
    borderColor: colors.border,
  },
  btnIgnoreText: {
    color: colors.textMuted,
    fontWeight: '600',
    fontSize: 16,
  },
  btnRestore: {
    backgroundColor: colors.statusPendingBg,
    borderWidth: 1,
    borderColor: colors.statusPendingText,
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
  // Lightbox
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxClose: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 56 : 24,
    right: 20,
    zIndex: 10,
    backgroundColor: 'rgba(255,255,255,0.15)',
    borderRadius: 20,
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxCloseText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
  },
  lightboxImage: {
    width: '100%',
    height: '100%',
  },
});
