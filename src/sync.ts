/**
 * Modo conectado: la hoja de Google es la fuente de verdad.
 * La app lee y escribe a través del puente de Apps Script (apps-script/Code.gs).
 * Cada escritura devuelve la hoja entera ya recalculada, y la app la vuelve a cargar.
 */
import { useSyncExternalStore } from 'react';
import { db, replaceAll } from './db';
import { bookFromBridge, importBook, type Block, type BridgeData, type SheetRef, sheetRefOf } from './importer/book';
import type { Asset, Settings, Tx, TxKind } from './types';

export interface SheetLink {
  url: string;
  token: string;
}

export function linkOf(s?: Partial<Settings>): SheetLink | undefined {
  return s?.sheetUrl && s.sheetToken ? { url: s.sheetUrl, token: s.sheetToken } : undefined;
}

export async function currentLink() {
  return linkOf(await db.settings.get('main'));
}

/** Movimientos que tienen sitio en la hoja */
export const SHEET_KINDS: TxKind[] = ['buy', 'sell', 'dividend', 'option'];

export interface SheetTx {
  label?: string;
  date: string;
  shares?: number;
  price?: number;
  fee?: number;
  fx?: number;
  amount?: number;
}

export type AssetFields = Pick<Asset, 'ticker' | 'name' | 'currency' | 'country' | 'sector'>;

export type SheetOp =
  | { type: 'addTx'; sheetId: number; block: Block; tx: SheetTx }
  | ({ type: 'updateTx'; tx: SheetTx } & SheetRef)
  | ({ type: 'deleteTx' } & SheetRef)
  | { type: 'addAsset'; asset: AssetFields }
  | { type: 'updateAsset'; sheetId: number; asset: AssetFields }
  | { type: 'deleteAsset'; sheetId: number }
  | { type: 'updateSettings'; settings: Partial<Pick<Settings, 'liquidity' | 'costOfLiving' | 'investGoal'>> };

export function blockOf(kind: TxKind): Block | undefined {
  if (kind === 'buy' || kind === 'sell') return 'op';
  if (kind === 'dividend') return 'div';
  if (kind === 'option') return 'opt';
  return undefined;
}

/** Movimiento de la app -> valores de su fila en la hoja */
export function toSheetTx(tx: Tx, currency: string): SheetTx {
  const fx = currency === 'EUR' ? 1 : tx.fx || 1;
  switch (tx.kind) {
    case 'buy':
    case 'sell':
      return { label: tx.kind === 'buy' ? 'Compra' : 'Venta', date: tx.date, shares: tx.shares, price: tx.price, fee: tx.fee || undefined, fx };
    case 'dividend':
      return { date: tx.date, amount: tx.amount };
    case 'option':
      // la hoja guarda la prima en la divisa de la empresa y el cambio aparte
      return { date: tx.date, amount: round((tx.amount ?? 0) / fx, 6), fx };
    default:
      throw new Error('Este tipo de movimiento no tiene sitio en la hoja de Google.');
  }
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/** Operaciones para guardar `tx` (nuevo o editado) en la pestaña `sheetId` */
export function txOps(tx: Tx, prev: Tx | undefined, sheetId: number, currency: string): SheetOp[] {
  const block = blockOf(tx.kind);
  if (!block) throw new Error('Este tipo de movimiento no tiene sitio en la hoja de Google.');
  const row = toSheetTx(tx, currency);
  const ref = prev ? sheetRefOf(prev.id) : undefined;
  if (prev && !ref) throw new Error('Este movimiento viene de la hoja Ventas. Cámbialo directamente en Google Sheets.');
  if (ref && ref.sheetId === sheetId && ref.block === block) return [{ type: 'updateTx', ...ref, tx: row }];
  const ops: SheetOp[] = [];
  if (ref) ops.push({ type: 'deleteTx', ...ref });
  ops.push({ type: 'addTx', sheetId, block, tx: row });
  return ops;
}

// ------------------------------------------------------------ estado visible

export interface SyncStatus {
  busy: boolean;
  error: string;
}
let status: SyncStatus = { busy: false, error: '' };
const listeners = new Set<() => void>();
function setStatus(s: SyncStatus) {
  status = s;
  listeners.forEach((l) => l());
}
export function useSyncStatus() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status,
  );
}

// ------------------------------------------------------------ red

const OFFLINE = 'No hay conexión con la hoja de Google. No se ha guardado nada: inténtalo cuando tengas internet.';

async function call(link: SheetLink, ops: SheetOp[]): Promise<BridgeData> {
  let res: Response;
  try {
    // text/plain evita la petición previa de CORS, que Apps Script no admite
    res = await fetch(link.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: link.token, ops }),
    });
  } catch {
    throw new Error(OFFLINE);
  }
  if (!res.ok) throw new Error(`La hoja de Google no responde (error ${res.status}). Inténtalo en un rato.`);
  let json: { ok: boolean; data?: BridgeData; error?: string };
  try {
    json = await res.json();
  } catch {
    throw new Error('La hoja de Google no ha devuelto datos. Revisa que el puente siga publicado.');
  }
  if (!json.ok || !json.data) {
    if (json.error === 'Acceso denegado') throw new Error('La hoja ha rechazado la clave de acceso. Abre otra vez el enlace privado.');
    throw new Error(json.error || 'La hoja de Google ha dado un error.');
  }
  return json.data;
}

/** Carga en la app lo que hay en la hoja (conserva PIN, ajustes de la app y el tipo/grupo de cada empresa) */
export async function applySnapshot(d: BridgeData) {
  const r = importBook(bookFromBridge(d));
  const [localAssets, localHistory] = await Promise.all([db.assets.toArray(), db.history.toArray()]);
  const prev = new Map(localAssets.map((a) => [a.id, a]));
  const assets = r.assets.map((a) => {
    const p = prev.get(a.id);
    return p && p.ticker === a.ticker ? { ...a, type: p.type, group: p.group } : a;
  });
  const inSheet = new Set(r.history.map((h) => h.date));
  const history = [...r.history, ...localHistory.filter((h) => !inSheet.has(h.date))];
  const now = new Date().toISOString();
  await replaceAll({
    assets,
    txs: r.txs,
    quotes: r.quotes,
    history,
    settings: { ...r.settings, sheetDocUrl: d.url, lastSync: now, lastPriceUpdate: now },
  });
  return r;
}

/** Envía cambios (o ninguno, para solo leer) y recarga la app con la hoja resultante */
export async function syncSheet(ops: SheetOp[] = [], link?: SheetLink): Promise<BridgeData> {
  const l = link ?? (await currentLink());
  if (!l) throw new Error('La app no está conectada a ninguna hoja de Google.');
  setStatus({ busy: true, error: '' });
  try {
    const d = await call(l, ops);
    await applySnapshot(d);
    setStatus({ busy: false, error: '' });
    return d;
  } catch (e) {
    setStatus({ busy: false, error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}
