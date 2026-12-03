import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppRelease } from '../sync/appRelease';
import { spacing, typography, useColors } from '../theme/theme';

interface NewBuildPromptProps {
  release: AppRelease | null;
  onInstall: () => void;
  onLater: () => void;
}

/** Offers a newer build that the in-app update cannot deliver (new native parts). */
export function NewBuildPrompt({ release, onInstall, onLater }: NewBuildPromptProps) {
  const colors = useColors();

  return (
    <Modal visible={release !== null} transparent animationType="fade" onRequestClose={onLater}>
      <View style={[styles.backdrop, { backgroundColor: colors.overlay }]}>
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          <Text style={[styles.title, { color: colors.textPrimary }]} accessibilityRole="header">
            Version {release?.version} is out
          </Text>
          {release?.notes ? (
            <Text style={[styles.subtitle, { color: colors.textPrimary }]}>{release.notes}</Text>
          ) : null}
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            This version needs a fresh install. Tap Install to download it, then open the
            downloaded file. Your progress is kept.
          </Text>
          <Pressable
            onPress={onInstall}
            accessibilityRole="button"
            accessibilityLabel={`Install version ${release?.version ?? ''}`}
            style={({ pressed }) => [
              styles.primary,
              { backgroundColor: colors.accent },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.primaryLabel, { color: colors.onAccent }]}>Install</Text>
          </Pressable>
          <Pressable
            onPress={onLater}
            accessibilityRole="button"
            accessibilityLabel="Later"
            style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
          >
            <Text style={[styles.secondaryLabel, { color: colors.textSecondary }]}>Later</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 28,
    padding: spacing.lg,
    gap: spacing.sm,
    alignItems: 'center',
  },
  title: {
    ...typography.title,
    textAlign: 'center',
  },
  subtitle: {
    ...typography.body,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  primary: {
    width: '100%',
    minHeight: 60,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryLabel: {
    ...typography.heading,
  },
  secondary: {
    width: '100%',
    minHeight: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryLabel: {
    ...typography.body,
  },
  pressed: {
    opacity: 0.7,
  },
});
