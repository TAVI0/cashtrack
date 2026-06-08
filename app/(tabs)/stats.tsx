import { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getMonthlyTotals,
  getCategorySpend,
  getBiggestEgreso,
  getDashboardStats,
} from '../../lib/receipts';
import type { Receipt } from '../../lib/types';
import { useHideAmounts } from '../../lib/hideAmounts';
import { colors } from '../../lib/theme';

interface MonthRow { month: string; total: number }
interface CategoryRow { category: string | null; total: number; count: number }

function currentMonthPrefix(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function formatAmount(value: number, hidden: boolean): string {
  if (hidden) return '$ •••';
  const abs = Math.abs(value);
  return `${value < 0 ? '-' : ''}$ ${abs.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function StatsScreen() {
  const { hidden } = useHideAmounts();
  const insets = useSafeAreaInsets();

  const [loading, setLoading] = useState(true);
  const [monthlyTotals, setMonthlyTotals] = useState<MonthRow[]>([]);
  const [categorySpend, setCategorySpend] = useState<CategoryRow[]>([]);
  const [biggestEgreso, setBiggestEgreso] = useState<Receipt | null>(null);
  const [monthCount, setMonthCount] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);

      const prefix = currentMonthPrefix();

      Promise.all([
        getMonthlyTotals(6),
        getCategorySpend(30),
        getBiggestEgreso(prefix),
        getDashboardStats(),
      ])
        .then(([monthly, cats, biggest, stats]) => {
          if (!active) return;
          setMonthlyTotals(monthly);
          setCategorySpend(cats);
          setBiggestEgreso(biggest);
          setMonthCount(stats.total);
        })
        .catch(() => null)
        .finally(() => { if (active) setLoading(false); });

      return () => { active = false; };
    }, []),
  );

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  // Max absolute value for bar scaling
  const maxMonthly = Math.max(...monthlyTotals.map((r) => Math.abs(r.total)), 1);
  const maxCategory = Math.max(...categorySpend.map((r) => r.total), 1);

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}>
      <Text style={styles.screenTitle}>Estadísticas</Text>

      {/* Section 1: Últimos 6 meses */}
      <Text style={styles.sectionTitle}>Últimos 6 meses</Text>
      {monthlyTotals.length === 0 ? (
        <Text style={styles.empty}>Sin datos aún.</Text>
      ) : (
        monthlyTotals.map((row) => {
          const isPositive = row.total >= 0;
          const pct = Math.abs(row.total) / maxMonthly;
          return (
            <View key={row.month} style={styles.barRow}>
              <View style={styles.barLabelCol}>
                <Text style={styles.barLabel}>{row.month}</Text>
              </View>
              <View style={styles.barTrack}>
                <View
                  style={[
                    styles.barFill,
                    {
                      width: `${Math.max(pct * 100, 2)}%`,
                      backgroundColor: isPositive ? colors.success : colors.danger,
                    },
                  ]}
                />
              </View>
              <View style={styles.barValueCol}>
                <Text
                  style={[
                    styles.barValue,
                    { color: isPositive ? colors.success : colors.danger },
                  ]}
                  numberOfLines={1}
                >
                  {formatAmount(row.total, hidden)}
                </Text>
              </View>
            </View>
          );
        })
      )}

      {/* Section 2: Top 5 categorías */}
      <Text style={styles.sectionTitle}>Top 5 categorías (últimos 30 días)</Text>
      {categorySpend.length === 0 ? (
        <Text style={styles.empty}>Sin datos en los últimos 30 días.</Text>
      ) : (
        categorySpend.map((row, i) => {
          const pct = row.total / maxCategory;
          return (
            <View key={row.category ?? `null-${i}`} style={styles.barRow}>
              <View style={styles.barLabelCol}>
                <Text style={styles.barLabel} numberOfLines={1}>
                  {row.category ?? 'Sin categoría'}
                </Text>
              </View>
              <View style={styles.barTrack}>
                <View
                  style={[
                    styles.barFill,
                    {
                      width: `${Math.max(pct * 100, 2)}%`,
                      backgroundColor: colors.accent,
                    },
                  ]}
                />
              </View>
              <View style={styles.barValueCol}>
                <Text style={[styles.barValue, { color: colors.accent }]} numberOfLines={1}>
                  {formatAmount(row.total, hidden)}
                </Text>
              </View>
            </View>
          );
        })
      )}

      {/* Section 3: Resumen del mes */}
      <Text style={styles.sectionTitle}>Resumen del mes</Text>
      <View style={styles.summaryCard}>
        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Total de comprobantes</Text>
          <Text style={styles.summaryValue}>{monthCount}</Text>
        </View>

        {biggestEgreso ? (
          <View style={[styles.summaryRow, styles.summaryRowBorder]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.summaryLabel}>Mayor egreso del mes</Text>
              <Text style={styles.summarySubLabel} numberOfLines={1}>
                {biggestEgreso.counterparty_name ?? 'Sin nombre'}
              </Text>
            </View>
            <Text style={[styles.summaryValue, { color: colors.danger }]}>
              {formatAmount(-(biggestEgreso.amount ?? 0), hidden)}
            </Text>
          </View>
        ) : (
          <View style={[styles.summaryRow, styles.summaryRowBorder]}>
            <Text style={styles.summaryLabel}>Sin egresos este mes.</Text>
          </View>
        )}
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
    paddingBottom: 48,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bg,
  },
  screenTitle: {
    fontSize: 26,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 24,
    marginTop: 8,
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
    paddingVertical: 8,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    gap: 8,
  },
  barLabelCol: {
    width: 72,
  },
  barLabel: {
    fontSize: 12,
    color: colors.textMuted,
  },
  barTrack: {
    flex: 1,
    height: 12,
    backgroundColor: colors.bgElevated,
    borderRadius: 6,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 6,
  },
  barValueCol: {
    width: 90,
    alignItems: 'flex-end',
  },
  barValue: {
    fontSize: 12,
    fontWeight: '600',
  },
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
