import * as SQLite from 'expo-sqlite';
import { catalogKeyFromLevelId } from '../levels/catalogKeys';
import { Level } from '../levels/types';
import { parseLevel } from '../levels/parser';

const DB_NAME = 'amaze-escape.db';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync(DB_NAME).then(async (db) => {
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS levels (
          id TEXT PRIMARY KEY NOT NULL,
          level_number INTEGER NOT NULL,
          batch_id TEXT NOT NULL,
          payload TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_levels_number ON levels (level_number);
        CREATE INDEX IF NOT EXISTS idx_levels_batch ON levels (batch_id);
      `);
      return db;
    });
  }
  return dbPromise;
}

export interface BatchSaveResult {
  /** Rows that were inserted or whose payload actually changed. */
  changed: number;
  /** Cleared boards whose payload was replaced (true regenerations only). */
  regeneratedLevelNumbers: number[];
}

/**
 * On-device store for downloaded curated levels.
 * Only the active batch is retained — cleared batches are purged so the install
 * footprint stays small no matter how far the player progresses.
 */
export const LocalCache = {
  /**
   * Writes a batch. Returns how many rows were new or actually different so
   * callers can stamp an update date only when content changed.
   * With `keepExisting`, rows already on the phone are left alone, so a board
   * the player may have started is never swapped for a different layout.
   */
  async saveBatch(
    batchId: string,
    levels: Level[],
    options: { keepExisting?: boolean } = {},
  ): Promise<BatchSaveResult> {
    const db = await getDb();
    let changed = 0;
    const regeneratedLevelNumbers: number[] = [];
    await db.withTransactionAsync(async () => {
      for (const level of levels) {
        const payload = JSON.stringify(level);
        let levelNumber: number;
        try {
          levelNumber = catalogKeyFromLevelId(level.id);
        } catch {
          continue;
        }
        const existing = await db.getFirstAsync<{ payload: string }>(
          'SELECT payload FROM levels WHERE id = ? LIMIT 1',
          level.id,
        );
        if (existing?.payload === payload) continue;
        if (existing && options.keepExisting) continue;
        if (existing && existing.payload !== payload && Number.isFinite(levelNumber)) {
          regeneratedLevelNumbers.push(levelNumber);
        }
        await db.runAsync(
          'INSERT OR REPLACE INTO levels (id, level_number, batch_id, payload) VALUES (?, ?, ?, ?)',
          level.id,
          levelNumber,
          batchId,
          payload,
        );
        changed++;
      }
    });
    return { changed, regeneratedLevelNumbers };
  },

  async getLevel(levelNumber: number): Promise<Level | null> {
    const db = await getDb();
    const row = await db.getFirstAsync<{ payload: string }>(
      'SELECT payload FROM levels WHERE level_number = ? LIMIT 1',
      levelNumber,
    );
    if (!row) return null;

    try {
      return parseLevel(JSON.parse(row.payload));
    } catch {
      // Drop unreadable rows so the next sync can replace them.
      await db.runAsync('DELETE FROM levels WHERE level_number = ?', levelNumber);
      return null;
    }
  },

  async hasLevel(levelNumber: number): Promise<boolean> {
    const db = await getDb();
    const row = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) as count FROM levels WHERE level_number = ?',
      levelNumber,
    );
    return (row?.count ?? 0) > 0;
  },

  /** Deletes finished campaign boards. Endless rows (negative keys) stay put. */
  async purgeCompletedBelow(levelNumber: number): Promise<number> {
    const db = await getDb();
    const result = await db.runAsync(
      'DELETE FROM levels WHERE level_number > 0 AND level_number < ?',
      levelNumber,
    );
    return result.changes ?? 0;
  },

  /** Drops endless boards the player has already left behind. */
  async purgeCompletedEndless(sLevelIndex: number, keepBehind = 2): Promise<number> {
    const db = await getDb();
    const keepFrom = Math.max(1, sLevelIndex - keepBehind);
    const result = await db.runAsync(
      'DELETE FROM levels WHERE level_number < 0 AND level_number > ?',
      -keepFrom,
    );
    return result.changes ?? 0;
  },

  async highestCachedLevel(): Promise<number | null> {
    const db = await getDb();
    const row = await db.getFirstAsync<{ maxLevel: number | null }>(
      'SELECT MAX(level_number) as maxLevel FROM levels WHERE level_number > 0',
    );
    return row?.maxLevel ?? null;
  },

  async countCached(): Promise<number> {
    const db = await getDb();
    const row = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) as count FROM levels',
    );
    return row?.count ?? 0;
  },

  async clear(): Promise<void> {
    const db = await getDb();
    await db.execAsync('DELETE FROM levels');
  },
};
