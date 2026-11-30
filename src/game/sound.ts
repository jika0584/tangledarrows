import { AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { useSettingsStore } from '../store/settingsStore';

/**
 * Sound effects. Files are synthesised by scripts/generateSounds.ts.
 * Players are created on first use and reused; every call is best-effort so a
 * missing audio device never interrupts play.
 */
export type SoundName = 'escape' | 'blocked' | 'hint' | 'win';

const ESCAPE_SOURCES = [
  require('../../assets/sounds/escape1.wav'),
  require('../../assets/sounds/escape2.wav'),
  require('../../assets/sounds/escape3.wav'),
  require('../../assets/sounds/escape4.wav'),
  require('../../assets/sounds/escape5.wav'),
  require('../../assets/sounds/escape6.wav'),
];

const SOURCES: Record<Exclude<SoundName, 'escape'>, number> = {
  blocked: require('../../assets/sounds/blocked.wav'),
  hint: require('../../assets/sounds/hint.wav'),
  win: require('../../assets/sounds/win.wav'),
};

const players = new Map<string, AudioPlayer>();
let modeSet = false;

function playerFor(key: string, source: number): AudioPlayer | null {
  try {
    let player = players.get(key);
    if (!player) {
      player = createAudioPlayer(source);
      players.set(key, player);
    }
    return player;
  } catch {
    return null;
  }
}

function start(key: string, source: number): void {
  if (!useSettingsStore.getState().soundEnabled) return;
  if (!modeSet) {
    modeSet = true;
    // Respect the phone's silent switch and leave the player's music playing.
    void setAudioModeAsync({
      playsInSilentMode: false,
      interruptionMode: 'mixWithOthers',
      shouldPlayInBackground: false,
    }).catch(() => {});
  }
  const player = playerFor(key, source);
  if (!player) return;
  try {
    void player
      .seekTo(0)
      .then(() => player.play())
      .catch(() => {});
  } catch {
    // Best-effort.
  }
}

/** `combo` picks a rising note: the 1st escape in a streak is the lowest. */
export function playSound(name: SoundName, combo = 1): void {
  if (name === 'escape') {
    const step = Math.max(1, Math.min(ESCAPE_SOURCES.length, combo));
    start(`escape${step}`, ESCAPE_SOURCES[step - 1]);
    return;
  }
  start(name, SOURCES[name]);
}
