import { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getSpendByTag, listAllUsedTags, type SpendBreakdown } from '../../lib/receipts';
import { useHideAmounts } from '../../lib/hideAmounts';
import { colors, chartPalette, chartResidualColor } from '../../lib/theme';
import PieChart, { type PieSlice } from '../../components/PieChart';

function formatAmount(value: number, hidden: boolean): string {
  if (hidden) return '$ •••';
  const abs = Math.abs(value);
  return `${value < 0 ? '-' : ''}$ ${abs.toLocaleString('es-AR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

export default function StatsScreen() {
  const { hidden } = useHideAmounts();
  const insets = useSafeAreaInsets();

  const [loading, setLoading] = useState(true);
  const [usedTags, setUsedTags] = useState<string[]>([]);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [breakdown, setBreakdown] = useState<SpendBreakdown | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  // Refresh everything whenever the screen regains focus.
  useFocusEffect(
    useCallback(() => {
      setReloadToken((t) => t + 1);
    }, []),
  );

  // Tag list (independent of selection).
  useEffect(() => {
    let active = true;
    listAllUsedTags()
      .then((tags) => {
        if (active) setUsedTags(tags);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [reloadToken]);

  // Breakdown reacts to the selected tag (and focus).
  useEffect(() => {
    let active = true;
    setLoading(true);
    getSpendByTag(selectedTag)
      .then((b) => {
        if (active) setBreakdown(b);
      })
      .catch(() => null)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedTag, reloadToken]);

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

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
    >
      <Text style={styles.screenTitle}>Estadísticas</Text>

      {/* Tag selector */}
      <Text style={styles.sectionTitle}>Filtrar por etiqueta</Text>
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
        {usedTags.map((tag) => (
          <TagChip
            key={tag}
            label={tag}
            active={selectedTag === tag}
            onPress={() => setSelectedTag(tag)}
          />
        ))}
      </ScrollView>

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
          <Text style={styles.sectionTitle}>
            {selectedTag ? `«${selectedTag}» por otras etiquetas` : 'Gasto por etiqueta'}
          </Text>
          <View style={styles.chartWrap}>
            <PieChart
              data={pieData}
              size={200}
              strokeWidth={30}
              centerLabel={formatAmount(breakdown!.totalSpend, hidden)}
              centerSubLabel="gastado"
            />
          </View>

          {/* Legend */}
          <View style={styles.legend}>
            {breakdown!.slices.map((slice, i) => {
              const pct =
                breakdown!.totalSpend > 0
                  ? (slice.total / breakdown!.totalSpend) * 100
                  : 0;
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
                    {formatAmount(slice.total, hidden)}
                  </Text>
                </View>
              );
            })}
          </View>

          {/* Summary */}
          <Text style={styles.sectionTitle}>Resumen</Text>
          <View style={styles.summaryCard}>
            <SummaryRow
              label="Total gastado"
              value={formatAmount(breakdown!.totalSpend, hidden)}
              valueColor={colors.danger}
            />
            <SummaryRow
              label="Comprobantes de gasto"
              value={String(breakdown!.spendCount)}
              border
            />
            <SummaryRow
              label="Ticket promedio"
              value={formatAmount(breakdown!.avgSpend, hidden)}
              border
            />
            {breakdown!.biggest && (
              <SummaryRow
                label="Mayor gasto"
                sublabel={breakdown!.biggest.name ?? 'Sin nombre'}
                value={formatAmount(breakdown!.biggest.amount, hidden)}
                valueColor={colors.danger}
                border
              />
            )}
            {breakdown!.totalIncome > 0 && (
              <SummaryRow
                label="Ingresos (esta etiqueta)"
                value={formatAmount(breakdown!.totalIncome, hidden)}
                valueColor={colors.success}
                border
              />
            )}
          </View>

          {/* Top transfer destinations */}
          {breakdown!.topAliases.length > 0 && (
            <>
              <Text style={styles.sectionTitle}>Principales destinatarios</Text>
              <View style={styles.summaryCard}>
                {breakdown!.topAliases.map((a, i) => (
                  <View
                    key={`${a.alias}-${i}`}
                    style={[styles.summaryRow, i > 0 && styles.summaryRowBorder]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.summaryValue} numberOfLines={1}>
                        {a.alias}
                      </Text>
                      <Text style={styles.summarySubLabel}>
                        {a.isAlias ? 'alias' : 'nombre'} · {a.count}{' '}
                        {a.count === 1 ? 'transferencia' : 'transferencias'}
                      </Text>
                    </View>
                    <Text style={[styles.summaryValue, { color: colors.danger }]}>
                      {formatAmount(a.total, hidden)}
                    </Text>
                  </View>
                ))}
              </View>
            </>
          )}
        </>
      )}
    </ScrollView>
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
  scroll: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    padding: 20,
    paddingBottom: 48,
  },
  screenTitle: {
    fontSize: 26,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginTop: 24,
    marginBottom: 12,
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
  // Tag selector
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
    width: 96,
    textAlign: 'right',
  },
  // Summary
  summaryCard: {
    backgroundColor: colors.bgElevated,
    borderRadius: 12,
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
});
