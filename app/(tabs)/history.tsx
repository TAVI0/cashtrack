import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  TextInput,
  ScrollView,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../../lib/theme';
import { formatMoney } from '../../lib/format';
import { useHideAmounts } from '../../lib/hideAmounts';
import { listReceipts, listPending, listAllUsedTags } from '../../lib/receipts';
import { getVersions, versionsEqual, type DataVersions } from '../../lib/dataVersion';
import ReceiptCard from '../../components/ReceiptCard';
import { setReceiptNavIds } from '../../lib/receiptNav';
import type { Receipt, Status } from '../../lib/types';

type Filter = 'all' | Status;
type DateFilter = 'all' | 'this-month' | 'last-month' | 'last-30';
type SortKey = 'created' | 'occurred';
type SortDir = 'desc' | 'asc';

const SORT_KEYS: { key: SortKey; label: string }[] = [
  { key: 'created', label: 'Cargado' },
  { key: 'occurred', label: 'Ocurrido' },
];

function occurredAt(r: Receipt): string {
  const d = r.receipt_date ?? r.created_at.slice(0, 10);
  const t = r.receipt_time ?? '00:00';
  return `${d}T${t}`;
}

function sortReceipts(rows: Receipt[], key: SortKey, dir: SortDir): Receipt[] {
  const mult = dir === 'desc' ? -1 : 1;
  const getter = key === 'created' ? (r: Receipt) => r.created_at : occurredAt;
  return [...rows].sort((a, b) => {
    const va = getter(a);
    const vb = getter(b);
    if (va < vb) return -1 * mult;
    if (va > vb) return 1 * mult;
    return 0;
  });
}

// Fila de la lista: separador de día o comprobante.
type ListRow =
  | {
      type: 'header';
      key: string;
      day: string;
      label: string;
      net: number | null;
      collapsed: boolean;
      count: number;
    }
  | { type: 'receipt'; key: string; receipt: Receipt };

/**
 * Monto firmado de un comprobante para el neto del día, con la misma
 * convención del balance del Inicio: ingreso/devolucion suma, el resto resta,
 * y los ignorados no cuentan. Devuelve null cuando no aporta al neto.
 */
function signedAmount(r: Receipt): number | null {
  if (r.status === 'ignored' || r.amount === null) return null;
  const isPositive = r.payment_type === 'ingreso' || r.payment_type === 'devolucion';
  return isPositive ? r.amount : -r.amount;
}

/** 'YYYY-MM-DD' → 'DD-MM-YYYY' para el separador. */
function formatDayLabel(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/**
 * Intercala un header por cada día. El día se toma del MISMO campo por el que
 * está ordenada la lista (created_at u occurred), para que los registros de un
 * mismo día queden contiguos y el separador aparezca una sola vez por día.
 */
function withDaySeparators(rows: Receipt[], key: SortKey, collapsedDays: Set<string>): ListRow[] {
  const dayOf = (r: Receipt) =>
    key === 'created' ? r.created_at.slice(0, 10) : (r.receipt_date ?? r.created_at.slice(0, 10));

  // Neto y cantidad por día sobre las filas visibles. Neto null = ningún monto
  // computable ese día (todo ignorado o sin monto) → el header no muestra cifra.
  const netByDay = new Map<string, number | null>();
  const countByDay = new Map<string, number>();
  for (const r of rows) {
    const day = dayOf(r);
    const signed = signedAmount(r);
    const prev = netByDay.get(day) ?? null;
    if (signed !== null) netByDay.set(day, (prev ?? 0) + signed);
    else if (!netByDay.has(day)) netByDay.set(day, null);
    countByDay.set(day, (countByDay.get(day) ?? 0) + 1);
  }

  const out: ListRow[] = [];
  let lastDay: string | null = null;
  for (const r of rows) {
    const day = dayOf(r);
    if (day !== lastDay) {
      out.push({
        type: 'header',
        key: `h-${day}-${out.length}`,
        day,
        label: formatDayLabel(day),
        net: netByDay.get(day) ?? null,
        collapsed: collapsedDays.has(day),
        count: countByDay.get(day) ?? 0,
      });
      lastDay = day;
    }
    // Los comprobantes de un día colapsado no van a la lista (el header queda).
    if (!collapsedDays.has(day)) {
      out.push({ type: 'receipt', key: r.id, receipt: r });
    }
  }
  return out;
}

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Todos' },
  { key: 'pending', label: 'Pendiente' },
  { key: 'confirmed', label: 'Confirmado' },
  { key: 'ignored', label: 'Ignorado' },
];

const DATE_FILTERS: { key: DateFilter; label: string }[] = [
  { key: 'all', label: 'Todo el tiempo' },
  { key: 'this-month', label: 'Este mes' },
  { key: 'last-month', label: 'Mes pasado' },
  { key: 'last-30', label: 'Últimos 30 días' },
];

function getDateRange(df: DateFilter): { from: string; to: string } | null {
  if (df === 'all') return null;
  const now = new Date();
  if (df === 'this-month') {
    const from = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    return { from, to: now.toISOString() };
  }
  if (df === 'last-month') {
    const y = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
    const m = now.getMonth() === 0 ? 12 : now.getMonth();
    const from = `${y}-${String(m).padStart(2, '0')}-01`;
    const to = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    return { from, to };
  }
  if (df === 'last-30') {
    const from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    return { from, to: now.toISOString() };
  }
  return null;
}

export default function HistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { hidden } = useHideAmounts();
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [availableTags, setAvailableTags] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('occurred');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [collapsedDays, setCollapsedDays] = useState<Set<string>>(new Set());
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Versión de datos de la última carga exitosa. Si al recuperar el focus la
  // versión no cambió, no se refetchea nada (cero setState → cero re-render →
  // el scroll queda intacto). El spinner sólo aparece en la PRIMERA carga;
  // los refetch posteriores son silenciosos para no desmontar la FlatList.
  const lastLoadedRef = useRef<DataVersions | null>(null);
  const hasDataRef = useRef(false);

  const load = useCallback(async (isRefresh = false) => {
    // Snapshot ANTES de las queries: si una mutación entra en el medio, el
    // próximo focus detecta el delta y recarga igual.
    const versions = getVersions();
    if (isRefresh) setRefreshing(true);
    else if (!hasDataRef.current) setLoading(true);
    try {
      const [rows, pendings, usedTags] = await Promise.all([
        listReceipts({ limit: 200 }),
        listPending().catch(() => []),
        listAllUsedTags().catch(() => [] as string[]),
      ]);
      setReceipts(rows);
      setPendingCount(pendings.length);
      setAvailableTags(usedTags);
      hasDataRef.current = true;
      lastLoadedRef.current = versions; // sólo en éxito → un fallo reintenta
    } finally {
      if (isRefresh) setRefreshing(false);
      else setLoading(false);
    }
  }, []);

  // Carga al MONTAR (la pestaña se pre-monta con lazy:false en el layout):
  // la primera carga corre en background mientras el usuario está en Inicio.
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (versionsEqual(lastLoadedRef.current, getVersions())) return;
      load();
    }, [load]),
  );

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 200);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [searchQuery]);

  const activeFilterCount =
    (filter !== 'all' ? 1 : 0) + (dateFilter !== 'all' ? 1 : 0) + (selectedTags.size > 0 ? 1 : 0);

  const filtered = receipts.filter((r) => {
    if (filter !== 'all' && r.status !== filter) return false;
    const range = getDateRange(dateFilter);
    if (range) {
      if (r.created_at < range.from || r.created_at >= range.to) return false;
    }
    if (selectedTags.size > 0) {
      const receiptTags = r.tags ?? [];
      if (!receiptTags.some((t) => selectedTags.has(t))) return false;
    }
    if (debouncedSearch.trim()) {
      const q = debouncedSearch.toLowerCase();
      const haystack = [
        r.counterparty_name,
        r.payment_platform,
        r.description,
        ...(r.tags ?? []),
        r.amount !== null ? String(r.amount) : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const toggleDay = useCallback((day: string) => {
    setCollapsedDays((prev) => {
      const next = new Set(prev);
      if (next.has(day)) next.delete(day);
      else next.add(day);
      return next;
    });
  }, []);

  const visible = sortReceipts(filtered, sortKey, sortDir);
  const listRows = withDaySeparators(visible, sortKey, collapsedDays);
  const sortLabel = SORT_KEYS.find((s) => s.key === sortKey)?.label ?? '';
  const dirArrow = sortDir === 'desc' ? '↓' : '↑';

  return (
    <View style={[styles.container, { paddingTop: insets.top + 12 }]}>
      <View style={styles.titleRow}>
        <Text style={styles.title}>Historial</Text>
        {pendingCount > 0 && (
          <TouchableOpacity
            style={styles.pendingBadge}
            onPress={() => router.push('/pending')}
            activeOpacity={0.75}
          >
            <Text style={styles.pendingBadgeIcon}>ⓘ</Text>
            <Text style={styles.pendingBadgeText}>
              {pendingCount} pendiente{pendingCount === 1 ? '' : 's'}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.searchRow}>
        <View style={styles.searchInputWrap}>
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Buscar comprobante…"
            placeholderTextColor={colors.textMuted}
            returnKeyType="search"
            clearButtonMode="never"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity
              style={styles.clearBtn}
              onPress={() => setSearchQuery('')}
              activeOpacity={0.7}
            >
              <Text style={styles.clearBtnText}>✕</Text>
            </TouchableOpacity>
          )}
        </View>

        <TouchableOpacity
          style={[styles.filtersBtn, sortOpen && styles.filtersBtnActive]}
          onPress={() => {
            setSortOpen((v) => !v);
            if (!sortOpen) setFiltersOpen(false);
          }}
          activeOpacity={0.75}
        >
          <Text style={[styles.filtersBtnText, sortOpen && styles.filtersBtnTextActive]}>
            {dirArrow} {sortLabel}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.filtersBtn, (filtersOpen || activeFilterCount > 0) && styles.filtersBtnActive]}
          onPress={() => {
            setFiltersOpen((v) => !v);
            if (!filtersOpen) setSortOpen(false);
          }}
          activeOpacity={0.75}
        >
          <Text style={[styles.filtersBtnText, (filtersOpen || activeFilterCount > 0) && styles.filtersBtnTextActive]}>
            ☰ Filtros{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </Text>
        </TouchableOpacity>
      </View>

      {sortOpen && (
        <View style={styles.filtersPanel}>
          <Text style={styles.filtersGroupLabel}>Ordenar por</Text>
          <View style={styles.chipRow}>
            {SORT_KEYS.map(({ key, label }) => (
              <TouchableOpacity
                key={key}
                style={[styles.chip, sortKey === key && styles.chipActive]}
                onPress={() => setSortKey(key)}
                activeOpacity={0.75}
              >
                <Text style={[styles.chipText, sortKey === key && styles.chipTextActive]}>
                  {label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.filtersGroupLabel}>Dirección</Text>
          <View style={styles.chipRow}>
            <TouchableOpacity
              style={[styles.chip, sortDir === 'desc' && styles.chipActive]}
              onPress={() => setSortDir('desc')}
              activeOpacity={0.75}
            >
              <Text style={[styles.chipText, sortDir === 'desc' && styles.chipTextActive]}>
                ↓ Más nuevo primero
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.chip, sortDir === 'asc' && styles.chipActive]}
              onPress={() => setSortDir('asc')}
              activeOpacity={0.75}
            >
              <Text style={[styles.chipText, sortDir === 'asc' && styles.chipTextActive]}>
                ↑ Más viejo primero
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {filtersOpen && (
        <View style={styles.filtersPanel}>
          <Text style={styles.filtersGroupLabel}>Período</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            {DATE_FILTERS.map(({ key, label }) => (
              <TouchableOpacity
                key={key}
                style={[styles.chip, dateFilter === key && styles.chipActive]}
                onPress={() => setDateFilter(key)}
                activeOpacity={0.75}
              >
                <Text style={[styles.chipText, dateFilter === key && styles.chipTextActive]}>
                  {label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <Text style={styles.filtersGroupLabel}>Estado</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            {FILTERS.map(({ key, label }) => (
              <TouchableOpacity
                key={key}
                style={[styles.chip, filter === key && styles.chipActive]}
                onPress={() => setFilter(key)}
                activeOpacity={0.75}
              >
                <Text style={[styles.chipText, filter === key && styles.chipTextActive]}>
                  {label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {availableTags.length > 0 && (
            <>
              <Text style={styles.filtersGroupLabel}>Etiqueta</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {availableTags.map((tag) => {
                  const isActive = selectedTags.has(tag);
                  return (
                    <TouchableOpacity
                      key={tag}
                      style={[styles.chip, isActive && styles.chipActive]}
                      onPress={() => {
                        setSelectedTags((prev) => {
                          const next = new Set(prev);
                          if (next.has(tag)) next.delete(tag);
                          else next.add(tag);
                          return next;
                        });
                      }}
                      activeOpacity={0.75}
                    >
                      <Text style={[styles.chipText, isActive && styles.chipTextActive]}>
                        {tag}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </>
          )}

          {activeFilterCount > 0 && (
            <TouchableOpacity
              style={styles.clearFiltersBtn}
              onPress={() => {
                setFilter('all');
                setDateFilter('all');
                setSelectedTags(new Set());
              }}
              activeOpacity={0.7}
            >
              <Text style={styles.clearFiltersText}>Limpiar filtros</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {loading ? (
        <ActivityIndicator size="large" color={colors.accent} style={styles.spinner} />
      ) : (
        <FlatList
          data={listRows}
          keyExtractor={(item) => item.key}
          renderItem={({ item }) =>
            item.type === 'header' ? (
              <TouchableOpacity
                style={styles.dayHeader}
                onPress={() => toggleDay(item.day)}
                activeOpacity={0.6}
              >
                <View style={styles.dayLine} />
                <Text style={styles.dayChevron}>{item.collapsed ? '▸' : '▾'}</Text>
                <Text style={styles.dayLabel}>{item.label}</Text>
                {item.collapsed && (
                  <Text style={styles.dayCount}>({item.count})</Text>
                )}
                {item.net !== null && (
                  <Text
                    style={[
                      styles.dayNet,
                      { color: item.net >= 0 ? colors.success : colors.danger },
                    ]}
                  >
                    {formatMoney(item.net, { signed: true, hidden })}
                  </Text>
                )}
                <View style={styles.dayLine} />
              </TouchableOpacity>
            ) : (
              <ReceiptCard
                receipt={item.receipt}
                onPress={() => {
                  // El detalle usa este orden (filtrado + ordenado, incluye
                  // días colapsados) para el swipe anterior/siguiente.
                  setReceiptNavIds(visible.map((r) => r.id));
                  router.push(`/receipt/${item.receipt.id}`);
                }}
              />
            )
          }
          contentContainerStyle={styles.list}
          onRefresh={() => load(true)}
          refreshing={refreshing}
          ListEmptyComponent={
            <Text style={styles.empty}>
              {debouncedSearch || activeFilterCount > 0
                ? 'No hay comprobantes que coincidan con la búsqueda.'
                : 'Todavía no hay comprobantes. Agregá uno desde el Inicio.'}
            </Text>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingTop: 20,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    marginBottom: 12,
  },
  title: {
    fontSize: 22,
    fontWeight: 'bold',
    color: colors.text,
  },
  pendingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.statusPendingBg,
    borderColor: colors.statusPendingText,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  pendingBadgeIcon: {
    color: colors.statusPendingText,
    fontSize: 15,
    fontWeight: '700',
  },
  pendingBadgeText: {
    color: colors.statusPendingText,
    fontSize: 12,
    fontWeight: '600',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    marginBottom: 10,
  },
  searchInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    backgroundColor: colors.bgInput,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.text,
    paddingVertical: 10,
  },
  clearBtn: {
    paddingLeft: 8,
    paddingVertical: 4,
  },
  clearBtnText: {
    fontSize: 14,
    color: colors.textMuted,
    fontWeight: '600',
  },
  filtersBtn: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filtersBtnActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  filtersBtnText: {
    fontSize: 13,
    color: colors.text,
    fontWeight: '600',
  },
  filtersBtnTextActive: {
    color: colors.accentText,
  },
  filtersPanel: {
    backgroundColor: colors.bgElevated,
    marginHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 12,
    paddingHorizontal: 12,
    marginBottom: 10,
    gap: 8,
  },
  filtersGroupLabel: {
    fontSize: 12,
    color: colors.textMuted,
    fontWeight: '600',
    marginTop: 4,
    marginLeft: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 4,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.bgInput,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  chipText: {
    fontSize: 13,
    color: colors.textMuted,
    fontWeight: '500',
  },
  chipTextActive: {
    color: colors.accentText,
  },
  clearFiltersBtn: {
    alignSelf: 'flex-end',
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  clearFiltersText: {
    fontSize: 12,
    color: colors.textMuted,
    textDecorationLine: 'underline',
  },
  list: {
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 16,
    marginBottom: 8,
  },
  dayLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border,
  },
  dayLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.5,
  },
  dayNet: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  dayChevron: {
    fontSize: 11,
    color: colors.textMuted,
  },
  dayCount: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
  },
  spinner: {
    marginTop: 40,
  },
  empty: {
    textAlign: 'center',
    color: colors.textMuted,
    marginTop: 40,
    paddingHorizontal: 24,
    fontSize: 15,
    lineHeight: 22,
  },
});
