import type { Asset, HistoryPoint, Quote, Settings, Tx } from '../types';
import { fxKey } from '../engine/portfolio';

/**
 * Lectura de la hoja «Cartera» sin depender de dónde viene:
 * un archivo .xlsx (SheetJS) o la hoja de Google a través del puente de Apps Script.
 */
export interface BookSheet {
  name: string;
  /** id de la pestaña en Google Sheets (gid). Solo en modo conectado. */
  gid?: number;
  get(addr: string): unknown;
  /** última fila con datos (1 = primera) */
  lastRow: number;
}

export interface Book {
  sheets: BookSheet[];
}

export interface ImportResult {
  assets: Asset[];
  txs: Tx[];
  quotes: Quote[];
  history: HistoryPoint[];
  settings: Partial<Settings>;
  warnings: string[];
  /** Totales que la propia hoja tenía calculados, para comparar */
  excelTotals: {
    invested?: number;
    value?: number;
    pnl?: number;
    dividends?: number;
    dividendsYear?: number;
    realized?: number;
  };
}

/** Bloques de cada pestaña de empresa que la app puede escribir */
export type Block = 'op' | 'div' | 'opt';
export const FIRST_ROW = 7;
export const LAST_ROW = 1000;

/** Referencia a la fila de la hoja de la que sale un movimiento (ids estables) */
export interface SheetRef {
  sheetId: number;
  block: Block;
  row: number;
}

export const assetIdFor = (sheet: BookSheet, index: number) => (sheet.gid != null ? `s${sheet.gid}` : `x${index}`);

export function sheetIdOf(assetId: string | undefined): number | undefined {
  const m = /^s(\d+)$/.exec(assetId ?? '');
  return m ? Number(m[1]) : undefined;
}

export function sheetRefOf(txId: string): SheetRef | undefined {
  const m = /^s(\d+):(op|div|opt):(\d+)$/.exec(txId);
  return m ? { sheetId: Number(m[1]), block: m[2] as Block, row: Number(m[3]) } : undefined;
}

export function num(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.replace(',', '.'));
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

export function str(v: unknown): string {
  if (v == null) return '';
  return String(v).trim();
}

/** Fecha serial de Excel/Sheets, texto AAAA-MM-DD o Date -> AAAA-MM-DD */
export function excelDate(v: unknown): string | undefined {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim())) return v.trim();
  const n = num(v);
  if (n == null || n < 20000 || n > 80000) return undefined;
  const ms = Date.UTC(1899, 11, 30) + Math.floor(n) * 864e5;
  return new Date(ms).toISOString().slice(0, 10);
}

function guessType(ticker: string, name: string): Asset['type'] {
  if (/\b(ETF|UCITS|Index|Acc|Dist)\b/i.test(name)) return 'ETF';
  if (/-USD$|-EUR$/.test(ticker)) return 'ETF';
  return 'Acción';
}

const OP_KIND: Record<string, Tx['kind'] | undefined> = {
  compra: 'buy',
  venta: 'sell',
  split: 'split',
  contrasplit: 'split',
};

export function isAssetSheet(ws: BookSheet) {
  return str(ws.get('B6')) === 'Operación';
}

export function importBook(book: Book): ImportResult {
  const warnings: string[] = [];
  const assets: Asset[] = [];
  const txs: Tx[] = [];
  const quotes: Quote[] = [];
  const history: HistoryPoint[] = [];
  const settings: Partial<Settings> = {};
  const excelTotals: ImportResult['excelTotals'] = {};
  const now = new Date().toISOString();
  const byName = (n: string) => book.sheets.find((s) => s.name === n);
  let seq = 0;

  // --- Dashboard: ajustes generales
  const dash = byName('Dashboard');
  if (dash) {
    settings.startDate = excelDate(dash.get('B5'));
    settings.liquidity = num(dash.get('D5')) ?? 0;
    settings.costOfLiving = num(dash.get('F5')) ?? 0;
    const base = str(dash.get('H5'));
    if (base) settings.baseCurrency = base;
    settings.investGoal = num(dash.get('K8')) ?? 0;
    excelTotals.invested = num(dash.get('J5'));
    excelTotals.pnl = num(dash.get('K5'));
    excelTotals.dividends = num(dash.get('N5'));
    excelTotals.dividendsYear = num(dash.get('O5'));
    excelTotals.realized = num(dash.get('P5'));
    excelTotals.value = num(dash.get('B10'));
  } else warnings.push('No se encontró la hoja "Dashboard".');

  // --- Cartera: nombres y últimos precios / cambios conocidos
  const names = new Map<string, { name: string; price?: number; fx?: number; currency: string }>();
  const cartera = byName('Cartera');
  if (cartera) {
    for (let row = 3; row <= cartera.lastRow; row++) {
      const ticker = str(cartera.get(`B${row}`));
      if (!ticker) continue;
      names.set(ticker, {
        name: str(cartera.get(`C${row}`)),
        price: num(cartera.get(`K${row}`)),
        fx: num(cartera.get(`I${row}`)),
        currency: str(cartera.get(`H${row}`)),
      });
    }
  }

  // --- Una hoja por empresa: B6 = "Operación" y ticker en B3
  const fxSeen = new Map<string, number>();
  book.sheets.forEach((ws, index) => {
    if (!isAssetSheet(ws)) return;
    const ticker = str(ws.get('B3'));
    if (!ticker) return;
    const currency = str(ws.get('C3')) || 'EUR';
    const info = names.get(ticker);
    const name = info?.name || ws.name;
    const asset: Asset = {
      id: assetIdFor(ws, index),
      ticker,
      name,
      currency,
      country: str(ws.get('E3')),
      sector: str(ws.get('F3')),
      type: guessType(ticker, name),
      group: /\(IB\)/.test(ws.name) ? 'IB' : undefined,
    };
    assets.push(asset);
    const id = (block: Block, row: number) => `${asset.id}:${block}:${row}`;

    const last = Math.min(ws.lastRow, LAST_ROW);
    for (let row = FIRST_ROW; row <= last; row++) {
      // operaciones B:G
      const op = str(ws.get(`B${row}`)).toLowerCase();
      const kind = OP_KIND[op];
      const date = excelDate(ws.get(`C${row}`));
      if (op && !kind) warnings.push(`${ws.name} fila ${row}: operación "${op}" no reconocida, se ignora.`);
      if (kind && date) {
        const shares = num(ws.get(`D${row}`)) ?? 0;
        if (kind === 'split') {
          txs.push({ id: id('op', row), assetId: asset.id, kind, date, seq: seq++, shares });
        } else if (shares) {
          txs.push({
            id: id('op', row),
            assetId: asset.id,
            kind,
            date,
            seq: seq++,
            shares,
            price: num(ws.get(`E${row}`)) ?? 0,
            fee: num(ws.get(`F${row}`)) ?? 0,
            fx: currency === 'EUR' ? 1 : (num(ws.get(`G${row}`)) ?? 1),
          });
        }
      } else if (kind && !date) warnings.push(`${ws.name} fila ${row}: operación sin fecha, se ignora.`);

      // dividendos P:Q (netos, en EUR)
      const dDate = excelDate(ws.get(`P${row}`));
      const dAmt = num(ws.get(`Q${row}`));
      if (dDate && dAmt) {
        txs.push({ id: id('div', row), assetId: asset.id, kind: 'dividend', date: dDate, seq: seq++, amount: dAmt });
      }

      // opciones S:U (prima en divisa del activo × cambio)
      const oDate = excelDate(ws.get(`S${row}`));
      const oAmt = num(ws.get(`T${row}`));
      if (oDate && oAmt) {
        const ofx = currency === 'EUR' ? 1 : (num(ws.get(`U${row}`)) ?? 1);
        txs.push({
          id: id('opt', row),
          assetId: asset.id,
          kind: 'option',
          date: oDate,
          seq: seq++,
          amount: oAmt * ofx,
          fx: ofx,
          note: `Prima ${oAmt} ${currency} × ${ofx}`,
        });
      }
    }

    // precio actual: el de la Cartera (último calculado por Google Finance)
    if (info?.price != null) quotes.push({ key: ticker, value: info.price, updated: now });
    const fx = info?.fx ?? num(ws.get('D3'));
    if (currency !== 'EUR' && fx) fxSeen.set(currency, fx);
  });
  for (const [cur, v] of fxSeen) quotes.push({ key: fxKey(cur), value: v, updated: now });

  // --- Ventas: posiciones ya cerradas (ganancia/pérdida) y sus dividendos
  const ventas = byName('Ventas');
  if (ventas) {
    for (let row = 4; row <= ventas.lastRow; row++) {
      const dDate = excelDate(ventas.get(`B${row}`));
      const dAmt = num(ventas.get(`C${row}`));
      if (dDate && dAmt) {
        txs.push({ id: `v:div:${row}`, kind: 'dividend', date: dDate, seq: seq++, amount: dAmt, label: 'Posiciones cerradas' });
      }
      const sDate = excelDate(ventas.get(`E${row}`));
      const gain = num(ventas.get(`H${row}`)) ?? 0;
      const loss = num(ventas.get(`I${row}`)) ?? 0;
      if (sDate && (gain || loss)) {
        const t = str(ventas.get(`F${row}`));
        const n = str(ventas.get(`G${row}`));
        txs.push({
          id: `v:sale:${row}`,
          kind: 'realized',
          date: sDate,
          seq: seq++,
          amount: gain - loss,
          label: [t, n && n !== '#N/A' ? n : ''].filter(Boolean).join(' · ') || 'Venta',
        });
      }
    }
  }

  // --- Rent: histórico de rentabilidad
  const rent = byName('Rent');
  if (rent) {
    for (let row = 2; row <= rent.lastRow; row++) {
      const d = excelDate(rent.get(`A${row}`));
      const r = num(rent.get(`B${row}`));
      // la hoja tiene filas basura (p. ej. 42 = 4200 %): se descartan valores imposibles
      if (d && r != null && Math.abs(r) < 5) history.push({ date: d, rent: r });
    }
  }

  if (!assets.length) warnings.push('No se encontró ninguna hoja de empresa (con "Operación" en B6).');
  return { assets, txs, quotes, history, settings, warnings, excelTotals };
}

// ------------------------------------------------------------ hoja de Google

/** Lo que devuelve el puente de Apps Script */
export interface BridgeData {
  tz: string;
  updated: string;
  url: string;
  sheets: { id: number; name: string; rows: unknown[][] }[];
  result?: { sheetId?: number } | null;
}

/** "B12" -> [fila 12, columna 1 (B)] (0 = A) */
export function decodeAddr(addr: string): [number, number] {
  const m = /^([A-Z]+)(\d+)$/.exec(addr);
  if (!m) throw new Error(`Celda no válida: ${addr}`);
  let col = 0;
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
  return [Number(m[2]), col - 1];
}

export function bookFromBridge(data: BridgeData): Book {
  return {
    sheets: data.sheets.map((s) => ({
      name: s.name,
      gid: s.id,
      lastRow: s.rows.length,
      get(addr: string) {
        const [row, col] = decodeAddr(addr);
        const v = s.rows[row - 1]?.[col];
        return v === '' ? undefined : v;
      },
    })),
  };
}
