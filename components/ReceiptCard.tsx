import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import type { Receipt, Status } from '../lib/types';

interface Props {
  receipt: Receipt;
  subtitle?: string;
  onPress: () => void;
}

const STATUS_LABEL: Record<Status, string> = {
  confirmed: 'Confirmado',
  pending: 'Pendiente',
  ignored: 'Ignorado',
};

const STATUS_COLOR: Record<Status, { bg: string; text: string }> = {
  confirmed: { bg: '#f0fdf4', text: '#166534' },
  pending: { bg: '#fffbeb', text: '#92400e' },
  ignored: { bg: '#f3f4f6', text: '#6b7280' },
};

export default function ReceiptCard({ receipt, subtitle, onPress }: Props) {
  // El usuario siempre es el pagador → mostramos al destinatario como titular
  // del comprobante. Si no hay destinatario (raro), caemos al emisor.
  const name =
    receipt.recipient_name ?? receipt.issuer_name ?? 'Sin destinatario';
  const dateStr = receipt.receipt_date ?? receipt.created_at.slice(0, 10);
  const amountStr =
    receipt.amount !== null
      ? `${receipt.amount.toFixed(2)} ${receipt.currency ?? 'ARS'}`
      : '—';
  const statusColors = STATUS_COLOR[receipt.status];

  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.75}>
      <View style={styles.row}>
        <View style={styles.dateCategoryRow}>
          <Text style={styles.date}>{dateStr}</Text>
          {receipt.category ? (
            <>
              <Text style={styles.dot}>·</Text>
              <Text style={styles.category}>{receipt.category}</Text>
            </>
          ) : null}
        </View>
        <View style={[styles.badge, { backgroundColor: statusColors.bg }]}>
          <Text style={[styles.badgeText, { color: statusColors.text }]}>
            {STATUS_LABEL[receipt.status]}
          </Text>
        </View>
      </View>

      <Text style={styles.name} numberOfLines={1}>
        {name}
      </Text>

      <Text style={styles.amount}>{amountStr}</Text>

      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
    gap: 4,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  date: {
    fontSize: 12,
    color: '#6b7280',
  },
  dateCategoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  dot: {
    fontSize: 12,
    color: '#9ca3af',
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  name: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111',
  },
  amount: {
    fontSize: 15,
    fontWeight: '700',
    color: '#2563eb',
  },
  category: {
    fontSize: 12,
    color: '#6b7280',
  },
  subtitle: {
    fontSize: 12,
    color: '#92400e',
    marginTop: 2,
  },
});
