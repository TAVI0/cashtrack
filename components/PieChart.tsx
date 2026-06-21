/**
 * components/PieChart.tsx
 * Donut chart built on react-native-svg. Each slice is a stroked circle arc
 * positioned with strokeDasharray — no arc-path math, no extra deps.
 */

import { View, Text, StyleSheet } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { colors } from '../lib/theme';

export interface PieSlice {
  label: string;
  value: number;
  color: string;
}

interface Props {
  data: PieSlice[];
  /** Outer diameter in px. */
  size?: number;
  /** Ring thickness in px. */
  strokeWidth?: number;
  /** Big text in the hole (e.g. total). */
  centerLabel?: string;
  /** Small text under the big text. */
  centerSubLabel?: string;
}

export default function PieChart({
  data,
  size = 200,
  strokeWidth = 28,
  centerLabel,
  centerSubLabel,
}: Props) {
  const total = data.reduce((sum, s) => sum + Math.max(s.value, 0), 0);
  const radius = (size - strokeWidth) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * radius;

  let cumulative = 0;

  return (
    <View style={[styles.wrap, { width: size, height: size }]}>
      <Svg width={size} height={size}>
        <G>
          {/* Track */}
          <Circle
            cx={cx}
            cy={cy}
            r={radius}
            stroke={colors.bgInput}
            strokeWidth={strokeWidth}
            fill="none"
          />
          {total > 0 &&
            data.map((slice, i) => {
              const value = Math.max(slice.value, 0);
              if (value <= 0) return null;
              const fraction = value / total;
              // Start each arc at 12 o'clock, then advance by what came before.
              const rotation = -90 + cumulative * 360;
              cumulative += fraction;
              return (
                <Circle
                  key={`${slice.label}-${i}`}
                  cx={cx}
                  cy={cy}
                  r={radius}
                  stroke={slice.color}
                  strokeWidth={strokeWidth}
                  fill="none"
                  strokeDasharray={`${fraction * circumference} ${circumference}`}
                  strokeLinecap="butt"
                  transform={`rotate(${rotation} ${cx} ${cy})`}
                />
              );
            })}
        </G>
      </Svg>

      {(centerLabel || centerSubLabel) && (
        <View style={styles.center} pointerEvents="none">
          {centerLabel ? (
            <Text style={styles.centerLabel} numberOfLines={1} adjustsFontSizeToFit>
              {centerLabel}
            </Text>
          ) : null}
          {centerSubLabel ? <Text style={styles.centerSubLabel}>{centerSubLabel}</Text> : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    // Keep the centred text inside the donut hole, clear of the ring.
    paddingHorizontal: 38,
  },
  centerLabel: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  centerSubLabel: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 2,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
});
