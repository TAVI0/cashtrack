import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Receipt, Status } from '../lib/types';
import { colors } from '../lib/theme';
import { formatSignedAmount } from '../lib/format';
import { useHideAmounts } from '../lib/hideAmounts';
import { useAliasResolver } from '../lib/useAliasResolver';
import { useEventResolver, eventTone } from '../lib/eventColors';

interface Props {
  receipt: Receipt;
  subtitle?: string;
  onPress: () => void;
  /**
   * Variante de visualización estandarizada:
   * - "full" (default): card de lista con fecha, tags, badge y subtítulo.
   * - "compact": una sola fila acostada (nombre + fecha | monto) para
   *   resúmenes — últimos comprobantes del inicio, drill-down de
   *   destinatarios en stats, etc.
   */
  variant?: 'full' | 'compact';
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

export default function ReceiptCard({ receipt, subtitle, onPress, variant = 'full' }: Props) {
  const { hidden } = useHideAmounts();
  const resolveAlias = useAliasResolver();
  const resolveEvent = useEventResolver();

  // Evento asignado: tinta el borde de la card y muestra el globito a tono.
  const event = resolveEvent(receipt.event_id);
  const tone = event ? eventTone(event.color) : null;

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

  if (variant === 'compact') {
    return (
      <TouchableOpacity
        style={[
          styles.compactCard,
          tone && { borderColor: tone.border },
          receipt.status === 'ignored' && styles.cardIgnored,
        ]}
        onPress={onPress}
        activeOpacity={0.75}
      >
        <View style={styles.compactLeft}>
          <View style={styles.compactNameRow}>
            {tone && <Ionicons name="balloon-outline" size={12} color={tone.main} />}
            <Text style={styles.compactName} numberOfLines={1}>
              {displayName}
            </Text>
          </View>
          <Text style={styles.compactDate} numberOfLines={1}>
            {dateTimeStr}
          </Text>
        </View>
        <Text style={[styles.compactAmount, { color: amountColor }]} numberOfLines={1}>
          {hidden ? '••••••' : amountText}
        </Text>
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity
      style={[
        styles.card,
        tone && { borderColor: tone.border },
        receipt.status === 'ignored' && styles.cardIgnored,
      ]}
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
        <View style={styles.badgesRow}>
          {event && tone ? (
            <View style={[styles.badge, styles.eventBadge, { backgroundColor: tone.bg }]}>
              <Ionicons name="balloon-outline" size={10} color={tone.main} />
              <Text style={[styles.badgeText, { color: tone.main }]} numberOfLines={1}>
                {event.name}
              </Text>
            </View>
          ) : null}
          {receipt.status === 'pending' ? (
            <View style={[styles.badge, { backgroundColor: statusColors.bg }]}>
              <Text style={[styles.badgeText, { color: statusColors.text }]}>
                {STATUS_LABEL[receipt.status]}
              </Text>
            </View>
          ) : null}
        </View>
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
  badgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
    maxWidth: '55%',
  },
  eventBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  cardIgnored: {
    opacity: 0.55,
  },
  // Variante compacta (una fila acostada)
  compactCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.bgElevated,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 8,
  },
  compactLeft: {
    flex: 1,
  },
  compactNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  compactName: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
    flexShrink: 1,
  },
  compactDate: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 1,
  },
  compactAmount: {
    fontSize: 14,
    fontWeight: '700',
    flexShrink: 0,
    fontVariant: ['tabular-nums'],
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
