import { useCallback, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { colors } from '../../lib/theme';
import { listReceipts } from '../../lib/receipts';
import ReceiptCard from '../../components/ReceiptCard';
import type { Receipt, Status } from '../../lib/types';

type Filter = 'all' | Status;

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Todos' },
  { key: 'pending', label: 'Pendiente' },
  { key: 'confirmed', label: 'Confirmado' },
  { key: 'ignored', label: 'Ignorado' },
];

export default function HistoryScreen() {
  const router = useRouter();
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const rows = await listReceipts({ limit: 100 });
      setReceipts(rows);
    } finally {
      if (isRefresh) setRefreshing(false);
      else setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const visible =
    filter === 'all' ? receipts : receipts.filter((r) => r.status === filter);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Historial</Text>

      <View style={styles.chipRow}>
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
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={colors.accent} style={styles.spinner} />
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <ReceiptCard
              receipt={item}
              onPress={() => router.push(`/receipt/${item.id}`)}
            />
          )}
          contentContainerStyle={styles.list}
          onRefresh={() => load(true)}
          refreshing={refreshing}
          ListEmptyComponent={
            <Text style={styles.empty}>
              Todavía no hay comprobantes. Capturá uno desde la pestaña Capturar.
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
    paddingTop: 56,
  },
  title: {
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 12,
    paddingHorizontal: 16,
    color: colors.text,
  },
  chipRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 8,
    marginBottom: 12,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.bgElevated,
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
  list: {
    paddingHorizontal: 16,
    paddingBottom: 24,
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
