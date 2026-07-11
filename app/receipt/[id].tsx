import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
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
  KeyboardAvoidingView,
  PanResponder,
} from 'react-native';
import { Picker } from '@react-native-picker/picker';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter, useNavigation } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getReceipt, updateReceipt, confirmReceipt, ignoreReceipt, restoreReceipt } from '../../lib/receipts';
import { schedulePendingReminderIfNeeded } from '../../lib/notifications';
import { listLookups, type LookupValue } from '../../lib/lookups';
import {
  listAliases,
  createAlias,
  addNameToAlias,
  buildAliasResolver,
  normalizeName,
  type AliasWithNames,
} from '../../lib/aliasesRepo';
import TagPicker from '../../components/TagPicker';
import TypeToggle from '../../components/TypeToggle';
import DateTimeField from '../../components/DateTimeField';
import type { Receipt } from '../../lib/types';
import { colors } from '../../lib/theme';
import { formatSignedAmount, formatMoney } from '../../lib/format';
import CollapsibleSection from '../../components/CollapsibleSection';
import ConfidenceRing from '../../components/ConfidenceRing';
import { listEvents, type Event } from '../../lib/eventsRepo';
import { eventTone } from '../../lib/eventColors';
import { useHideAmounts } from '../../lib/hideAmounts';
import { getReceiptNav } from '../../lib/receiptNav';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

const TYPE_LABELS: Record<string, string> = {
  ingreso: 'Ingreso',
  egreso: 'Egreso',
  devolucion: 'Devolución',
  ajuste: 'Ajuste',
};

const STATUS_META: Record<string, { label: string; bg: string; fg: string }> = {
  pending: { label: 'Pendiente', bg: colors.statusPendingBg, fg: colors.statusPendingText },
  confirmed: { label: 'Confirmado', bg: colors.statusConfirmedBg, fg: colors.statusConfirmedText },
  ignored: { label: 'Ignorado', bg: colors.statusIgnoredBg, fg: colors.statusIgnoredText },
};

/** 'YYYY-MM-DD' (+ hora opcional) → 'DD-MM-YYYY HH:mm' para el modo lectura. */
function formatReadDate(date: string | null, time: string | null): string | null {
  if (!date) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const d = m ? `${m[3]}-${m[2]}-${m[1]}` : date;
  return time ? `${d} ${time}` : d;
}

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

function renderAliasRow(
  name: string,
  resolver: (n: string | null | undefined) => string | null,
  open: (m: { name: string }) => void,
) {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const matched = resolver(trimmed);
  return (
    <TouchableOpacity
      style={styles.aliasRow}
      onPress={() => open({ name: trimmed })}
      activeOpacity={0.7}
    >
      <Text style={styles.aliasRowText}>
        {matched
          ? `🏷  Alias: ${matched}  ·  reasignar`
          : '🏷  Asignar a un alias'}
      </Text>
    </TouchableOpacity>
  );
}

/** ISO 8601 → "YYYY-MM-DD HH:mm" in local time, fallback al string crudo. */
function formatStamp(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function ReceiptDetailScreen() {
  const { id, fromCapture } = useLocalSearchParams<{ id: string; fromCapture?: string }>();
  const isFromCapture = fromCapture === '1';
  const router = useRouter();
  const navigation = useNavigation();
  const { hidden } = useHideAmounts();
  const insets = useSafeAreaInsets();

  // Cuando una acción del usuario ya decidió la salida (guardar, confirmar,
  // ignorar, reactivar, o "salir sin guardar"), salteamos el prompt de cambios.
  const skipGuardRef = useRef(false);

  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [lightboxVisible, setLightboxVisible] = useState(false);

  // Modo lectura por defecto; el lápiz pasa a edición. Desde captura se entra
  // directo a editar porque el flujo pide revisar/corregir antes de confirmar.
  const [editing, setEditing] = useState(isFromCapture);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);

  // Eventos: todos (para mostrar el nombre aunque esté archivado) y modal
  // de asignación (sólo se puede asignar a eventos ABIERTOS).
  const [allEvents, setAllEvents] = useState<Event[]>([]);
  const [eventModalOpen, setEventModalOpen] = useState(false);

  // Relación de aspecto real de la imagen (ancho/alto). Casi siempre es una
  // captura de pantalla de celular (vertical, ~0.46): se muestra alta y
  // angosta en vez de aplastada en una franja horizontal.
  const [imgAspect, setImgAspect] = useState<number | null>(null);
  useEffect(() => {
    const uri = receipt?.image_uri;
    if (!uri) {
      setImgAspect(null);
      return;
    }
    Image.getSize(
      uri,
      (w, h) => setImgAspect(h > 0 ? w / h : null),
      () => setImgAspect(null),
    );
  }, [receipt?.image_uri]);

  // Lookup data
  const [paymentMethods, setPaymentMethods] = useState<LookupValue[]>([]);
  const [documentTypes, setDocumentTypes] = useState<LookupValue[]>([]);

  // Alias state
  const [aliases, setAliases] = useState<AliasWithNames[]>([]);
  const [aliasResolver, setAliasResolver] = useState<((n: string | null | undefined) => string | null)>(() => () => null);
  const [aliasModal, setAliasModal] = useState<{ name: string } | null>(null);
  const [newAliasName, setNewAliasName] = useState('');

  const reloadAliases = async () => {
    const [list, resolver] = await Promise.all([listAliases(), buildAliasResolver()]);
    setAliases(list);
    setAliasResolver(() => resolver);
  };

  // Editable fields
  const [receiptDate, setReceiptDate] = useState('');
  const [receiptTime, setReceiptTime] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('ARS');
  const [counterpartyName, setCounterpartyName] = useState('');
  const [paymentPlatform, setPaymentPlatform] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [paymentMethod, setPaymentMethod] = useState('');
  const [paymentType, setPaymentType] = useState('');
  const [documentType, setDocumentType] = useState('');
  const [description, setDescription] = useState('');

  function applyReceipt(r: Receipt) {
    setReceipt(r);
    setReceiptDate(r.receipt_date ?? '');
    setReceiptTime(r.receipt_time ?? '');
    setAmount(r.amount !== null ? String(r.amount) : '');
    setCurrency(r.currency ?? 'ARS');
    setCounterpartyName(r.counterparty_name ?? '');
    setPaymentPlatform(r.payment_platform ?? '');
    setTags(r.tags ?? []);
    setPaymentMethod(r.payment_method ?? '');
    setPaymentType(r.payment_type ?? '');
    setDocumentType(r.document_type ?? '');
    setDescription(r.description ?? '');
  }

  // Se re-ejecuta cuando cambia el id (swipe anterior/siguiente hace replace).
  useEffect(() => {
    if (!id) return;
    setLoading(true);

    Promise.all([
      getReceipt(id),
      listLookups('payment_method'),
      listLookups('document_type'),
    ])
      .then(([r, pms, dts]) => {
        setPaymentMethods(pms);
        setDocumentTypes(dts);

        if (!r) {
          setReceipt(null);
          return;
        }
        applyReceipt(r);
      })
      .finally(() => setLoading(false));
    reloadAliases();
    listEvents().then(setAllEvents).catch(() => null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function handleAssignEvent(eventId: string | null) {
    if (!id || !receipt) return;
    setEventModalOpen(false);
    try {
      await updateReceipt(id, { event_id: eventId });
      setReceipt({ ...receipt, event_id: eventId });
    } catch (err) {
      Alert.alert('Error', (err as Error).message);
    }
  }

  // Swipe horizontal (sólo en modo lectura) → comprobante anterior/siguiente
  // según el orden de la lista desde la que se abrió el detalle.
  const navInfo = useMemo(() => (id ? getReceiptNav(id) : null), [id]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        // Sólo reclama gestos claramente horizontales para no pisar el scroll
        // vertical ni los taps.
        onMoveShouldSetPanResponder: (_evt, g) =>
          Math.abs(g.dx) > 24 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
        onPanResponderTerminationRequest: () => true,
        onPanResponderRelease: (_evt, g) => {
          if (!navInfo) return;
          if (g.dx <= -60 && navInfo.nextId) {
            router.replace(`/receipt/${navInfo.nextId}`);
          } else if (g.dx >= 60 && navInfo.prevId) {
            router.replace(`/receipt/${navInfo.prevId}`);
          }
        },
      }),
    [navInfo, router],
  );

  function goPrev() {
    if (navInfo?.prevId) router.replace(`/receipt/${navInfo.prevId}`);
  }

  function goNext() {
    if (navInfo?.nextId) router.replace(`/receipt/${navInfo.nextId}`);
  }

  // ¿Hay ediciones sin guardar respecto del comprobante cargado?
  const isDirty = useMemo(() => {
    if (!receipt) return false;
    return (
      receiptDate !== (receipt.receipt_date ?? '') ||
      receiptTime !== (receipt.receipt_time ?? '') ||
      amount !== (receipt.amount !== null ? String(receipt.amount) : '') ||
      currency !== (receipt.currency ?? 'ARS') ||
      counterpartyName !== (receipt.counterparty_name ?? '') ||
      paymentPlatform !== (receipt.payment_platform ?? '') ||
      JSON.stringify(tags) !== JSON.stringify(receipt.tags ?? []) ||
      paymentMethod !== (receipt.payment_method ?? '') ||
      paymentType !== (receipt.payment_type ?? '') ||
      documentType !== (receipt.document_type ?? '') ||
      description !== (receipt.description ?? '')
    );
  }, [
    receipt, receiptDate, receiptTime, amount, currency, counterpartyName, paymentPlatform,
    tags, paymentMethod, paymentType, documentType, description,
  ]);

  // Intercepta cualquier salida de la pantalla (botón atrás, gesto, "Volver")
  // y pregunta qué hacer si hay cambios sin guardar.
  useEffect(() => {
    const sub = (navigation as any).addListener('beforeRemove', (e: any) => {
      if (skipGuardRef.current || saving || !isDirty) return;
      e.preventDefault();
      Alert.alert(
        'Cambios sin guardar',
        'Tenés cambios sin guardar en este comprobante.',
        [
          { text: 'Seguir editando', style: 'cancel' },
          {
            text: 'Salir sin guardar',
            style: 'destructive',
            onPress: () => {
              skipGuardRef.current = true;
              navigation.dispatch(e.data.action);
            },
          },
          {
            text: 'Guardar',
            onPress: async () => {
              const ok = await persistFields();
              if (ok) {
                skipGuardRef.current = true;
                navigation.dispatch(e.data.action);
              }
            },
          },
        ],
      );
    });
    return sub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation, isDirty, saving]);

  async function handleAssignToAlias(aliasId: string) {
    if (!aliasModal) return;
    await addNameToAlias(aliasId, aliasModal.name);
    setAliasModal(null);
    setNewAliasName('');
    reloadAliases();
  }

  async function handleCreateAliasAndAssign() {
    if (!aliasModal || !newAliasName.trim()) return;
    try {
      const a = await createAlias(newAliasName);
      await addNameToAlias(a.id, aliasModal.name);
      setAliasModal(null);
      setNewAliasName('');
      reloadAliases();
    } catch (err) {
      Alert.alert('Error', (err as Error).message);
    }
  }

  /** Persiste los campos editables. Devuelve true si guardó sin error. */
  async function persistFields(): Promise<boolean> {
    if (!id) return false;
    setSaving(true);
    try {
      const parsedAmount = amount !== '' ? parseFloat(amount) : null;
      await updateReceipt(id, {
        receipt_date: receiptDate || null,
        receipt_time: receiptTime || null,
        amount: isNaN(parsedAmount as number) ? null : parsedAmount,
        currency: currency || null,
        counterparty_name: counterpartyName || null,
        payment_platform: paymentPlatform || null,
        tags,
        payment_method: paymentMethod || null,
        payment_type: paymentType || null,
        document_type: documentType || null,
        description: description || null,
      });
      return true;
    } catch (err) {
      Alert.alert('Error', (err as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleSave() {
    const ok = await persistFields();
    if (!ok || !id) return;
    if (isFromCapture) {
      // Flujo de captura: guardar cierra el detalle como siempre.
      skipGuardRef.current = true;
      router.back();
      return;
    }
    // Se llegó desde el modo lectura: refrescar y volver a lectura.
    const fresh = await getReceipt(id);
    if (fresh) applyReceipt(fresh);
    setEditing(false);
  }

  function handleCancelEdit() {
    if (!receipt) return;
    if (isDirty) {
      Alert.alert('Descartar cambios', '¿Descartar los cambios sin guardar?', [
        { text: 'Seguir editando', style: 'cancel' },
        {
          text: 'Descartar',
          style: 'destructive',
          onPress: () => {
            applyReceipt(receipt);
            setEditing(false);
          },
        },
      ]);
      return;
    }
    setEditing(false);
  }

  async function handleConfirm() {
    const ok = await persistFields();
    if (!ok || !id) return;
    setSaving(true);
    try {
      await confirmReceipt(id);
      schedulePendingReminderIfNeeded().catch(() => null);
      skipGuardRef.current = true;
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
              skipGuardRef.current = true;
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
      skipGuardRef.current = true;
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

  const aliasMatch = aliasResolver(receipt.counterparty_name);

  // Evento asignado: chip en el hero + cajas tintadas con variantes a tono.
  const currentEvent = receipt.event_id
    ? allEvents.find((e) => e.id === receipt.event_id) ?? null
    : null;
  const evTone = currentEvent ? eventTone(currentEvent.color) : null;
  const cardTint = evTone
    ? { borderColor: evTone.border, backgroundColor: evTone.card }
    : null;

  // Signed amount for header display
  const { text: signedAmountText, color: signedAmountColor } = formatSignedAmount({
    amount: receipt.amount,
    payment_type: receipt.payment_type as import('../../lib/types').PaymentType | null,
    currency: receipt.currency,
  });

  return (
    <>
      {/* Alias assignment modal */}
      <Modal
        visible={!!aliasModal}
        transparent
        animationType="fade"
        onRequestClose={() => setAliasModal(null)}
      >
        {/* KAV para que el input de nuevo alias quede visible con teclado. */}
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <TouchableOpacity
          style={styles.aliasBackdrop}
          activeOpacity={1}
          onPress={() => setAliasModal(null)}
        >
          <TouchableOpacity activeOpacity={1} style={styles.aliasBox}>
            <Text style={styles.aliasTitle}>Asignar alias</Text>
            <Text style={styles.aliasSubtitle} numberOfLines={2}>
              "{aliasModal?.name}"
            </Text>

            <ScrollView style={styles.aliasList}>
              {aliases.length === 0 ? (
                <Text style={styles.aliasEmpty}>Todavía no tenés alias. Creá uno abajo.</Text>
              ) : (
                aliases.map((a) => {
                  const isAssigned = aliasModal
                    ? a.names.some((n) => n.name_normalized === normalizeName(aliasModal.name))
                    : false;
                  return (
                    <TouchableOpacity
                      key={a.id}
                      style={[styles.aliasItem, isAssigned && styles.aliasItemActive]}
                      onPress={() => handleAssignToAlias(a.id)}
                    >
                      <Text style={styles.aliasItemText}>
                        {a.alias} {isAssigned ? '✓' : ''}
                      </Text>
                      <Text style={styles.aliasItemSubtext}>
                        {a.names.length} nombre{a.names.length === 1 ? '' : 's'}
                      </Text>
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>

            <Text style={styles.aliasDivider}>o crear uno nuevo</Text>
            <TextInput
              style={styles.input}
              value={newAliasName}
              onChangeText={setNewAliasName}
              placeholder="Ej: Luz, Gas, Sueldo"
              placeholderTextColor={colors.textMuted}
            />
            <View style={styles.aliasActions}>
              <TouchableOpacity
                style={[styles.btn, styles.btnBack, { flex: 1 }]}
                onPress={() => { setAliasModal(null); setNewAliasName(''); }}
              >
                <Text style={styles.btnBackText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, styles.btnPrimary, { flex: 1 }, !newAliasName.trim() && styles.btnDisabled]}
                onPress={handleCreateAliasAndAssign}
                disabled={!newAliasName.trim()}
              >
                <Text style={styles.btnPrimaryText}>Crear y asignar</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>

      {/* Event assignment modal */}
      <Modal
        visible={eventModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setEventModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.aliasBackdrop}
          activeOpacity={1}
          onPress={() => setEventModalOpen(false)}
        >
          <TouchableOpacity activeOpacity={1} style={styles.aliasBox}>
            <Text style={styles.aliasTitle}>Asignar a un evento</Text>
            <ScrollView style={styles.aliasList}>
              {allEvents.filter((e) => e.status === 'open').map((e) => {
                const isCurrent = receipt?.event_id === e.id;
                return (
                  <TouchableOpacity
                    key={e.id}
                    style={[styles.aliasItem, isCurrent && styles.aliasItemActive]}
                    onPress={() => handleAssignEvent(e.id)}
                  >
                    <Text style={styles.aliasItemText}>
                      <Text style={{ color: eventTone(e.color).main }}>●</Text>{'  '}
                      {e.name} {isCurrent ? '✓' : ''}
                    </Text>
                    {!!e.is_active && (
                      <Text style={styles.aliasItemSubtext}>activo hoy</Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            {receipt?.event_id && (
              <TouchableOpacity
                style={[styles.btn, styles.btnIgnore]}
                onPress={() => handleAssignEvent(null)}
                activeOpacity={0.75}
              >
                <Text style={styles.btnIgnoreText}>Quitar del evento</Text>
              </TouchableOpacity>
            )}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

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

      <View style={styles.screen}>
      {/* Top bar sticky (diseño expense-tracker): navegación ‹ n/total ›,
          anillo de confianza IA y lápiz/cerrar como botón redondo. */}
      <View style={[styles.topBar, { paddingTop: insets.top + 6 }]}>
        <View style={styles.topNavGroup}>
          {!editing && navInfo && navInfo.index >= 0 && navInfo.total > 1 && (
            <>
              <TouchableOpacity
                style={styles.topNavBtn}
                onPress={goPrev}
                disabled={!navInfo.prevId}
                activeOpacity={0.7}
              >
                <Ionicons
                  name="chevron-back"
                  size={20}
                  color={navInfo.prevId ? colors.textMuted : colors.border}
                />
              </TouchableOpacity>
              <Text style={styles.topNavCount}>
                {navInfo.index + 1} / {navInfo.total}
              </Text>
              <TouchableOpacity
                style={styles.topNavBtn}
                onPress={goNext}
                disabled={!navInfo.nextId}
                activeOpacity={0.7}
              >
                <Ionicons
                  name="chevron-forward"
                  size={20}
                  color={navInfo.nextId ? colors.textMuted : colors.border}
                />
              </TouchableOpacity>
            </>
          )}
        </View>
        <View style={styles.topActions}>
          {receipt.ai_confidence !== null && (
            <ConfidenceRing value={Math.round(receipt.ai_confidence * 100)} />
          )}
          <TouchableOpacity
            style={[styles.editFab, editing && styles.editFabActive]}
            onPress={editing ? handleCancelEdit : () => setEditing(true)}
            activeOpacity={0.8}
          >
            <Ionicons
              name={editing ? 'close' : 'pencil'}
              size={16}
              color={editing ? colors.text : colors.accentText}
            />
          </TouchableOpacity>
        </View>
      </View>

      {/* KAV "padding" en AMBAS plataformas (mismo sistema que CaptureModal):
          en Android edge-to-edge adjustResize no redimensiona, y "height"
          corrompía la pantalla al abrir el TagPicker (modal encima) — por eso
          se desactiva mientras ese modal (que trae su propio KAV) esté abierto.
          En modo lectura, el PanResponder habilita swipe anterior/siguiente. */}
      <KeyboardAvoidingView
        style={styles.kavWrapper}
        behavior="padding"
        enabled={!tagPickerOpen}
        {...(editing ? {} : panResponder.panHandlers)}
      >
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {/* Banner post-captura */}
        {isFromCapture && (
          <View style={styles.captureBanner}>
            <Text style={styles.captureBannerText}>
              ✅ Comprobante guardado. Revisá los datos y corregí lo que sea necesario antes de confirmar.
            </Text>
          </View>
        )}

        {/* Amount hero: chips de tipo/evento/estado + monto grande +
            fecha del comprobante y contraparte. */}
        <View style={[styles.heroCard, cardTint]}>
          <View style={styles.heroChipsRow}>
            <View style={styles.heroChipsLeft}>
              {receipt.payment_type ? (() => {
                const isPositive =
                  receipt.payment_type === 'ingreso' || receipt.payment_type === 'devolucion';
                const tone = isPositive ? colors.success : colors.danger;
                const bg = isPositive ? 'rgba(46,189,133,0.12)' : 'rgba(239,83,80,0.12)';
                return (
                  <View style={[styles.heroChip, { backgroundColor: bg }]}>
                    <Ionicons
                      name={isPositive ? 'arrow-down-outline' : 'arrow-up-outline'}
                      size={12}
                      color={tone}
                    />
                    <Text style={[styles.heroChipText, { color: tone }]}>
                      {TYPE_LABELS[receipt.payment_type] ?? receipt.payment_type}
                    </Text>
                  </View>
                );
              })() : null}
              {currentEvent && evTone && (
                <View style={[styles.heroChip, { backgroundColor: evTone.bg, flexShrink: 1 }]}>
                  <Ionicons name="balloon-outline" size={12} color={evTone.main} />
                  <Text
                    style={[styles.heroChipText, { color: evTone.main, flexShrink: 1 }]}
                    numberOfLines={1}
                  >
                    {currentEvent.name}
                  </Text>
                </View>
              )}
            </View>
            {STATUS_META[receipt.status] && (
              <View style={[styles.heroChip, { backgroundColor: STATUS_META[receipt.status].bg }]}>
                <Ionicons
                  name={
                    receipt.status === 'confirmed'
                      ? 'checkmark'
                      : receipt.status === 'pending'
                        ? 'time-outline'
                        : 'eye-off-outline'
                  }
                  size={12}
                  color={STATUS_META[receipt.status].fg}
                />
                <Text style={[styles.heroChipText, { color: STATUS_META[receipt.status].fg }]}>
                  {STATUS_META[receipt.status].label}
                </Text>
              </View>
            )}
          </View>

          <Text style={[styles.heroAmount, { color: signedAmountColor }]}>
            {hidden ? '••••••' : signedAmountText}
          </Text>

          {(receipt.receipt_date || receipt.counterparty_name) && (
            <>
              <View style={styles.heroDivider} />
              {receipt.receipt_date ? (
                <View style={styles.heroMetaCol}>
                  <Text style={styles.heroMetaLabel}>Fecha del comprobante</Text>
                  <Text style={styles.heroMetaValue}>
                    {formatReadDate(receipt.receipt_date, receipt.receipt_time)}
                  </Text>
                </View>
              ) : null}
              {receipt.counterparty_name ? (
                <View style={[styles.heroMetaCol, receipt.receipt_date && { marginTop: 10 }]}>
                  <Text style={styles.heroMetaLabel}>Contraparte</Text>
                  <View style={styles.detailValueRow}>
                    <Text style={styles.heroMetaValue} selectable>
                      {receipt.counterparty_name}
                    </Text>
                    {aliasMatch ? (
                      <View style={styles.aliasTag}>
                        <Ionicons name="pricetag" size={9} color={colors.textMuted} />
                        <Text style={styles.aliasTagText}>{aliasMatch}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              ) : null}
            </>
          )}
        </View>

        {/* Card "Comprobante": preview recortado desde arriba (como el
            object-top del diseño) + botón Ampliar → lightbox. */}
        {receipt.image_uri ? (
          <View style={[styles.card, cardTint]}>
            <View style={styles.receiptHeader}>
              <View style={styles.receiptHeaderLeft}>
                <View style={styles.receiptIconCircle}>
                  <Ionicons name="receipt-outline" size={15} color={colors.textMuted} />
                </View>
                <View>
                  <Text style={styles.receiptTitle}>Comprobante</Text>
                  {receipt.ai_confidence !== null && (
                    <View style={styles.receiptSubRow}>
                      <Ionicons name="sparkles" size={10} color={colors.accent} />
                      <Text style={styles.receiptSub}>Datos extraídos por IA</Text>
                    </View>
                  )}
                </View>
              </View>
              <TouchableOpacity
                style={styles.expandPill}
                onPress={() => setLightboxVisible(true)}
                activeOpacity={0.75}
              >
                <Ionicons name="expand" size={12} color={colors.text} />
                <Text style={styles.expandPillText}>Ampliar</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setLightboxVisible(true)}
              style={styles.previewClip}
            >
              <Image
                source={{ uri: receipt.image_uri }}
                style={
                  imgAspect !== null
                    ? { width: '100%', aspectRatio: imgAspect }
                    : { width: '100%', height: 176 }
                }
                resizeMode="cover"
              />
              <View style={styles.previewBadge}>
                <Ionicons name="expand" size={14} color={colors.text} />
              </View>
            </TouchableOpacity>
          </View>
        ) : null}

        {!editing ? (
          <>
            {/* ---- Modo lectura (diseño expense-tracker) ---- */}

            {/* Categorías: chips tintados + Añadir (abre edición) */}
            <View style={styles.sectionBlock}>
              <View style={styles.sectionLabelRow}>
                <Ionicons name="pricetag-outline" size={12} color={colors.textMuted} />
                <Text style={styles.sectionLabel}>Categorías</Text>
              </View>
              <View style={styles.chipsWrap}>
                {(receipt.tags ?? []).map((t, i) => {
                  const tone = i % 2 === 0 ? colors.accent : colors.success;
                  const bg = i % 2 === 0 ? 'rgba(79,142,247,0.15)' : 'rgba(46,189,133,0.15)';
                  return (
                    <View key={t} style={[styles.catChip, { backgroundColor: bg }]}>
                      <Text style={[styles.catChipText, { color: tone }]}>{t}</Text>
                    </View>
                  );
                })}
                <TouchableOpacity
                  style={styles.catAdd}
                  onPress={() => setEditing(true)}
                  activeOpacity={0.7}
                >
                  <Ionicons name="add" size={14} color={colors.textMuted} />
                  <Text style={styles.catAddText}>Añadir</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Card Detalle: filas con ícono */}
            {(() => {
              const rows: Array<{
                icon: IoniconName;
                label: string;
                value: string | null;
                tag?: string | null;
              }> = [
                {
                  icon: 'calendar-outline',
                  label: 'Creado',
                  value: formatStamp(receipt.created_at),
                },
                {
                  icon: 'wallet-outline',
                  label: 'Plataforma / Billetera',
                  value: receipt.payment_platform,
                },
                {
                  icon: 'card-outline',
                  label: 'Método de pago',
                  value: receipt.payment_method
                    ? paymentMethods.find((m) => m.value === receipt.payment_method)?.label ??
                      receipt.payment_method
                    : null,
                },
                {
                  icon: 'document-text-outline',
                  label: 'Tipo de documento',
                  value: receipt.document_type
                    ? documentTypes.find((d) => d.value === receipt.document_type)?.label ??
                      receipt.document_type
                    : null,
                },
              ];
              const present = rows.filter((r) => r.value != null && r.value !== '');
              if (present.length === 0) {
                return (
                  <Text style={styles.readEmpty}>
                    Sin datos cargados. Tocá el lápiz para completar.
                  </Text>
                );
              }
              return (
                <View style={[styles.cardNoPad, cardTint]}>
                  <Text style={styles.cardHeaderLabel}>Detalle</Text>
                  {present.map((r) => (
                    <View key={r.label} style={styles.detailRow}>
                      <View style={styles.detailIcon}>
                        <Ionicons name={r.icon} size={16} color={colors.textMuted} />
                      </View>
                      <View style={styles.detailBody}>
                        <Text style={styles.detailLabel}>{r.label}</Text>
                        <View style={styles.detailValueRow}>
                          <Text style={styles.detailValue} selectable>
                            {r.value}
                          </Text>
                          {r.tag ? (
                            <View style={styles.aliasTag}>
                              <Ionicons name="pricetag" size={9} color={colors.textMuted} />
                              <Text style={styles.aliasTagText}>{r.tag}</Text>
                            </View>
                          ) : null}
                        </View>
                      </View>
                    </View>
                  ))}
                </View>
              );
            })()}

            {/* Evento: mostrar/cambiar/asignar (sólo eventos abiertos) */}
            {(() => {
              const openEvents = allEvents.filter((e) => e.status === 'open');
              if (!currentEvent && openEvents.length === 0) return null;
              const tint = evTone?.main ?? colors.accent;
              return (
                <TouchableOpacity
                  style={styles.eventAssignRow}
                  onPress={() => setEventModalOpen(true)}
                  activeOpacity={0.7}
                >
                  <Ionicons name="balloon-outline" size={14} color={tint} />
                  <Text style={[styles.eventAssignText, { color: tint }]} numberOfLines={1}>
                    {currentEvent
                      ? `Evento: ${currentEvent.name}${currentEvent.status === 'closed' ? ' (archivado)' : ''}  ·  cambiar`
                      : 'Asignar a un evento'}
                  </Text>
                </TouchableOpacity>
              );
            })()}

            {/* Card Descripción */}
            {receipt.description ? (
              <View style={[styles.card, cardTint]}>
                <View style={styles.sectionLabelRow}>
                  <Ionicons name="document-text-outline" size={12} color={colors.textMuted} />
                  <Text style={styles.sectionLabel}>Descripción</Text>
                </View>
                <Text style={styles.descriptionText} selectable>
                  {receipt.description}
                </Text>
              </View>
            ) : null}
          </>
        ) : (
          <>
        {/* ---- Modo edición: misma card redondeada del lenguaje nuevo ---- */}
        <View style={styles.formCard}>
        <Text style={[styles.label, { marginTop: 0 }]}>Tipo de operación</Text>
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
        {renderAliasRow(counterpartyName, aliasResolver, setAliasModal)}

        <Text style={styles.label}>Plataforma / billetera</Text>
        <TextInput
          style={styles.input}
          value={paymentPlatform}
          onChangeText={setPaymentPlatform}
          placeholder="mercadopago, modo, galicia…"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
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
        </View>
          </>
        )}

        {/* Más datos (read-only): campos estructurados que la IA extrae y
            normalmente no se muestran, + el extra_data libre. Todo en un solo
            desplegable para no tener dos secciones de "datos extra". */}
        {(() => {
          const fields: Array<[string, string | null]> = [
            ['CUIT/CUIL', receipt.counterparty_cuit],
            ['CBU/CVU', receipt.counterparty_cbu],
            ['Banco', receipt.counterparty_bank],
            ['Cuenta', receipt.counterparty_account],
            ['Dirección', receipt.counterparty_address],
            ['Teléfono', receipt.counterparty_phone],
            ['Email', receipt.counterparty_email],
            ['Nº comprobante', receipt.receipt_number],
            ['Código de referencia', receipt.reference_code],
            ['Monto USD', receipt.amount_usd != null ? formatMoney(receipt.amount_usd, { currency: 'USD' }) : null],
            ['Tipo de cambio', receipt.exchange_rate != null ? String(receipt.exchange_rate) : null],
            ['Moneda', receipt.currency],
          ];
          const present = fields.filter(([, v]) => v != null && v !== '');
          const extraEntries = receipt.extra_data ? Object.entries(receipt.extra_data) : [];
          if (present.length === 0 && extraEntries.length === 0) return null;
          return (
            <View style={{ marginTop: 20 }}>
              <CollapsibleSection title="Más datos">
                {present.map(([k, v]) => (
                  <View key={k} style={styles.extraRow}>
                    <Text style={styles.extraKey}>{k}</Text>
                    <Text style={styles.extraValue} selectable>{v}</Text>
                  </View>
                ))}
                {extraEntries.length > 0 && (
                  <>
                    {present.length > 0 && <Text style={styles.extraSubheader}>Datos extra (IA)</Text>}
                    {extraEntries.map(([k, v]) => (
                      <View key={k} style={styles.extraRow}>
                        <Text style={styles.extraKey}>{formatExtraKey(k)}</Text>
                        <Text style={styles.extraValue} selectable>
                          {formatExtraValue(v)}
                        </Text>
                      </View>
                    ))}
                  </>
                )}
              </CollapsibleSection>
            </View>
          );
        })()}

        {/* Procesamiento IA: modelo, tokens, costo y cómo viajó la imagen.
            Sección propia (no va en "Más datos"). Sólo si hubo extracción. */}
        {(receipt.ai_model || receipt.ai_input_tokens != null) && (
          <View style={{ marginTop: 12 }}>
            <CollapsibleSection title="Procesamiento IA">
              {([
                ['Modelo', receipt.ai_model],
                [
                  'Tokens',
                  receipt.ai_input_tokens != null && receipt.ai_output_tokens != null
                    ? `${receipt.ai_input_tokens.toLocaleString('es-AR')} entrada · ${receipt.ai_output_tokens.toLocaleString('es-AR')} salida`
                    : null,
                ],
                [
                  'Costo estimado',
                  receipt.ai_cost_usd != null ? `US$ ${receipt.ai_cost_usd.toFixed(4)}` : null,
                ],
                [
                  'Imagen enviada',
                  receipt.ai_image_width != null ? `redimensionada a ${receipt.ai_image_width}px de ancho` : null,
                ],
              ] as Array<[string, string | null]>)
                .filter(([, v]) => v != null)
                .map(([k, v]) => (
                  <View key={k} style={styles.extraRow}>
                    <Text style={styles.extraKey}>{k}</Text>
                    <Text style={styles.extraValue} selectable>{v}</Text>
                  </View>
                ))}
            </CollapsibleSection>
          </View>
        )}

        {/* Actions */}
        <View style={styles.actions}>
          {editing && (
            <TouchableOpacity
              style={[styles.btn, styles.btnPrimary, saving && styles.btnDisabled]}
              onPress={handleSave}
              disabled={saving}
              activeOpacity={0.75}
            >
              <Text style={styles.btnPrimaryText}>Guardar cambios</Text>
            </TouchableOpacity>
          )}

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
      </KeyboardAvoidingView>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  kavWrapper: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  scroll: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  captureBanner: {
    backgroundColor: colors.statusPendingBg,
    borderWidth: 1,
    borderColor: colors.statusPendingText,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 16,
  },
  captureBannerText: {
    fontSize: 13,
    color: colors.statusPendingText,
    lineHeight: 18,
  },
  content: {
    padding: 16,
    paddingTop: 12,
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
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.bg,
  },
  topNavGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 40,
  },
  topNavBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topNavCount: {
    minWidth: 56,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingRight: 4,
  },
  editFab: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editFabActive: {
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  heroCard: {
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 22,
    padding: 18,
    marginBottom: 14,
  },
  heroChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroChipsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  heroChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  heroChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  heroAmount: {
    fontSize: 34,
    fontWeight: '700',
    letterSpacing: -0.5,
    marginTop: 14,
    fontVariant: ['tabular-nums'],
  },
  heroDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginTop: 16,
    marginBottom: 12,
  },
  heroMetaCol: {
    gap: 2,
  },
  heroMetaLabel: {
    fontSize: 11,
    color: colors.textMuted,
  },
  heroMetaValue: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  card: {
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 22,
    padding: 16,
    marginBottom: 14,
  },
  cardNoPad: {
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 22,
    overflow: 'hidden',
    marginBottom: 14,
  },
  cardHeaderLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  sectionBlock: {
    marginBottom: 14,
  },
  sectionLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  catChip: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  catChipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  catAdd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  catAddText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  detailIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.bgInput,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  detailBody: {
    flex: 1,
    gap: 2,
  },
  detailLabel: {
    fontSize: 11,
    color: colors.textMuted,
  },
  detailValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  detailValue: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  aliasTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.bgInput,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  aliasTagText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
  },
  descriptionText: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.text,
    marginTop: 2,
  },
  eventAssignRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    marginBottom: 14,
    alignSelf: 'flex-start',
  },
  eventAssignText: {
    fontSize: 12,
    color: colors.accent,
    fontWeight: '600',
  },
  readEmpty: {
    fontSize: 14,
    color: colors.textMuted,
    fontStyle: 'italic',
    marginTop: 8,
  },
  receiptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  receiptHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  receiptIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.bgInput,
    alignItems: 'center',
    justifyContent: 'center',
  },
  receiptTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  receiptSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  receiptSub: {
    fontSize: 11,
    color: colors.textMuted,
  },
  expandPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.bgInput,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  expandPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  previewClip: {
    height: 176,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  previewBadge: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(20,22,31,0.8)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  formCard: {
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 22,
    padding: 16,
    marginBottom: 4,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 6,
    marginTop: 16,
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
  extraBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: colors.bgElevated,
    paddingVertical: 4,
    paddingHorizontal: 12,
  },
  // "Más datos": label a la izquierda, valor a la derecha (diseño).
  extraRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  extraKey: {
    fontSize: 13,
    color: colors.textMuted,
    flexShrink: 0,
  },
  extraValue: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    textAlign: 'right',
    flex: 1,
    fontVariant: ['tabular-nums'],
  },
  extraSubheader: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: 12,
    marginBottom: 4,
  },
  pickerWrapper: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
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
  // Alias row + modal
  aliasRow: {
    marginTop: 6,
    paddingVertical: 4,
    alignSelf: 'flex-start',
  },
  aliasRowText: {
    fontSize: 12,
    color: colors.accent,
    fontWeight: '600',
  },
  aliasBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  aliasBox: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.bgElevated,
    borderRadius: 14,
    padding: 20,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  aliasTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
  },
  aliasSubtitle: {
    fontSize: 13,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  aliasList: {
    maxHeight: 220,
  },
  aliasEmpty: {
    fontSize: 13,
    color: colors.textMuted,
    paddingVertical: 8,
  },
  aliasItem: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  aliasItemActive: {
    backgroundColor: colors.bgInput,
  },
  aliasItemText: {
    fontSize: 15,
    color: colors.text,
    fontWeight: '600',
  },
  aliasItemSubtext: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 2,
  },
  aliasDivider: {
    fontSize: 11,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    textAlign: 'center',
    marginTop: 4,
  },
  aliasActions: {
    flexDirection: 'row',
    gap: 8,
  },
});
