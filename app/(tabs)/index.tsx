import {
  Text,
  View,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Modal,
  Pressable,
} from 'react-native';
import { colors } from '../../lib/theme';
import { alert } from '../../lib/dialog';
import { useState, useCallback, useRef } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import CaptureModal from '../../components/CaptureModal';
import ReceiptCard from '../../components/ReceiptCard';
import { useHideAmounts } from '../../lib/hideAmounts';
import { Ionicons } from '@expo/vector-icons';
import {
  getDashboardStats,
  listReceipts,
  clearAllReceipts,
  type DashboardStats,
} from '../../lib/receipts';
import type { Receipt } from '../../lib/types';
import { setReceiptNavIds } from '../../lib/receiptNav';
import {
  listEvents,
  createEvent,
  updateEvent,
  activateEvent,
  deactivateEvent,
  closeEvent,
  reopenEvent,
  type Event,
} from '../../lib/eventsRepo';
import { TextInput } from 'react-native';
import { formatMoney } from '../../lib/format';
import { getVersion } from '../../lib/dataVersion';
import { EVENT_COLORS, eventTone } from '../../lib/eventColors';

export default function DashboardScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [lastReceipts, setLastReceipts] = useState<Receipt[]>([]);
  const { hidden, toggle } = useHideAmounts();
  const [refreshing, setRefreshing] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [capturePickedUris, setCapturePickedUris] = useState<string[] | null>(null);

  // Eventos: abiertos (chips, el activo resaltado) + archivados (modal).
  const [openEvents, setOpenEvents] = useState<Event[]>([]);
  const [closedEvents, setClosedEvents] = useState<Event[]>([]);
  // Modal de formulario: crear (editingEvent null) o editar (con el evento).
  const [eventFormOpen, setEventFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  const [eventName, setEventName] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [eventColor, setEventColor] = useState<string>(EVENT_COLORS[0]);
  const [archivedOpen, setArchivedOpen] = useState(false);

  // Sólo refetchea al focus si los comprobantes cambiaron desde la última carga.
  const lastLoadedRef = useRef<number | null>(null);

  const loadData = useCallback(async () => {
    const version = getVersion('receipts');
    const [s, recent, open, closed] = await Promise.all([
      getDashboardStats().catch(() => ({ total: 0, confirmed: 0, pending: 0, allTimeTotal: 0 })),
      listReceipts({ limit: 5 }).catch(() => [] as Receipt[]),
      listEvents('open').catch(() => [] as Event[]),
      listEvents('closed').catch(() => [] as Event[]),
    ]);
    setStats(s);
    setLastReceipts(recent);
    setOpenEvents(open);
    setClosedEvents(closed);
    lastLoadedRef.current = version;
  }, []);

  function openEventForm(event: Event | null) {
    setEditingEvent(event);
    setEventName(event?.name ?? '');
    setEventDescription(event?.description ?? '');
    setEventColor(event?.color ?? EVENT_COLORS[0]);
    setEventFormOpen(true);
  }

  async function handleSaveEvent() {
    const name = eventName.trim();
    if (!name) return;
    try {
      if (editingEvent) {
        await updateEvent(editingEvent.id, {
          name,
          description: eventDescription,
          color: eventColor,
        });
      } else {
        const e = await createEvent(name, eventDescription, eventColor);
        await activateEvent(e.id); // el evento recién creado arranca activo
      }
      setEventFormOpen(false);
      setEditingEvent(null);
      await loadData();
    } catch (err) {
      alert('Error', (err as Error).message);
    }
  }

  async function handleToggleActive(e: Event) {
    if (e.is_active) await deactivateEvent(e.id);
    else await activateEvent(e.id);
    await loadData();
  }

  /** ISO → DD-MM-YYYY local para las fechas de eventos. */
  function fmtEventDate(iso: string | null): string {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso.slice(0, 10);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
  }

  // Long-press: descripción + fechas del evento + acciones.
  function handleEventLongPress(e: Event) {
    const lines = [
      e.description || 'Sin descripción.',
      '',
      `Creado: ${fmtEventDate(e.created_at)}`,
      ...(e.closed_at ? [`Cerrado: ${fmtEventDate(e.closed_at)}`] : []),
    ];
    alert(e.name, lines.join('\n'), [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Editar', onPress: () => openEventForm(e) },
      {
        text: 'Cerrar (archivar)',
        style: 'destructive',
        onPress: async () => {
          await closeEvent(e.id);
          await loadData();
        },
      },
    ]);
  }

  useFocusEffect(
    useCallback(() => {
      if (lastLoadedRef.current === getVersion('receipts')) return;
      loadData();
    }, [loadData]),
  );

  async function handleRefresh() {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  }

  function go(path: '/receipt/new') {
    setAddOpen(false);
    setTimeout(() => router.push(path as never), 50);
  }

  async function pickFromCamera() {
    setAddOpen(false);
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (perm.status !== 'granted') {
      alert('Permiso denegado', 'Para tomar fotos necesitás autorizar el acceso a la cámara.');
      return;
    }
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (!r.canceled) setCapturePickedUris([r.assets[0].uri]);
  }

  async function pickFromLibrary() {
    setAddOpen(false);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.status !== 'granted') {
      alert('Permiso denegado', 'Para elegir imágenes necesitás autorizar el acceso a la galería.');
      return;
    }
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.8,
      allowsMultipleSelection: true,
      selectionLimit: 10,
    });
    if (!r.canceled && r.assets.length > 0) {
      setCapturePickedUris(r.assets.map((a) => a.uri));
    }
  }

  function handleClearAll() {
    alert(
      'Limpiar todo',
      '¿Seguro que querés borrar todos los comprobantes? Esta acción no se puede deshacer.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Borrar todo',
          style: 'destructive',
          onPress: async () => {
            await clearAllReceipts();
            await loadData();
          },
        },
      ],
    );
  }

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[styles.container, { paddingTop: insets.top + 12 }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
    >
      <Text style={styles.title}>Comprobantes</Text>

      <TouchableOpacity
        style={styles.primaryAdd}
        onPress={() => setAddOpen(true)}
        activeOpacity={0.85}
      >
        <Text style={styles.primaryAddText}>＋  Agregar comprobante</Text>
      </TouchableOpacity>

      {/* Eventos: el activo pre-marca el checkbox al cargar comprobantes */}
      <View style={{ marginBottom: 20 }}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Eventos</Text>
          {closedEvents.length > 0 && (
            <TouchableOpacity onPress={() => setArchivedOpen(true)} activeOpacity={0.7}>
              <Text style={styles.sectionLink}>Archivados ({closedEvents.length})</Text>
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.eventChipsRow}>
          {openEvents.map((e) => {
            const tone = eventTone(e.color);
            return (
              <TouchableOpacity
                key={e.id}
                style={[
                  styles.eventChip,
                  !!e.is_active && { backgroundColor: tone.bg, borderColor: tone.main },
                ]}
                onPress={() => handleToggleActive(e)}
                onLongPress={() => handleEventLongPress(e)}
                activeOpacity={0.75}
              >
                <Text
                  style={[styles.eventChipText, !!e.is_active && { color: tone.main }]}
                  numberOfLines={1}
                >
                  <Text style={{ color: tone.main }}>● </Text>
                  {e.name}
                </Text>
              </TouchableOpacity>
            );
          })}
          <TouchableOpacity
            style={styles.eventAdd}
            onPress={() => openEventForm(null)}
            activeOpacity={0.7}
          >
            <Ionicons name="add" size={14} color={colors.textMuted} />
            <Text style={styles.eventAddText}>Nuevo</Text>
          </TouchableOpacity>
        </View>
      </View>

      {stats === null ? (
        <ActivityIndicator size="large" color={colors.accent} />
      ) : (
        <>
          <View style={styles.grid}>
            {/* El balance es EL dato del dashboard: primero y más grande.
                El ojo togglea "ocultar montos" en toda la app (acceso rápido
                al mismo switch de Ajustes → Privacidad). */}
            <View style={[styles.card, styles.cardWide]}>
              <View style={styles.balanceHeader}>
                <Text style={styles.cardLabel}>Balance total</Text>
                <TouchableOpacity
                  onPress={toggle}
                  activeOpacity={0.7}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Ionicons
                    name={hidden ? 'eye-off-outline' : 'eye-outline'}
                    size={18}
                    color={colors.textMuted}
                  />
                </TouchableOpacity>
              </View>
              <Text
                style={[
                  styles.cardValue,
                  styles.cardValueHero,
                  { color: stats.allTimeTotal >= 0 ? colors.success : colors.danger },
                ]}
              >
                {formatMoney(stats.allTimeTotal, { signed: true, hidden })}
              </Text>
            </View>
            <StatCard label="Total" value={String(stats.total)} />
            <StatCard
              label="Pendientes"
              value={String(stats.pending)}
              color={stats.pending > 0 ? colors.statusPendingText : colors.textMuted}
              onPress={() => router.push('/pending')}
            />
          </View>

          {/* Últimos comprobantes ingresados (por fecha de carga), compactos */}
          {lastReceipts.length > 0 && (
            <View style={styles.section}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionTitle}>Últimos comprobantes</Text>
                <TouchableOpacity onPress={() => router.push('/history')} activeOpacity={0.7}>
                  <Text style={styles.sectionLink}>Ver todos</Text>
                </TouchableOpacity>
              </View>
              {lastReceipts.map((r) => (
                <ReceiptCard
                  key={r.id}
                  receipt={r}
                  variant="compact"
                  onPress={() => {
                    setReceiptNavIds(lastReceipts.map((x) => x.id));
                    router.push(`/receipt/${r.id}`);
                  }}
                />
              ))}
            </View>
          )}

          {__DEV__ && (
            <TouchableOpacity style={styles.clearBtn} onPress={handleClearAll} activeOpacity={0.75}>
              <Text style={styles.clearBtnText}>🗑 Limpiar todo (debug)</Text>
            </TouchableOpacity>
          )}
        </>
      )}

      <CaptureModal
        visible={!!capturePickedUris && capturePickedUris.length > 0}
        pickedUris={capturePickedUris}
        onClose={() => setCapturePickedUris(null)}
        onSuccess={() => { setCapturePickedUris(null); loadData(); }}
      />

      {/* Crear / editar evento */}
      <Modal
        visible={eventFormOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setEventFormOpen(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setEventFormOpen(false)}>
          <Pressable style={styles.eventModalBox} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.sheetTitle}>
              {editingEvent ? 'Editar evento' : 'Nuevo evento'}
            </Text>
            <TextInput
              style={styles.eventInput}
              value={eventName}
              onChangeText={setEventName}
              placeholder="Ej: Cumple Fran, Salida parque…"
              placeholderTextColor={colors.textMuted}
              autoFocus
            />
            <TextInput
              style={[styles.eventInput, styles.eventInputMultiline]}
              value={eventDescription}
              onChangeText={setEventDescription}
              placeholder="Descripción breve (opcional)"
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={2}
              textAlignVertical="top"
            />
            <View style={styles.colorRow}>
              {EVENT_COLORS.map((c) => (
                <TouchableOpacity
                  key={c}
                  style={[
                    styles.colorSwatch,
                    { backgroundColor: c },
                    eventColor === c && styles.colorSwatchActive,
                  ]}
                  onPress={() => setEventColor(c)}
                  activeOpacity={0.8}
                />
              ))}
            </View>
            <TouchableOpacity
              style={[styles.sheetBtn, !eventName.trim() && { opacity: 0.5 }]}
              onPress={handleSaveEvent}
              disabled={!eventName.trim()}
              activeOpacity={0.8}
            >
              <Text style={styles.sheetBtnText}>
                {editingEvent ? 'Guardar cambios' : 'Crear y activar'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetCancel} onPress={() => setEventFormOpen(false)}>
              <Text style={styles.sheetCancelText}>Cancelar</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Eventos archivados */}
      <Modal
        visible={archivedOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setArchivedOpen(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setArchivedOpen(false)}>
          <Pressable style={styles.eventModalBox} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.sheetTitle}>Eventos archivados</Text>
            {closedEvents.map((e) => (
              <View key={e.id} style={styles.archivedRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.archivedName} numberOfLines={1}>{e.name}</Text>
                  <Text style={styles.archivedDates}>
                    {fmtEventDate(e.created_at)} → {fmtEventDate(e.closed_at)}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={async () => {
                    await reopenEvent(e.id);
                    await loadData();
                    setArchivedOpen(false);
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={styles.sectionLink}>Reabrir</Text>
                </TouchableOpacity>
              </View>
            ))}
            <TouchableOpacity style={styles.sheetCancel} onPress={() => setArchivedOpen(false)}>
              <Text style={styles.sheetCancelText}>Cerrar</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Add sheet */}
      <Modal
        visible={addOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAddOpen(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setAddOpen(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.sheetTitle}>¿Cómo querés agregar el comprobante?</Text>
            <TouchableOpacity style={styles.sheetBtn} onPress={pickFromCamera} activeOpacity={0.8}>
              <Text style={styles.sheetBtnText}>📷  Tomar foto</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetBtn} onPress={pickFromLibrary} activeOpacity={0.8}>
              <Text style={styles.sheetBtnText}>🖼  Elegir de galería</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.sheetBtn, styles.sheetBtnSecondary]} onPress={() => go('/receipt/new')} activeOpacity={0.8}>
              <Text style={[styles.sheetBtnText, styles.sheetBtnTextSecondary]}>✏️  Cargar manualmente</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetCancel} onPress={() => setAddOpen(false)} activeOpacity={0.8}>
              <Text style={styles.sheetCancelText}>Cancelar</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </ScrollView>
  );
}

function StatCard({
  label,
  value,
  color = colors.text,
  wide = false,
  onPress,
}: {
  label: string;
  value: string;
  color?: string;
  wide?: boolean;
  onPress?: () => void;
}) {
  const widthStyle = wide ? styles.cardWide : styles.cardHalf;
  const inner = (
    <>
      <Text style={styles.cardLabel}>{label}</Text>
      <Text style={[styles.cardValue, wide && styles.cardValueHero, { color }]}>{value}</Text>
    </>
  );
  if (onPress) {
    return (
      <TouchableOpacity
        style={[styles.card, widthStyle]}
        onPress={onPress}
        activeOpacity={0.75}
      >
        {inner}
      </TouchableOpacity>
    );
  }
  return <View style={[styles.card, widthStyle]}>{inner}</View>;
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  container: {
    paddingTop: 20,
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 16,
    color: colors.text,
  },
  primaryAdd: {
    backgroundColor: colors.accent,
    paddingVertical: 18,
    borderRadius: 14,
    alignItems: 'center',
    marginBottom: 24,
  },
  primaryAddText: {
    color: colors.accentText,
    fontSize: 17,
    fontWeight: '700',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 12,
  },
  card: {
    backgroundColor: colors.bgElevated,
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardHalf: {
    width: '48.5%',
  },
  cardWide: {
    width: '100%',
  },
  cardLabel: {
    fontSize: 13,
    color: colors.textMuted,
    marginBottom: 4,
  },
  cardValue: {
    fontSize: 24,
    fontWeight: '700',
  },
  cardValueHero: {
    fontSize: 32,
    letterSpacing: -0.5,
  },
  section: {
    marginTop: 28,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  sectionLink: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.accent,
  },
  balanceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  // Eventos
  eventChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  eventChip: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
    backgroundColor: colors.bgInput,
    borderWidth: 1,
    borderColor: colors.border,
    maxWidth: 200,
  },
  eventChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
  colorRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingVertical: 4,
    justifyContent: 'center',
  },
  colorSwatch: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  colorSwatchActive: {
    borderColor: colors.text,
  },
  eventAdd: {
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
  eventAddText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
  eventModalBox: {
    marginHorizontal: 24,
    marginTop: 'auto',
    marginBottom: 'auto',
    backgroundColor: colors.bgElevated,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
    gap: 10,
  },
  eventInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.bgInput,
  },
  eventInputMultiline: {
    height: 64,
    textAlignVertical: 'top',
  },
  archivedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  archivedName: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  archivedDates: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 1,
  },
  clearBtn: {
    marginTop: 40,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#2a1010',
    borderWidth: 1,
    borderColor: colors.danger,
  },
  clearBtnText: {
    color: colors.danger,
    fontWeight: '600',
    fontSize: 14,
  },
  // Add sheet
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.bgElevated,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 20,
    paddingBottom: 32,
    gap: 10,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.border,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 8,
    textAlign: 'center',
  },
  sheetBtn: {
    backgroundColor: colors.accent,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  sheetBtnSecondary: {
    backgroundColor: colors.bgInput,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sheetBtnText: {
    color: colors.accentText,
    fontSize: 15,
    fontWeight: '600',
  },
  sheetBtnTextSecondary: {
    color: colors.text,
  },
  sheetCancel: {
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 4,
  },
  sheetCancelText: {
    color: colors.textMuted,
    fontSize: 14,
  },
});
