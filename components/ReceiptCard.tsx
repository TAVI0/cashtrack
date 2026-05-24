import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import type { Receipt, Status } from '../lib/types';
import { colors } from '../lib/theme';
import { formatSignedAmount } from '../lib/format';
import { useHideAmounts } from '../lib/hideAmounts';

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
  confirmed: { bg: colors.statusConfirmedBg, text: colors.statusConfirmedText },
  pending: { bg: colors.statusPendingBg, text: colors.statusPendingText },
  ignored: { bg: colors.statusIgnoredBg, text: colors.statusIgnoredText },
};

export default function ReceiptCard({ receipt, subtitle, onPress }: Props) {
  const { hidden } = useHideAmounts();

  // El usuario siempre es el pagador → mostramos al destinatario como titular
  // del comprobante. Si no hay destinatario (raro), caemos al emisor.
  const name =
    receipt.recipient_name ?? receipt.issuer_name ?? 'Sin destinatario';
  const dateStr = receipt.receipt_date ?? receipt.created_at.slice(0, 10);
  const { text: amountText, color: amountColor } = formatSignedAmount(receipt);

  // Subtitle: prefer passed subtitle, fallback to description (truncated)
  const displaySubtitle =
    subtitle ??
    (receipt.description
      ? receipt.description.length > 80
        ? receipt.description.slice(0, 80) + '…'
        : receipt.description
      : undefined);

  const statusColors = STATUS_COLOR[receipt.status];

  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.75}>
      <View style={styles.row}>
        <View style={styles.dateCategoryRow}>
          <Text style={styles.date}>{dateStr}</Text>
          {receipt.tags && receipt.tags.length > 0 ? (
            <>
              <Text style={styles.dot}>·</Text>
              <Text style={styles.category}>
                {receipt.tags.slice(0, 2).join(', ')}
                {receipt.tags.length > 2 ? ` +${receipt.tags.length - 2}` : ''}
              </Text>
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

      <Text style={[styles.amount, { color: amountColor }]}>
        {hidden ? '••••••' : amountText}
      </Text>

      {displaySubtitle ? (
        <Text style={styles.subtitle} numberOfLines={2}>
          {displaySubtitle}
        </Text>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.bgElevated,
    borderRadius: 12,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  date: {
    fontSize: 12,
    color: colors.textMuted,
  },
  dateCategoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  dot: {
    fontSize: 12,
    color: colors.textMuted,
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
    color: colors.text,
  },
  amount: {
    fontSize: 15,
    fontWeight: '700',
  },
  category: {
    fontSize: 12,
    color: colors.textMuted,
  },
  subtitle: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
  },
});
