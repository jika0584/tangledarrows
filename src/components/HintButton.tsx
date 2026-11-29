import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { MIN_TOUCH_TARGET, useColors } from '../theme/theme';

interface HintButtonProps {
  /** True while a hinted arrow is lit on the board. */
  active: boolean;
  disabled?: boolean;
  onPress: () => void;
}

/**
 * Floating hint button, stacked above the ruler toggle. Each press lights one
 * arrow that can leave right now and brings it into view.
 */
export function HintButton({ active, disabled = false, onPress }: HintButtonProps) {
  const colors = useColors();
  const tint = active ? colors.onAccent : colors.arrow;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityLabel="Hint"
      accessibilityHint="Highlights one arrow that can leave the board now. Each hint costs 100 points."
      hitSlop={12}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: active ? colors.arrowHint : colors.rulerInactive },
        (pressed || disabled) && styles.pressed,
      ]}
    >
      <LightBulb tint={tint} />
    </Pressable>
  );
}

/** A bulb: a round glass over a small two-line base. */
function LightBulb({ tint }: { tint: string }) {
  return (
    <View style={styles.icon}>
      <View style={[styles.glass, { borderColor: tint }]} />
      <View style={[styles.base, { backgroundColor: tint }]} />
      <View style={[styles.baseSmall, { backgroundColor: tint }]} />
    </View>
  );
}

const SIZE = Math.max(MIN_TOUCH_TARGET + 8, 56);

const styles = StyleSheet.create({
  button: {
    position: 'absolute',
    right: 16,
    bottom: 16 + SIZE + 12,
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#123543',
    shadowOpacity: 0.22,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  pressed: {
    opacity: 0.6,
  },
  icon: {
    width: 26,
    height: 28,
    alignItems: 'center',
  },
  glass: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2.5,
  },
  base: {
    width: 9,
    height: 2.5,
    borderRadius: 1,
    marginTop: 2,
  },
  baseSmall: {
    width: 6,
    height: 2.5,
    borderRadius: 1,
    marginTop: 1.5,
  },
});
