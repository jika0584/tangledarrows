import { useCallback, useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { AppRelease, pickNewerRelease, shouldAskAgain } from './appRelease';
import { getSupabase } from './supabaseClient';

const DISMISSED_KEY = 'amaze-escape/release-dismissed/v1';

/**
 * Release builds only: on launch, looks for a newer installable build in
 * `app_releases` and offers to download it. Offline or a missing table just
 * means no prompt.
 */
export function useNewBuildPrompt(enabled: boolean): {
  release: AppRelease | null;
  install: () => void;
  later: () => void;
} {
  const [release, setRelease] = useState<AppRelease | null>(null);

  useEffect(() => {
    if (!enabled || __DEV__ || Platform.OS !== 'android') return;
    const installed = Constants.expoConfig?.version;
    const supabase = getSupabase();
    if (!installed || !supabase) return;

    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('app_releases')
          .select('version, download_url, notes')
          .eq('platform', 'android');
        if (error || !data) return;
        const newer = pickNewerRelease(data, installed);
        if (!newer) return;
        const raw = await AsyncStorage.getItem(DISMISSED_KEY);
        const dismissed = raw ? (JSON.parse(raw) as { version: string; at: number }) : null;
        if (!cancelled && shouldAskAgain(newer, dismissed, Date.now())) setRelease(newer);
      } catch {
        // No prompt this launch.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled]);

  const install = useCallback(() => {
    if (!release) return;
    // The browser downloads the APK; opening it from the notification installs
    // it over this one, keeping progress.
    void Linking.openURL(release.downloadUrl).catch(() => {});
    setRelease(null);
  }, [release]);

  const later = useCallback(() => {
    if (release) {
      void AsyncStorage.setItem(
        DISMISSED_KEY,
        JSON.stringify({ version: release.version, at: Date.now() }),
      ).catch(() => {});
    }
    setRelease(null);
  }, [release]);

  return { release, install, later };
}
