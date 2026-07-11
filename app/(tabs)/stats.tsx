import { useState, useCallback, useEffect, useMemo, useRef, type ComponentProps } from 'react';
import {
  View,
  Text,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  getSpendByTag,
  listAllUsedTags,
  listAvailableMonths,
  getMonthlyTrend,
  listReceipts,
  type SpendBreakdown,
  type MonthTrend,
} from '../../lib/receipts';
import { listBudgets, type Budget } from '../../lib/budgetsRepo';
import { getVersions, versionsEqual, type DataVersions } from '../../lib/dataVersion';
import { useHideAmounts } from '../../lib/hideAmounts';
import { colors, chartPalette, chartResidualColor } from '../../lib/theme';
import { formatMoney } from '../../lib/format';
import PieChart, { type PieSlice } from '../../components/PieChart';
import ReceiptCard from '../../components/ReceiptCard';
import { setReceiptNavIds } from '../../lib/receiptNav';
import { useAliasResolver } from '../../lib/useAliasResolver';
import { listEvents, type Event } from '../../lib/eventsRepo';
import { eventTone } from '../../lib/eventColors';
import type { Receipt } from '../../lib/types';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const ES_MONTHS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

function monthLabel(yyyyMm: string): string {
  const [year, month] = yyyyMm.split('-');
  const m = parseInt(month, 10) - 1;
  return `${ES_MONTHS[m] ?? month} ${year}`;
}

export default function StatsScreen() {
  const { hidden } = useHideAmounts();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [usedTags, setUsedTags] = useState<string[]>([]);
  const [availableMonths, setAvailableMonths] = useState<string[]>([]);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [breakdown, setBreakdown] = useState<SpendBreakdown | null>(null);
  const [monthlyTrend, setMonthlyTrend] = useState<MonthTrend[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [monthSpendByTag, setMonthSpendByTag] = useState<Record<string, number>>({});
  const [allReceipts, setAllReceipts] = useState<Receipt[]>([]);
  const [events, setEvents] = useState<Event[]>([]);
  const [expandedDest, setExpandedDest] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const resolveAlias = useAliasResolver();

  // Recarga al recuperar el focus SOLO si los datos cambiaron desde la última
  // carga (versión bumpeada por alguna mutación). Sin cambios → cero setState.
  const lastLoadedRef = useRef<DataVersions | null>(null);
  useFocusEffect(
    useCallback(() => {
      const v = getVersions();
      if (versionsEqual(lastLoadedRef.current, v)) return;
      lastLoadedRef.current = v;
      setReloadToken((t) => t + 1);
    }, []),
  );

  // Overview data independent of the tag/month selection: tag list, month list,
  // monthly trend, budgets, and current-month spend per tag (for budget bars).
  useEffect(() => {
    let active = true;
    Promise.all([
      listAllUsedTags(),
      listAvailableMonths(),
      getMonthlyTrend(6),
      listBudgets(),
      getSpendByTag(null, currentMonth()),
      listReceipts({ limit: 500 }),
      listEvents(),
    ])
      .then(([tags, months, trend, bdg, monthBreakdown, receipts, evts]) => {
        setEvents(evts);
        if (!active) return;
        setUsedTags(tags);
        setAvailableMonths(months);
        setMonthlyTrend(trend);
        setBudgets(bdg);
        setAllReceipts(receipts);
        const map: Record<string, number> = {};
        for (const s of monthBreakdown.slices) map[s.label.toLowerCase()] = s.total;
        setMonthSpendByTag(map);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [reloadToken]);

  // Breakdown reacts to the selected tag, month (and focus).
  const hasBreakdownRef = useRef(false);
  useEffect(() => {
    let active = true;
    // Spinner sólo cuando no hay nada para mostrar (primera carga); los
    // refetch por datos cambiados o cambio de filtro son silenciosos.
    if (!hasBreakdownRef.current) setLoading(true);
    getSpendByTag(selectedTag, selectedMonth ?? undefined)
      .then((b) => {
        if (!active) return;
        setBreakdown(b);
        hasBreakdownRef.current = true;
      })
      .catch(() => null)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedTag, selectedMonth, reloadToken]);

  // Build coloured pie slices (residual bucket always uses the grey token).
  const pieData: PieSlice[] = [];
  if (breakdown) {
    let paletteIdx = 0;
    for (const slice of breakdown.slices) {
      pieData.push({
        label: slice.label,
        value: slice.total,
        color: slice.residual
          ? chartResidualColor
          : chartPalette[paletteIdx++ % chartPalette.length],
      });
    }
  }

  const hasSpend = !!breakdown && breakdown.totalSpend > 0;

  /**
   * Comprobantes de GASTO de un destinatario (drill-down de "Principales
   * destinatarios"), con la misma semántica que la agregación: no ignorados,
   * sin ingresos/devoluciones, período por fecha de operación, etiqueta del
   * filtro, y destino resuelto por alias (alias_names) con fallback a la
   * columna y al nombre crudo.
   */
  function destinationReceipts(label: string): Receipt[] {
    const key = label.trim().toLowerCase();
    const norm = (s: string) => s.trim().toLowerCase();
    const tagNorm = selectedTag ? norm(selectedTag) : null;
    return allReceipts
      .filter((r) => {
        if (r.status === 'ignored') return false;
        if (r.payment_type === 'ingreso' || r.payment_type === 'devolucion') return false;
        const occurred = r.receipt_date || r.created_at;
        if (selectedMonth && occurred.slice(0, 7) !== selectedMonth) return false;
        if (tagNorm && !(r.tags ?? []).some((t) => norm(t) === tagNorm)) return false;
        const dest = (
          resolveAlias(r.counterparty_name) ??
          r.counterparty_alias ??
          r.counterparty_name
        )?.trim();
        return !!dest && dest.toLowerCase() === key;
      })
      .sort((a, b) => {
        const oa = a.receipt_date || a.created_at;
        const ob = b.receipt_date || b.created_at;
        return oa < ob ? 1 : oa > ob ? -1 : 0;
      });
  }

  // Chips de etiqueta ordenadas de más a menos usadas DENTRO del período
  // seleccionado (misma semántica de fecha de operación que los agregados).
  // Cambiar el período reordena las chips.
  const orderedTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of allReceipts) {
      if (r.status === 'ignored') continue;
      const occurred = r.receipt_date || r.created_at;
      if (selectedMonth && occurred.slice(0, 7) !== selectedMonth) continue;
      for (const t of r.tags ?? []) {
        const k = t.trim().toLowerCase();
        if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    }
    return [...usedTags].sort(
      (a, b) => (counts.get(b.toLowerCase()) ?? 0) - (counts.get(a.toLowerCase()) ?? 0),
    );
  }, [usedTags, allReceipts, selectedMonth]);

  // Comprobantes que matchean el filtro actual, con la MISMA semántica que
  // aggregateSpendByTag: no ignorados, mes por fecha de OPERACIÓN
  // (receipt_date, con created_at de fallback) y etiqueta case-insensitive.
  // Así la lista coincide con los números del resumen.
  const filteredReceipts = useMemo(() => {
    if (selectedTag === null && selectedMonth === null) return [];
    const norm = (s: string) => s.trim().toLowerCase();
    const tagNorm = selectedTag ? norm(selectedTag) : null;
    return allReceipts
      .filter((r) => {
        if (r.status === 'ignored') return false;
        const occurred = r.receipt_date || r.created_at;
        if (selectedMonth && occurred.slice(0, 7) !== selectedMonth) return false;
        if (tagNorm && !(r.tags ?? []).some((t) => norm(t) === tagNorm)) return false;
        return true;
      })
      .sort((a, b) => {
        const oa = a.receipt_date || a.created_at;
        const ob = b.receipt_date || b.created_at;
        return oa < ob ? 1 : oa > ob ? -1 : 0;
      });
  }, [allReceipts, selectedTag, selectedMonth]);

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      {/* Fixed header — stays put while content scrolls */}
      <View style={[styles.header, { paddingTop: insets.top + 12, backgroundColor: colors.bg }]}>
        <Text style={styles.screenTitle}>Estadísticas</Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
      >
        {/* Tag selector */}
        <SectionLabel icon="pricetag-outline" text="Filtrar por etiqueta" />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          <TagChip
            label="Todas"
            active={selectedTag === null}
            onPress={() => setSelectedTag(null)}
          />
          {orderedTags.map((tag) => (
            <TagChip
              key={tag}
              label={tag}
              active={selectedTag === tag}
              onPress={() => setSelectedTag(tag)}
            />
          ))}
        </ScrollView>

        {/* Month selector */}
        {availableMonths.length > 0 && (
          <>
            <SectionLabel icon="calendar-outline" text="Período" />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
            >
              <TagChip
                label="Todos"
                active={selectedMonth === null}
                onPress={() => setSelectedMonth(null)}
              />
              {availableMonths.map((m) => (
                <TagChip
                  key={m}
                  label={monthLabel(m)}
                  active={selectedMonth === m}
                  onPress={() => setSelectedMonth(m)}
                />
              ))}
            </ScrollView>
          </>
        )}

        {loading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={colors.accent} />
          </View>
        ) : !hasSpend ? (
          <Text style={styles.empty}>
            {selectedTag
              ? `Sin gastos registrados para «${selectedTag}».`
              : 'Sin gastos registrados todavía.'}
          </Text>
        ) : (
          <>
            {/* Donut */}
            <SectionLabel
              icon="pie-chart-outline"
              text={selectedTag ? `«${selectedTag}» por otras etiquetas` : 'Gasto por etiqueta'}
            />
            <View style={styles.chartCard}>
              <View style={styles.chartWrap}>
                <PieChart
                  data={pieData}
                  size={200}
                  strokeWidth={30}
                  centerLabel={formatMoney(breakdown!.totalSpend, { hidden })}
                  centerSubLabel="gastado"
                />
              </View>

              {/* Legend */}
              <View style={styles.legend}>
                {breakdown!.slices.map((slice, i) => {
                  const sum = breakdown!.slices.reduce((acc, s) => acc + s.total, 0);
                  const pct = sum > 0 ? (slice.total / sum) * 100 : 0;
                  return (
                    <View key={`${slice.label}-${i}`} style={styles.legendRow}>
                      <View
                        style={[styles.legendDot, { backgroundColor: pieData[i]?.color }]}
                      />
                      <Text style={styles.legendLabel} numberOfLines={1}>
                        {slice.label}
                      </Text>
                      <Text style={styles.legendPct}>{pct.toFixed(0)}%</Text>
                      <Text style={styles.legendValue}>
                        {formatMoney(slice.total, { hidden })}
                      </Text>
                    </View>
                  );
                })}
              </View>
              <Text style={styles.legendCaption}>
                Una etiqueta puede contar en varias categorías, por eso las partes pueden superar el total.
              </Text>
            </View>

            {/* Summary */}
            <SectionLabel icon="reader-outline" text="Resumen" />
            <View style={styles.summaryCard}>
              <SummaryRow
                label="Total gastado"
                value={formatMoney(breakdown!.totalSpend, { hidden })}
                valueColor={colors.danger}
              />
              <SummaryRow
                label="Comprobantes de gasto"
                value={String(breakdown!.spendCount)}
                border
              />
              <SummaryRow
                label="Ticket promedio"
                value={formatMoney(breakdown!.avgSpend, { hidden })}
                border
              />
              {breakdown!.biggest && (
                <SummaryRow
                  label="Mayor gasto"
                  sublabel={breakdown!.biggest.name ?? 'Sin nombre'}
                  value={formatMoney(breakdown!.biggest.amount, { hidden })}
                  valueColor={colors.danger}
                  border
                />
              )}
              {breakdown!.totalIncome > 0 && (
                <SummaryRow
                  label="Ingresos (esta etiqueta)"
                  value={formatMoney(breakdown!.totalIncome, { hidden })}
                  valueColor={colors.success}
                  border
                />
              )}
            </View>

            {/* Top transfer destinations */}
            {breakdown!.topAliases.length > 0 && (
              <>
                <SectionLabel icon="people-outline" text="Principales destinatarios" />
                <View style={styles.summaryCard}>
                  {breakdown!.topAliases.map((a, i) => {
                    const destKey = a.alias.trim().toLowerCase();
                    const isExpanded = expandedDest === destKey;
                    const drillDown = isExpanded ? destinationReceipts(a.alias) : [];
                    return (
                      <View key={`${a.alias}-${i}`}>
                        <TouchableOpacity
                          style={[styles.summaryRow, i > 0 && styles.summaryRowBorder]}
                          onPress={() => setExpandedDest(isExpanded ? null : destKey)}
                          activeOpacity={0.7}
                        >
                          <Ionicons
                            name={isExpanded ? 'chevron-down' : 'chevron-forward'}
                            size={14}
                            color={colors.textMuted}
                            style={{ marginRight: 8 }}
                          />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.summaryValue} numberOfLines={1}>
                              {a.alias}
                            </Text>
                            <Text style={styles.summarySubLabel}>
                              {a.isAlias ? 'alias · ' : ''}
                              {a.count} {a.count === 1 ? 'transferencia' : 'transferencias'}
                            </Text>
                          </View>
                          <Text style={[styles.summaryValue, { color: colors.danger }]}>
                            {formatMoney(a.total, { hidden })}
                          </Text>
                        </TouchableOpacity>
                        {isExpanded && (
                          <View style={styles.destDrilldown}>
                            {drillDown.length === 0 ? (
                              <Text style={styles.summarySubLabel}>
                                Sin comprobantes en este filtro.
                              </Text>
                            ) : (
                              drillDown.map((r) => (
                                <ReceiptCard
                                  key={r.id}
                                  receipt={r}
                                  variant="compact"
                                  onPress={() => {
                                    setReceiptNavIds(drillDown.map((x) => x.id));
                                    router.push(`/receipt/${r.id}`);
                                  }}
                                />
                              ))
                            )}
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
              </>
            )}
          </>
        )}

        {/* Comprobantes que matchean el filtro activo (etiqueta y/o período):
            los mismos que alimentan los números de arriba. */}
        {!loading && (selectedTag !== null || selectedMonth !== null) && (
          <>
            <SectionLabel
              icon="receipt-outline"
              text={`Comprobantes (${filteredReceipts.length})`}
            />
            {filteredReceipts.length === 0 ? (
              <Text style={styles.empty}>No hay comprobantes para este filtro.</Text>
            ) : (
              filteredReceipts.map((r) => (
                <ReceiptCard
                  key={r.id}
                  receipt={r}
                  onPress={() => {
                    // El detalle hereda este orden para el swipe ‹ › entre
                    // los comprobantes del filtro.
                    setReceiptNavIds(filteredReceipts.map((x) => x.id));
                    router.push(`/receipt/${r.id}`);
                  }}
                />
              ))
            )}
          </>
        )}

        {/* Monthly trend (income vs expense) — independent of the filters */}
        {!loading && monthlyTrend.length > 0 && (
          <>
            <SectionLabel icon="trending-up-outline" text="Tendencia mensual" />
            <View style={styles.summaryCard}>
              {(() => {
                const maxTrend = Math.max(
                  ...monthlyTrend.flatMap((t) => [t.income, t.expense]),
                  1,
                );
                return monthlyTrend.map((t, i) => (
                  <View key={t.month} style={[styles.trendMonth, i > 0 && styles.summaryRowBorder]}>
                    <Text style={styles.trendMonthLabel}>{monthLabel(t.month)}</Text>
                    <View style={styles.trendBarRow}>
                      <View style={styles.trendTrack}>
                        <View
                          style={[
                            styles.trendFill,
                            { width: `${Math.max((t.income / maxTrend) * 100, t.income > 0 ? 2 : 0)}%`, backgroundColor: colors.success },
                          ]}
                        />
                      </View>
                      <Text style={[styles.trendVal, { color: colors.success }]} numberOfLines={1}>
                        {formatMoney(t.income, { hidden })}
                      </Text>
                    </View>
                    <View style={styles.trendBarRow}>
                      <View style={styles.trendTrack}>
                        <View
                          style={[
                            styles.trendFill,
                            { width: `${Math.max((t.expense / maxTrend) * 100, t.expense > 0 ? 2 : 0)}%`, backgroundColor: colors.danger },
                          ]}
                        />
                      </View>
                      <Text style={[styles.trendVal, { color: colors.danger }]} numberOfLines={1}>
                        {formatMoney(t.expense, { hidden })}
                      </Text>
                    </View>
                  </View>
                ));
              })()}
            </View>
          </>
        )}

        {/* Eventos: NETO por evento (sin filtro de período — un evento cruza
            meses). Misma convención que el balance: ingreso/devolución suma,
            el resto resta. Un evento con ingresos descuenta su costo real. */}
        {!loading && events.length > 0 && (
          <>
            <SectionLabel icon="balloon-outline" text="Eventos" />
            <View style={styles.summaryCard}>
              {events.map((e, i) => {
                const rs = allReceipts.filter(
                  (r) => r.event_id === e.id && r.status !== 'ignored',
                );
                const net = rs.reduce((acc, r) => {
                  const amount = Math.abs(r.amount ?? 0);
                  const isPositive =
                    r.payment_type === 'ingreso' || r.payment_type === 'devolucion';
                  return acc + (isPositive ? amount : -amount);
                }, 0);
                return (
                  <View
                    key={e.id}
                    style={[styles.summaryRow, i > 0 && styles.summaryRowBorder]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.summaryValue} numberOfLines={1}>
                        <Text style={{ color: eventTone(e.color).main }}>●</Text>{'  '}
                        {e.name}
                      </Text>
                      <Text style={styles.summarySubLabel}>
                        {e.status === 'closed' ? 'archivado · ' : e.is_active ? 'activo hoy · ' : ''}
                        {rs.length} {rs.length === 1 ? 'comprobante' : 'comprobantes'}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.summaryValue,
                        { color: net >= 0 ? colors.success : colors.danger },
                      ]}
                    >
                      {formatMoney(net, { signed: true, hidden })}
                    </Text>
                  </View>
                );
              })}
            </View>
          </>
        )}

        {/* Budgets (current month) — independent of the filters */}
        {!loading && budgets.length > 0 && (
          <>
            <SectionLabel icon="flag-outline" text="Presupuestos (este mes)" />
            <View style={styles.summaryCard}>
              {budgets.map((b, i) => {
                const spent = monthSpendByTag[b.tag_name.toLowerCase()] ?? 0;
                const ratio = b.amount > 0 ? spent / b.amount : 0;
                const over = ratio > 1;
                return (
                  <View key={b.id} style={[styles.budgetRow, i > 0 && styles.summaryRowBorder]}>
                    <View style={styles.budgetHead}>
                      <Text style={styles.budgetTag} numberOfLines={1}>{b.tag_name}</Text>
                      <Text style={[styles.budgetAmt, over && { color: colors.danger }]} numberOfLines={1}>
                        {formatMoney(spent, { hidden })} / {formatMoney(b.amount, { hidden })}
                      </Text>
                    </View>
                    <View style={styles.budgetTrack}>
                      <View
                        style={[
                          styles.budgetFill,
                          { width: `${Math.min(ratio * 100, 100)}%`, backgroundColor: over ? colors.danger : colors.accent },
                        ]}
                      />
                    </View>
                  </View>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function SectionLabel({ icon, text }: { icon: IoniconName; text: string }) {
  return (
    <View style={styles.sectionLabelRow}>
      <Ionicons name={icon} size={12} color={colors.textMuted} />
      <Text style={styles.sectionTitle}>{text}</Text>
    </View>
  );
}

function TagChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      style={[styles.chip, active && styles.chipActive]}
      onPress={onPress}
      activeOpacity={0.75}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function SummaryRow({
  label,
  sublabel,
  value,
  valueColor,
  border,
}: {
  label: string;
  sublabel?: string;
  value: string;
  valueColor?: string;
  border?: boolean;
}) {
  return (
    <View style={[styles.summaryRow, border && styles.summaryRowBorder]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.summaryLabel}>{label}</Text>
        {sublabel ? (
          <Text style={styles.summarySubLabel} numberOfLines={1}>
            {sublabel}
          </Text>
        ) : null}
      </View>
      <Text style={[styles.summaryValue, valueColor ? { color: valueColor } : null]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: 20,
    paddingTop: 0,
    paddingBottom: 48,
  },
  screenTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 8,
  },
  sectionLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 22,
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
  empty: {
    fontSize: 14,
    color: colors.textMuted,
    paddingVertical: 24,
    textAlign: 'center',
  },
  loadingBox: {
    paddingVertical: 60,
    alignItems: 'center',
  },
  // Tag / month selector
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    paddingRight: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.bgInput,
    borderWidth: 1,
    borderColor: colors.border,
    maxWidth: 160,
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
    fontWeight: '700',
  },
  // Chart
  chartCard: {
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 22,
    padding: 16,
  },
  chartWrap: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  // Legend
  legend: {
    marginTop: 16,
    gap: 10,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  legendDot: {
    width: 12,
    height: 12,
    borderRadius: 3,
  },
  legendLabel: {
    flex: 1,
    fontSize: 14,
    color: colors.text,
  },
  legendPct: {
    fontSize: 13,
    color: colors.textMuted,
    width: 44,
    textAlign: 'right',
  },
  legendValue: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    width: 120,
    textAlign: 'right',
  },
  legendCaption: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 10,
    lineHeight: 15,
  },
  // Summary
  summaryCard: {
    backgroundColor: colors.bgElevated,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
  },
  summaryRowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  summaryLabel: {
    fontSize: 14,
    color: colors.textMuted,
  },
  summarySubLabel: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
  },
  summaryValue: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  destDrilldown: {
    paddingHorizontal: 12,
    paddingBottom: 10,
  },
  // Monthly trend
  trendMonth: {
    padding: 16,
    gap: 6,
  },
  trendMonthLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 2,
  },
  trendBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  trendTrack: {
    flex: 1,
    height: 10,
    backgroundColor: colors.bgInput,
    borderRadius: 5,
    overflow: 'hidden',
  },
  trendFill: {
    height: '100%',
    borderRadius: 5,
  },
  trendVal: {
    fontSize: 12,
    fontWeight: '600',
    width: 110,
    textAlign: 'right',
  },
  // Budgets
  budgetRow: {
    padding: 16,
    gap: 8,
  },
  budgetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  budgetTag: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  budgetAmt: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
  budgetTrack: {
    height: 10,
    backgroundColor: colors.bgInput,
    borderRadius: 5,
    overflow: 'hidden',
  },
  budgetFill: {
    height: '100%',
    borderRadius: 5,
  },
});
