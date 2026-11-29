import { endlessCatalogKey } from '../levels/catalogKeys';
import { Level } from '../levels/types';

/**
 * Level resolution with every side effect injected, so it can be tested
 * without SQLite, Supabase or the multi-second generators.
 * `LevelRepository` wires in the real cache, downloader and generators.
 */

export type LevelLoadStep =
  | 'starting'
  | 'connecting'
  | 'checking-cache'
  | 'downloading'
  | 'generating'
  | 'unpacking'
  | 'drawing';

export type DownloadStatus = 'downloaded' | 'up-to-date' | 'exhausted' | 'offline';

export interface DownloadResult {
  status: DownloadStatus;
  levelsAdded: number;
}

export interface LevelSources {
  cache: {
    getLevel(key: number): Promise<Level | null>;
    hasLevel(key: number): Promise<boolean>;
    saveBatch(batchId: string, levels: Level[]): Promise<unknown>;
  };
  downloader: {
    ensureBatch(fromLevel: number): Promise<DownloadResult>;
    fetchBatchStartingAt(startLevel: number): Promise<DownloadResult>;
    ensureEndlessBatch(sLevelIndex: number): Promise<DownloadResult>;
  };
  /** False when the build has no cloud catalog credentials at all. */
  isCatalogConfigured(): boolean;
  /** Highest campaign board known from the cloud or the cache. */
  campaignCeiling(): Promise<number | null>;
  generateCampaign(levelNumber: number): Level;
  generateEndless(sLevelIndex: number): Level;
  firstCampaignLevel: number;
  lastCampaignLevel: number;
  /** A download slower than this counts as offline. */
  downloadTimeoutMs?: number;
}

export type CampaignOutcome =
  | { kind: 'found'; level: Level; fromCache: boolean }
  /** The board may exist in the cloud, but the server could not be reached. */
  | { kind: 'offline' }
  /** The cloud catalog answered and this board is not in it. */
  | { kind: 'missing' };

export interface LevelRequest {
  /** Next campaign board to serve, or null once the campaign is finished. */
  curatedLevel: number | null;
  /** Position in the infinite procedural tier. */
  sLevelIndex: number;
  onStep?: (step: LevelLoadStep) => void;
}

export interface ResolvedLevel {
  level: Level | null;
  /** True when the campaign is finished and the endless tier took over. */
  usedFallback: boolean;
  /** True when a campaign board could not be fetched because the phone is offline. */
  offline?: boolean;
  error?: string;
}

export const OFFLINE_MESSAGE =
  "This puzzle hasn't been downloaded yet. Check your connection and try again.";
export const FAILED_MESSAGE = 'Something went wrong while loading this puzzle.';

const DEFAULT_DOWNLOAD_TIMEOUT_MS = 10_000;

export async function getNextLevel(
  sources: LevelSources,
  request: LevelRequest,
): Promise<ResolvedLevel> {
  const { curatedLevel, sLevelIndex, onStep } = request;
  const step = (next: LevelLoadStep) => onStep?.(next);

  try {
    step('starting');

    if (
      curatedLevel !== null &&
      curatedLevel >= sources.firstCampaignLevel &&
      curatedLevel <= sources.lastCampaignLevel
    ) {
      const outcome = await resolveCampaign(sources, curatedLevel, step);
      if (outcome.kind === 'found') return { level: outcome.level, usedFallback: false };
      if (outcome.kind === 'offline') {
        // Never end the campaign just because the phone is offline.
        return { level: null, usedFallback: false, offline: true, error: OFFLINE_MESSAGE };
      }
    }

    const level = await resolveEndless(sources, sLevelIndex, step);
    return { level, usedFallback: curatedLevel !== null };
  } catch {
    return { level: null, usedFallback: false, error: FAILED_MESSAGE };
  }
}

export async function resolveCampaign(
  sources: LevelSources,
  levelNumber: number,
  step: (next: LevelLoadStep) => void = () => {},
): Promise<CampaignOutcome> {
  step('checking-cache');
  const cached = await sources.cache.getLevel(levelNumber);
  if (cached) {
    step('unpacking');
    return { kind: 'found', level: cached, fromCache: true };
  }

  let status: DownloadStatus = 'exhausted';
  if (sources.isCatalogConfigured()) {
    step('connecting');
    status = (await withTimeout(sources, () => sources.downloader.ensureBatch(levelNumber))).status;
    let downloaded = await sources.cache.getLevel(levelNumber);
    if (!downloaded && status !== 'offline') {
      // ensureBatch can report "up to date" while this one board is absent.
      step('downloading');
      status = (
        await withTimeout(sources, () => sources.downloader.fetchBatchStartingAt(levelNumber))
      ).status;
      downloaded = await sources.cache.getLevel(levelNumber);
    }
    if (downloaded) {
      step('unpacking');
      return { kind: 'found', level: downloaded, fromCache: false };
    }
  }

  // Only invent a local campaign board for a hole inside the known catalog.
  const ceiling = await sources.campaignCeiling();
  if (ceiling !== null && levelNumber <= ceiling) {
    try {
      step('generating');
      const level = await runSoon(() => sources.generateCampaign(levelNumber));
      return { kind: 'found', level, fromCache: false };
    } catch {
      // Fall through to the offline / missing answer below.
    }
  }

  return status === 'offline' ? { kind: 'offline' } : { kind: 'missing' };
}

/** Cache first, then a PX upload from the cloud, then generation on the phone. */
export async function resolveEndless(
  sources: LevelSources,
  sLevelIndex: number,
  step: (next: LevelLoadStep) => void = () => {},
): Promise<Level> {
  const key = endlessCatalogKey(sLevelIndex);

  step('checking-cache');
  const cached = await sources.cache.getLevel(key);
  if (cached) {
    step('unpacking');
    return cached;
  }

  if (sources.isCatalogConfigured()) {
    step('connecting');
    await withTimeout(sources, () => sources.downloader.ensureEndlessBatch(sLevelIndex));
    const downloaded = await sources.cache.getLevel(key);
    if (downloaded) {
      step('unpacking');
      return downloaded;
    }
  }

  // Yield first so the loading screen can paint "Building puzzle…" before the
  // generator holds the JS thread for a few seconds.
  step('generating');
  const generated = await runSoon(() => sources.generateEndless(sLevelIndex));
  step('unpacking');
  try {
    await sources.cache.saveBatch(`endless-local-${sLevelIndex}`, [generated]);
  } catch {
    // The board still plays; it is just rebuilt next time.
  }
  return generated;
}

/** Makes sure the board after `sLevelIndex` is ready before the player gets there. */
export async function prefetchEndless(sources: LevelSources, sLevelIndex: number): Promise<void> {
  try {
    const next = sLevelIndex + 1;
    const key = endlessCatalogKey(next);
    if (await sources.cache.hasLevel(key)) return;
    if (sources.isCatalogConfigured()) {
      await withTimeout(sources, () => sources.downloader.ensureEndlessBatch(next));
      if (await sources.cache.hasLevel(key)) return;
    }
    const generated = await runSoon(() => sources.generateEndless(next));
    await sources.cache.saveBatch(`endless-local-${next}`, [generated]);
  } catch {
    // The next board still loads when the player reaches it.
  }
}

/** A thrown or slow download counts as offline instead of hanging the load screen. */
async function withTimeout(
  sources: LevelSources,
  run: () => Promise<DownloadResult>,
): Promise<DownloadResult> {
  const offline: DownloadResult = { status: 'offline', levelsAdded: 0 };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run(),
      new Promise<DownloadResult>((resolve) => {
        timer = setTimeout(
          () => resolve(offline),
          sources.downloadTimeoutMs ?? DEFAULT_DOWNLOAD_TIMEOUT_MS,
        );
      }),
    ]);
  } catch {
    return offline;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Runs heavy synchronous work on the next tick and turns a throw into a rejection. */
function runSoon<T>(work: () => T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    setTimeout(() => {
      try {
        resolve(work());
      } catch (error) {
        reject(error);
      }
    }, 0);
  });
}
