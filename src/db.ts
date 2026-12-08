import Dexie, { type EntityTable } from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { DEFAULT_SETTINGS, type Asset, type HistoryPoint, type Quote, type Settings, type Tx } from './types';

export const db = new Dexie('cartera') as Dexie & {
  assets: EntityTable<Asset, 'id'>;
  txs: EntityTable<Tx, 'id'>;
  quotes: EntityTable<Quote, 'key'>;
  settings: EntityTable<Settings, 'id'>;
  history: EntityTable<HistoryPoint, 'date'>;
};

db.version(1).stores({
  assets: 'id, ticker',
  txs: 'id, assetId, kind, date',
  quotes: 'key',
  settings: 'id',
  history: 'date',
});

export function newId(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export interface AppData {
  assets: Asset[];
  txs: Tx[];
  quotes: Quote[];
  settings: Settings;
  history: HistoryPoint[];
}

export function useAppData(): AppData | undefined {
  return useLiveQuery(async () => {
    const [assets, txs, quotes, settings, history] = await Promise.all([
      db.assets.toArray(),
      db.txs.toArray(),
      db.quotes.toArray(),
      db.settings.get('main'),
      db.history.orderBy('date').toArray(),
    ]);
    return { assets, txs, quotes, settings: { ...DEFAULT_SETTINGS, ...settings }, history };
  });
}

export async function saveSettings(patch: Partial<Settings>) {
  const cur = (await db.settings.get('main')) ?? DEFAULT_SETTINGS;
  await db.settings.put({ ...cur, ...patch, id: 'main' });
}

export async function nextSeq() {
  const last = await db.txs.toArray();
  return last.reduce((m, t) => Math.max(m, t.seq), 0) + 1;
}

export async function replaceAll(data: Omit<AppData, 'settings'> & { settings: Partial<Settings> }) {
  await db.transaction('rw', [db.assets, db.txs, db.quotes, db.settings, db.history], async () => {
    await Promise.all([db.assets.clear(), db.txs.clear(), db.quotes.clear(), db.history.clear()]);
    await db.assets.bulkPut(data.assets);
    await db.txs.bulkPut(data.txs);
    await db.quotes.bulkPut(data.quotes);
    await db.history.bulkPut(data.history);
    const cur = (await db.settings.get('main')) ?? DEFAULT_SETTINGS;
    await db.settings.put({ ...cur, ...data.settings, id: 'main' });
  });
}

export async function exportBackup() {
  const [assets, txs, quotes, settings, history] = await Promise.all([
    db.assets.toArray(),
    db.txs.toArray(),
    db.quotes.toArray(),
    db.settings.get('main'),
    db.history.toArray(),
  ]);
  return { app: 'cartera', version: 1, exportedAt: new Date().toISOString(), assets, txs, quotes, settings, history };
}

export async function importBackup(json: unknown) {
  const b = json as Partial<ReturnType<typeof exportBackup> extends Promise<infer R> ? R : never>;
  if (!b || b.app !== 'cartera' || !Array.isArray(b.assets) || !Array.isArray(b.txs)) {
    throw new Error('El archivo no es una copia de seguridad de esta app.');
  }
  await replaceAll({
    assets: b.assets,
    txs: b.txs,
    quotes: b.quotes ?? [],
    history: b.history ?? [],
    settings: b.settings ?? {},
  });
}
