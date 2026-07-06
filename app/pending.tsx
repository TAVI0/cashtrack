import { useCallback, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { colors } from '../lib/theme';
import { listPending } from '../lib/receipts';
import ReceiptCard from '../components/ReceiptCard';
import { setReceiptNavIds } from '../lib/receiptNav';
import type { PendingReceipt } from '../lib/receipts';

export default function PendingScreen() {
  const router = useRouter();
  const [items, setItems] = useState<PendingReceipt[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const rows = await listPending();
      setItems(rows);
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

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Pendientes</Text>

      {loading ? (
        <ActivityIndicator size="large" color={colors.accent} style={styles.spinner} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.pending_id}
          renderItem={({ item }) => (
            <ReceiptCard
              receipt={item}
              subtitle={item.reason}
              onPress={() => {
                setReceiptNavIds(items.map((i) => i.id));
                router.push(`/receipt/${item.id}`);
              }}
            />
          )}
          contentContainerStyle={styles.list}
          onRefresh={() => load(true)}
          refreshing={refreshing}
          ListEmptyComponent={
            <Text style={styles.empty}>
              No tenés comprobantes pendientes. ¡Buen trabajo!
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
  title: {
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 12,
    paddingHorizontal: 20,
    color: colors.text,
  },
  list: {
    paddingHorizontal: 20,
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
