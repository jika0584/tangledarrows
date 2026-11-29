import { Level, formatSLevelId } from '../levels/types';
import { FIRST_CURATED_LEVEL, LAST_CURATED_LEVEL, generateCuratedLevel } from '../procedural/CuratedGenerator';
import { generateSLevel } from '../procedural/SLevelGenerator';
import { useCatalogStamp } from '../store/catalogStamp';
import { BatchDownloader } from './BatchDownloader';
import {
  CampaignOutcome,
  LevelRequest,
  LevelSources,
  ResolvedLevel,
  getNextLevel as resolveNextLevel,
  prefetchEndless,
  resolveCampaign as resolveCampaignBoard,
} from './levelResolver';
import { LocalCache } from './LocalCache';
import { isSupabaseConfigured } from './supabaseClient';

export type { LevelLoadStep, LevelRequest, ResolvedLevel, CampaignOutcome } from './levelResolver';

const sources: LevelSources = {
  cache: LocalCache,
  downloader: BatchDownloader,
  isCatalogConfigured: isSupabaseConfigured,
  campaignCeiling,
  generateCampaign: (levelNumber) => generateCuratedLevel(levelNumber, { seedAttempts: 1 }),
  generateEndless: (sLevelIndex) => generateSLevel(sLevelIndex),
  firstCampaignLevel: FIRST_CURATED_LEVEL,
  lastCampaignLevel: LAST_CURATED_LEVEL,
};

/**
 * Single entry point the game screen uses to obtain a level.
 *
 * Campaign boards come from the cloud catalog. Endless boards come from the
 * cache, then from PX uploads in the cloud, then from the generator on the
 * phone, and are stored locally so Continue does not rebuild them.
 * The decisions live in `levelResolver.ts`; this object wires in the real
 * cache, downloader and generators.
 */
export const LevelRepository = {
  async getNextLevel(request: LevelRequest): Promise<ResolvedLevel> {
    const resolved = await resolveNextLevel(sources, request);
    if (resolved.level) {
      if (resolved.level.source === 'curated') {
        const levelNumber = parseInt(resolved.level.id, 10);
        if (!Number.isNaN(levelNumber)) void this.prefetch(levelNumber);
      } else {
        void prefetchEndless(sources, request.sLevelIndex);
      }
    }
    return resolved;
  },

  /** Campaign board only; never falls back to Endless. Used by the stage preview. */
  async resolveCampaign(levelNumber: number): Promise<CampaignOutcome> {
    try {
      return await resolveCampaignBoard(sources, levelNumber);
    } catch {
      return { kind: 'offline' };
    }
  },

  async prefetchEndless(sLevelIndex: number): Promise<void> {
    await prefetchEndless(sources, sLevelIndex);
  },

  /**
   * Silent launch sync. Fills the cache from the player's current campaign
   * position, then tries one extra batch beyond whatever is already stored so
   * newly uploaded puzzles show up without a UI or a loading gate.
   */
  async syncOnLaunch(curatedLevel: number | null, _sLevelIndex = 1): Promise<void> {
    await this.syncCatalog(curatedLevel, { forceCurrentWindow: false });
  },

  /**
   * Manual refresh. Re-reads the player's current window so replaced rows are
   * noticed, then pulls anything sitting past the cache.
   */
  async syncNow(curatedLevel: number | null): Promise<{ changed: number }> {
    return this.syncCatalog(curatedLevel, { forceCurrentWindow: true });
  },

  /**
   * Downloads every remaining curated batch from the campaign start, then
   * reports how far the cloud catalog currently goes.
   */
  async syncFullCatalog(): Promise<{ highest: number | null; error?: string }> {
    const remote = await BatchDownloader.highestRemoteLevel();

    try {
      if (isSupabaseConfigured()) {
        let start = FIRST_CURATED_LEVEL;
        for (let i = 0; i < 40; i++) {
          const result = await BatchDownloader.fetchBatchStartingAt(start);
          if (result.status !== 'downloaded' || !result.manifest) break;
          start = result.manifest.endLevel + 1;
        }
      }
    } catch {
      // Picker still lists the remote high-water mark even if payloads lag.
    }

    const cached = await LocalCache.highestCachedLevel();
    const highest = Math.max(cached ?? 0, remote.highest ?? 0);
    await useCatalogStamp.getState().recordHighest(highest > 0 ? highest : null);
    return {
      highest: highest > 0 ? highest : null,
      error: remote.error,
    };
  },

  async syncCatalog(
    curatedLevel: number | null,
    opts: { forceCurrentWindow: boolean },
  ): Promise<{ changed: number }> {
    if (!isSupabaseConfigured()) return { changed: 0 };

    try {
      const from =
        curatedLevel === null ? FIRST_CURATED_LEVEL : Math.max(curatedLevel, FIRST_CURATED_LEVEL);

      let changed = 0;
      if (opts.forceCurrentWindow) {
        const current = await BatchDownloader.fetchBatchStartingAt(from);
        changed += current.levelsAdded;
      } else {
        const current = await BatchDownloader.ensureBatch(from);
        changed += current.levelsAdded;
      }

      const highest = await LocalCache.highestCachedLevel();
      if (highest !== null && highest >= from) {
        const ahead = await BatchDownloader.fetchBatchStartingAt(highest + 1);
        changed += ahead.levelsAdded;
      }

      await rememberCatalogExtent();
      return { changed };
    } catch {
      return { changed: 0 };
    }
  },

  /** Warms the next campaign batch in the background; failures are non-fatal. */
  async prefetch(currentLevel: number): Promise<void> {
    try {
      await BatchDownloader.ensureBatch(currentLevel + 1);
    } catch {
      // Offline play continues from cache.
    }
  },

  /** Called after a win to reclaim storage from finished levels. */
  async onLevelCompleted(levelId: string): Promise<void> {
    try {
      if (levelId.startsWith('S')) {
        const index = parseInt(levelId.slice(1), 10);
        if (Number.isNaN(index)) return;
        await BatchDownloader.purgeCompletedEndless(index);
        await this.prefetchEndless(index);
        return;
      }

      const levelNumber = parseInt(levelId, 10);
      if (Number.isNaN(levelNumber)) return;
      await BatchDownloader.purgeCompleted(levelNumber);
      await BatchDownloader.ensureBatch(levelNumber + 1);
    } catch {
      // Cleanup and prefetch are best-effort.
    }
  },

  /** Deterministic by default; pass `randomize` to get a fresh layout for this index. */
  getSLevel(index: number, randomize = false): Level {
    const level = generateSLevel(
      index,
      undefined,
      randomize ? { forceRandomize: true } : undefined,
    );
    return { ...level, id: formatSLevelId(index) };
  },
};

async function campaignCeiling(): Promise<number | null> {
  const stamped = useCatalogStamp.getState().highestCampaign;
  const cached = await LocalCache.highestCachedLevel();
  const highest = Math.max(stamped ?? 0, cached ?? 0);
  return highest > 0 ? highest : null;
}

async function rememberCatalogExtent(): Promise<void> {
  const remote = await BatchDownloader.highestRemoteLevel();
  const cached = await LocalCache.highestCachedLevel();
  const highest = Math.max(cached ?? 0, remote.highest ?? 0);
  await useCatalogStamp.getState().recordHighest(highest > 0 ? highest : null);
}
