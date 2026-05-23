import {
  Text,
  View,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { colors } from '../../lib/theme';
import { useState, useCallback } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { useHideAmounts } from '../../lib/hideAmounts';
import {
  getDashboardStats,
  getMonthCategoryBreakdown,
  clearAllReceipts,
  type DashboardStats,
  type CategoryBreakdown,
} from '../../lib/receipts';

export default function DashboardScreen() {
  const router = useRouter();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [categories, setCategories] = useState<CategoryBreakdown[]>([]);
  const { hidden } = useHideAmounts();
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    const [s, c] = await Promise.all([
      getDashboardStats().catch(() => ({ total: 0, confirmed: 0, pending: 0, monthTotal: 0 })),
      getMonthCategoryBreakdown().catch(() => []),
    ]);
    setStats(s);
    setCategories(c);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData]),
  );

  async function handleRefresh() {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  }

  function handleClearAll() {
    Alert.alert(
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
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
    >
      <Text style={styles.title}>Comprobantes</Text>

      <View style={styles.actionRow}>
        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => router.push('/receipt/new')}
          activeOpacity={0.75}
        >
          <Text style={styles.actionBtnText}>＋  Cargar manual</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.actionBtn, styles.actionBtnSecondary]}
          onPress={() => router.push('/export')}
          activeOpacity={0.75}
        >
          <Text style={[styles.actionBtnText, styles.actionBtnTextSecondary]}>⤓  Exportar CSV</Text>
        </TouchableOpacity>
      </View>

      {stats === null ? (
        <ActivityIndicator size="large" color={colors.accent} />
      ) : (
        <>
          <View style={styles.grid}>
            <StatCard label="Total" value={String(stats.total)} />
            <StatCard label="Confirmados" value={String(stats.confirmed)} color={colors.statusConfirmedText} />
            <StatCard label="Pendientes" value={String(stats.pending)} color={colors.statusPendingText} />
            <StatCard
              label="Balance del mes"
              value={hidden ? '••••••' : (stats.monthTotal >= 0 ? `+$${stats.monthTotal.toFixed(2)}` : `-$${Math.abs(stats.monthTotal).toFixed(2)}`)}
              color={stats.monthTotal >= 0 ? colors.success : colors.danger}
              wide
            />
          </View>

          {categories.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Por categoría (mes)</Text>
              {categories.map((item, idx) => (
                <View key={idx} style={styles.categoryRow}>
                  <Text style={styles.categoryName}>{item.category ?? 'Sin categoría'}</Text>
                  <View style={styles.categoryRight}>
                    <Text style={styles.categoryCount}>
                      {item.count} {item.count === 1 ? 'comp.' : 'comps.'}
                    </Text>
                    <Text style={styles.categoryAmount}>{hidden ? '••••••' : `$${item.total.toFixed(2)}`}</Text>
                  </View>
                </View>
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
    </ScrollView>
  );
}

function StatCard({
  label,
  value,
  color = colors.text,
  wide = false,
}: {
  label: string;
  value: string;
  color?: string;
  wide?: boolean;
}) {
  return (
    <View style={[styles.card, wide && styles.cardWide]}>
      <Text style={styles.cardLabel}>{label}</Text>
      <Text style={[styles.cardValue, { color }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  container: {
    paddingTop: 56,
    paddingHorizontal: 16,
    paddingBottom: 40,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 16,
    color: colors.text,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  actionBtn: {
    flex: 1,
    backgroundColor: colors.accent,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  actionBtnSecondary: {
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionBtnText: {
    color: colors.accentText,
    fontSize: 14,
    fontWeight: '600',
  },
  actionBtnTextSecondary: {
    color: colors.text,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  card: {
    backgroundColor: colors.bgElevated,
    borderRadius: 12,
    padding: 16,
    width: '47%',
    borderWidth: 1,
    borderColor: colors.border,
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
  section: {
    marginTop: 28,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 12,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.bgElevated,
    borderRadius: 10,
    padding: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  categoryName: {
    fontSize: 14,
    color: colors.text,
    fontWeight: '600',
    flex: 1,
  },
  categoryRight: {
    alignItems: 'flex-end',
  },
  categoryCount: {
    fontSize: 12,
    color: colors.textMuted,
  },
  categoryAmount: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.accent,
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
});
