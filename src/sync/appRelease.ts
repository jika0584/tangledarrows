/**
 * Newer native builds. An OTA update cannot add native code (such as sound),
 * so when a build needs a fresh install the `app_releases` table lists it and
 * the app offers to download it.
 */

export interface AppRelease {
  version: string;
  downloadUrl: string;
  notes: string | null;
}

/** Parses "1.2.3"; anything else is null. */
export function parseVersion(version: string): [number, number, number] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** True when `candidate` is a strictly newer version than `installed`. */
export function isNewerVersion(candidate: string, installed: string): boolean {
  const a = parseVersion(candidate);
  const b = parseVersion(installed);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

/** The newest listed release that is newer than the installed version, if any. */
export function pickNewerRelease(
  rows: ReadonlyArray<{ version: unknown; download_url: unknown; notes?: unknown }>,
  installed: string,
): AppRelease | null {
  let best: AppRelease | null = null;
  for (const row of rows) {
    if (typeof row.version !== 'string' || typeof row.download_url !== 'string') continue;
    if (!row.download_url.startsWith('https://')) continue;
    if (!isNewerVersion(row.version, installed)) continue;
    if (best && !isNewerVersion(row.version, best.version)) continue;
    best = {
      version: row.version,
      downloadUrl: row.download_url,
      notes: typeof row.notes === 'string' && row.notes.trim() ? row.notes.trim() : null,
    };
  }
  return best;
}

/** After "Later", ask again once this much time has passed. */
export const RELEASE_SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;

export function shouldAskAgain(
  release: AppRelease,
  dismissed: { version: string; at: number } | null,
  now: number,
): boolean {
  if (!dismissed) return true;
  if (dismissed.version !== release.version) return true;
  return now - dismissed.at >= RELEASE_SNOOZE_MS;
}
