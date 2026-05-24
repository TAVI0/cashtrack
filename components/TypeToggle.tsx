/**
 * components/TypeToggle.tsx
 * Two large buttons — Ingreso (green) / Egreso (red) — for selecting payment_type.
 */

import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { colors } from '../lib/theme';

interface Props {
  value: string;
  onChange: (next: 'ingreso' | 'egreso') => void;
}

export default function TypeToggle({ value, onChange }: Props) {
  const isIngreso = value === 'ingreso';
  const isEgreso = value === 'egreso';

  return (
    <View style={styles.row}>
      <TouchableOpacity
        style={[styles.btn, isIngreso ? styles.ingresoActive : styles.inactive]}
        onPress={() => onChange('ingreso')}
        activeOpacity={0.75}
      >
        <Text style={[styles.label, isIngreso ? styles.labelActive : styles.labelInactive]}>
          Ingreso
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.btn, isEgreso ? styles.egresoActive : styles.inactive]}
        onPress={() => onChange('egreso')}
        activeOpacity={0.75}
      >
        <Text style={[styles.label, isEgreso ? styles.labelActive : styles.labelInactive]}>
          Egreso
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  btn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 2,
  },
  inactive: {
    backgroundColor: colors.bgInput,
    borderColor: colors.border,
  },
  ingresoActive: {
    backgroundColor: colors.statusConfirmedBg,
    borderColor: colors.statusConfirmedText,
  },
  egresoActive: {
    backgroundColor: '#2d0f0f',
    borderColor: colors.danger,
  },
  label: {
    fontSize: 16,
    fontWeight: '700',
  },
  labelActive: {
    color: colors.text,
  },
  labelInactive: {
    color: colors.textMuted,
  },
});
