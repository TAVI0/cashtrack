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
import { useState, useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
import {
  getDashboardStats,
  getMonthCategoryBreakdown,
  clearAllReceipts,
  type DashboardStats,
  type CategoryBreakdown,
} from '../../lib/receipts';

export default function DashboardScreen() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [categories, setCategories] = useState<CategoryBreakdown[]>([]);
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

      {stats === null ? (
        <ActivityIndicator size="large" color="#2563eb" />
      ) : (
        <>
          <View style={styles.grid}>
            <StatCard label="Total" value={String(stats.total)} />
            <StatCard label="Confirmados" value={String(stats.confirmed)} color="#16a34a" />
            <StatCard label="Pendientes" value={String(stats.pending)} color="#d97706" />
            <StatCard
              label="Cargado este mes"
              value={`$${stats.monthTotal.toFixed(2)}`}
              color="#2563eb"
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
                    <Text style={styles.categoryAmount}>${item.total.toFixed(2)}</Text>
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
  color = '#111',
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
    backgroundColor: '#f9fafb',
  },
  container: {
    paddingTop: 56,
    paddingHorizontal: 16,
    paddingBottom: 40,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 20,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    width: '47%',
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  cardWide: {
    width: '100%',
  },
  cardLabel: {
    fontSize: 13,
    color: '#6b7280',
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
    color: '#111',
    marginBottom: 12,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 14,
    marginBottom: 8,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  categoryName: {
    fontSize: 14,
    color: '#374151',
    fontWeight: '600',
    flex: 1,
  },
  categoryRight: {
    alignItems: 'flex-end',
  },
  categoryCount: {
    fontSize: 12,
    color: '#9ca3af',
  },
  categoryAmount: {
    fontSize: 15,
    fontWeight: '700',
    color: '#2563eb',
  },
  clearBtn: {
    marginTop: 40,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#fee2e2',
    borderWidth: 1,
    borderColor: '#fca5a5',
  },
  clearBtnText: {
    color: '#b91c1c',
    fontWeight: '600',
    fontSize: 14,
  },
});
