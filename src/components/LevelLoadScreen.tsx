import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { LevelLoadStep } from '../sync/LevelRepository';
import { MIN_TOUCH_TARGET, spacing, typography, useColors } from '../theme/theme';

export const LOAD_STEP_LABEL: Record<LevelLoadStep, string> = {
  starting: 'Starting…',
  connecting: 'Connecting…',
  'checking-cache': 'Checking saved puzzles…',
  downloading: 'Downloading puzzle…',
  generating: 'Building puzzle…',
  unpacking: 'Loading puzzle…',
  drawing: 'Drawing arrows…',
};

interface LevelLoadScreenProps {
  step: LevelLoadStep;
  overlay?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

export function LevelLoadScreen({ step, overlay = false, error, onRetry }: LevelLoadScreenProps) {
  const colors = useColors();
  const title = error ? 'Could not load this puzzle' : 'Preparing your maze';
  const titleColor = overlay ? colors.onAccent : colors.textPrimary;
  const detailColor = overlay ? colors.onAccent : colors.textSecondary;

  return (
    <View
      style={[
        overlay ? styles.overlay : styles.fill,
        { backgroundColor: overlay ? colors.overlay : colors.background },
      ]}
      pointerEvents={overlay && !error ? 'none' : 'auto'}
    >
      {error ? null : <ActivityIndicator size="large" color={colors.arrow} />}
      <Text style={[styles.label, { color: titleColor }]}>{title}</Text>
      {!error ? (
        <Text style={[styles.step, { color: detailColor }]}>{LOAD_STEP_LABEL[step]}</Text>
      ) : null}
      {error ? (
        <>
          <Text style={[styles.detail, { color: colors.textSecondary }]}>{error}</Text>
          {onRetry ? (
            <Pressable
              onPress={onRetry}
              accessibilityRole="button"
              accessibilityLabel="Retry"
              style={({ pressed }) => [
                styles.retry,
                { backgroundColor: colors.accent },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.retryLabel, { color: colors.onAccent }]}>Retry</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.lg,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    zIndex: 40,
  },
  label: {
    ...typography.heading,
    textAlign: 'center',
  },
  step: {
    ...typography.body,
    textAlign: 'center',
  },
  detail: {
    ...typography.body,
    textAlign: 'center',
  },
  retry: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.lg,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  retryLabel: {
    ...typography.heading,
  },
  pressed: {
    opacity: 0.7,
  },
});
