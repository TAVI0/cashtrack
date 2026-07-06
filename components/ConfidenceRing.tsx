/**
 * components/ConfidenceRing.tsx
 * Anillo circular de progreso para la confianza de la IA (0-100), portado del
 * diseño expense-tracker. Verde ≥90, azul ≥70, rojo por debajo.
 */

import { View, Text, StyleSheet } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../lib/theme';

interface Props {
  /** Porcentaje 0-100. */
  value: number;
  size?: number;
}

export default function ConfidenceRing({ value, size = 44 }: Props) {
  const stroke = 4;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (value / 100) * circumference;

  const tone = value >= 90 ? colors.success : value >= 70 ? colors.accent : colors.danger;

  return (
    <View style={[styles.wrap, { width: size, height: size }]}>
      <Svg width={size} height={size} style={styles.svg}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={colors.border}
          strokeWidth={stroke}
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={tone}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${circumference}`}
          strokeDashoffset={offset}
        />
      </Svg>
      <View style={styles.center}>
        <Ionicons name="sparkles" size={9} color={tone} />
        <Text style={styles.value}>{value}%</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  svg: {
    position: 'absolute',
    transform: [{ rotate: '-90deg' }],
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  value: {
    fontSize: 9,
    fontWeight: '700',
    color: colors.text,
  },
});
