import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import type { Receipt, Status } from '../lib/types';
import { colors } from '../lib/theme';
import { formatSignedAmount } from '../lib/format';
import { useHideAmounts } from '../lib/hideAmounts';
import { useAliasResolver } from '../lib/useAliasResolver';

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
  const resolveAlias = useAliasResolver();

  const rawName = receipt.counterparty_name ?? 'Sin nombre';
  const aliasMatch = resolveAlias(receipt.counterparty_name);
  const displayName = aliasMatch ?? rawName;
  const originalName = aliasMatch ? rawName : null;
  const isoDate = receipt.receipt_date ?? receipt.created_at.slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  const dateStr = m ? `${m[3]}-${m[2]}-${m[1]}` : isoDate;
  const timeStr = receipt.receipt_time ?? null;
  const dateTimeStr = timeStr ? `${dateStr} · ${timeStr}` : dateStr;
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
    <TouchableOpacity
      style={[styles.card, receipt.status === 'ignored' && styles.cardIgnored]}
      onPress={onPress}
      activeOpacity={0.75}
    >
      <View style={styles.row}>
        <View style={styles.dateCategoryRow}>
          <Text style={styles.date}>{dateTimeStr}</Text>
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
        {receipt.status === 'pending' ? (
          <View style={[styles.badge, { backgroundColor: statusColors.bg }]}>
            <Text style={[styles.badgeText, { color: statusColors.text }]}>
              {STATUS_LABEL[receipt.status]}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Nombre a la izquierda, monto a la derecha: se escanea la lista de un
          vistazo como un resumen bancario. */}
      <View style={styles.mainRow}>
        <View style={styles.nameCol}>
          <Text style={styles.name} numberOfLines={1}>
            {displayName}
          </Text>
          {originalName ? (
            <Text style={styles.originalName} numberOfLines={1}>
              {originalName}
            </Text>
          ) : null}
        </View>
        <Text style={[styles.amount, { color: amountColor }]}>
          {hidden ? '••••••' : amountText}
        </Text>
      </View>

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
  cardIgnored: {
    opacity: 0.55,
  },
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  nameCol: {
    flex: 1,
  },
  name: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  originalName: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 1,
  },
  amount: {
    fontSize: 16,
    fontWeight: '700',
    flexShrink: 0,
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
