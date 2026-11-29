import { endlessCatalogKey } from '../../levels/catalogKeys';
import { Level, formatSLevelId } from '../../levels/types';
import {
  DownloadResult,
  LevelSources,
  getNextLevel,
  prefetchEndless,
  resolveCampaign,
} from '../levelResolver';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function board(id: string, source: Level['source']): Level {
  return {
    id,
    source,
    version: 1,
    grid: { rows: 1, cols: 1, matrix: [[0]] },
    arrows: [],
    metadata: { arrowCount: 0 },
  } as unknown as Level;
}

function keyOf(level: Level): number {
  const endless = /^S(\d+)$/.exec(level.id);
  return endless ? endlessCatalogKey(parseInt(endless[1], 10)) : parseInt(level.id, 10);
}

interface FakeOptions {
  cached?: Level[];
  cloud?: Level[];
  online?: boolean;
  configured?: boolean;
  ceiling?: number | null;
  hangDownloads?: boolean;
  cacheThrows?: boolean;
  generatorThrows?: boolean;
}

function fake(options: FakeOptions = {}) {
  const store = new Map<number, Level>();
  for (const level of options.cached ?? []) store.set(keyOf(level), level);
  const cloud = new Map<number, Level>();
  for (const level of options.cloud ?? []) cloud.set(keyOf(level), level);
  const calls = { generatedEndless: [] as number[], generatedCampaign: [] as number[], endlessDownloads: 0 };
  const online = options.online ?? true;

  const download = async (keys: number[]): Promise<DownloadResult> => {
    if (options.hangDownloads) return new Promise<DownloadResult>(() => {});
    if (!online) return { status: 'offline', levelsAdded: 0 };
    const found = keys.filter((key) => cloud.has(key));
    if (found.length === 0) return { status: 'exhausted', levelsAdded: 0 };
    let added = 0;
    for (const key of found) {
      if (!store.has(key)) {
        store.set(key, cloud.get(key)!);
        added++;
      }
    }
    return { status: 'downloaded', levelsAdded: added };
  };
  const range = (from: number, step: number) => Array.from({ length: 25 }, (_, i) => from + i * step);

  const sources: LevelSources = {
    cache: {
      getLevel: async (key) => {
        if (options.cacheThrows) throw new Error('disk I/O error');
        return store.get(key) ?? null;
      },
      hasLevel: async (key) => store.has(key),
      saveBatch: async (_id, levels) => {
        for (const level of levels) store.set(keyOf(level), level);
      },
    },
    downloader: {
      ensureBatch: (from) => download(range(from, 1)),
      fetchBatchStartingAt: (from) => download(range(from, 1)),
      ensureEndlessBatch: (index) => {
        calls.endlessDownloads++;
        return download(range(endlessCatalogKey(index), -1));
      },
    },
    isCatalogConfigured: () => options.configured ?? true,
    campaignCeiling: async () => options.ceiling ?? null,
    generateCampaign: (n) => {
      calls.generatedCampaign.push(n);
      return board(String(n), 'curated');
    },
    generateEndless: (index) => {
      if (options.generatorThrows) throw new Error('generator failed');
      calls.generatedEndless.push(index);
      return board(formatSLevelId(index), 'procedural');
    },
    firstCampaignLevel: 1,
    lastCampaignLevel: 9999,
    downloadTimeoutMs: 50,
  };
  return { sources, store, calls };
}

const tests: Array<[string, () => Promise<void>]> = [
  ['a cached campaign board loads without the network', async () => {
    const { sources } = fake({ cached: [board('3', 'curated')], online: false });
    const result = await getNextLevel(sources, { curatedLevel: 3, sLevelIndex: 1 });
    assert(result.level?.id === '3', `expected board 3, got ${result.level?.id}`);
    assert(!result.usedFallback, 'a found board must not end the campaign');
  }],
  ['a campaign board is downloaded when it is not cached', async () => {
    const { sources } = fake({ cloud: [board('4', 'curated')] });
    const result = await getNextLevel(sources, { curatedLevel: 4, sLevelIndex: 1 });
    assert(result.level?.id === '4', `expected board 4, got ${result.level?.id}`);
  }],
  ['offline with an uncached board shows an error instead of ending the campaign', async () => {
    const { sources, calls } = fake({ online: false });
    const result = await getNextLevel(sources, { curatedLevel: 11, sLevelIndex: 1 });
    assert(result.level === null, 'no board should be invented');
    assert(result.offline === true, 'the result should say the phone is offline');
    assert(!result.usedFallback, 'offline must not mark the campaign finished');
    assert(typeof result.error === 'string', 'the load screen needs an error to show Retry');
    assert(calls.generatedEndless.length === 0, 'no endless board should be built');
  }],
  ['a download that never answers counts as offline', async () => {
    const { sources } = fake({ hangDownloads: true });
    const result = await getNextLevel(sources, { curatedLevel: 11, sLevelIndex: 1 });
    assert(result.offline === true, 'a hung download should time out as offline');
  }],
  ['offline inside the known catalog still builds the missing board', async () => {
    const { sources, calls } = fake({ online: false, ceiling: 20 });
    const result = await getNextLevel(sources, { curatedLevel: 12, sLevelIndex: 1 });
    assert(result.level?.id === '12', `expected a local board 12, got ${result.level?.id}`);
    assert(calls.generatedCampaign.includes(12), 'board 12 should be generated');
  }],
  ['past the end of the cloud catalog, Endless takes over and the campaign ends', async () => {
    const { sources } = fake({ cloud: [board('10', 'curated')] });
    const result = await getNextLevel(sources, { curatedLevel: 11, sLevelIndex: 2 });
    assert(result.level?.id === 'S2', `expected S2, got ${result.level?.id}`);
    assert(result.usedFallback, 'the campaign should be marked finished');
  }],
  ['a build without cloud settings plays Endless', async () => {
    const { sources } = fake({ configured: false });
    const result = await getNextLevel(sources, { curatedLevel: 1, sLevelIndex: 1 });
    assert(result.level?.id === 'S1', `expected S1, got ${result.level?.id}`);
  }],
  ['an endless board uploaded by PX is used instead of generating one', async () => {
    const { sources, calls } = fake({ cloud: [board('S7', 'procedural')] });
    const result = await getNextLevel(sources, { curatedLevel: null, sLevelIndex: 7 });
    assert(result.level?.id === 'S7', `expected S7, got ${result.level?.id}`);
    assert(calls.generatedEndless.length === 0, 'S7 should not be generated');
  }],
  ['an endless board is generated and cached when the cloud has none', async () => {
    const { sources, store, calls } = fake();
    const result = await getNextLevel(sources, { curatedLevel: null, sLevelIndex: 5 });
    assert(result.level?.id === 'S5', `expected S5, got ${result.level?.id}`);
    assert(calls.generatedEndless.includes(5), 'S5 should be generated');
    assert(store.has(endlessCatalogKey(5)), 'S5 should be cached for Continue');
  }],
  ['offline Endless still generates', async () => {
    const { sources } = fake({ online: false });
    const result = await getNextLevel(sources, { curatedLevel: null, sLevelIndex: 3 });
    assert(result.level?.id === 'S3', `expected S3, got ${result.level?.id}`);
  }],
  ['a storage error ends with an error, not an endless spinner', async () => {
    const { sources } = fake({ cacheThrows: true });
    const result = await getNextLevel(sources, { curatedLevel: 2, sLevelIndex: 1 });
    assert(result.level === null && typeof result.error === 'string', 'expected an error result');
  }],
  ['a generator error ends with an error, not an endless spinner', async () => {
    const { sources } = fake({ online: false, generatorThrows: true });
    const result = await getNextLevel(sources, { curatedLevel: null, sLevelIndex: 3 });
    assert(result.level === null && typeof result.error === 'string', 'expected an error result');
  }],
  ['prefetch takes the next endless board from the cloud when it is there', async () => {
    const { sources, store, calls } = fake({ cloud: [board('S4', 'procedural')] });
    await prefetchEndless(sources, 3);
    assert(store.has(endlessCatalogKey(4)), 'S4 should be cached');
    assert(calls.generatedEndless.length === 0, 'S4 should not be generated');
  }],
  ['prefetch does nothing when the next board is already cached', async () => {
    const { sources, calls } = fake({ cached: [board('S4', 'procedural')] });
    await prefetchEndless(sources, 3);
    assert(calls.endlessDownloads === 0 && calls.generatedEndless.length === 0, 'no work expected');
  }],
  ['the stage preview never falls back to Endless', async () => {
    const { sources, calls } = fake({ cloud: [board('10', 'curated')] });
    const outcome = await resolveCampaign(sources, 50);
    assert(outcome.kind === 'missing', `expected missing, got ${outcome.kind}`);
    assert(calls.generatedEndless.length === 0, 'no endless board should be built');
  }],
];

void (async () => {
  let failed = 0;
  for (const [name, run] of tests) {
    try {
      await run();
      console.log(`  PASS  ${name}`);
    } catch (error) {
      failed++;
      console.log(`  FAIL  ${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failed > 0) {
    console.log(`\n${failed} level-loading check(s) failed`);
    process.exit(1);
  }
  console.log('\nAll level-loading checks passed');
})();
