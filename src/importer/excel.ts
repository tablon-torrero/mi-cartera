import * as XLSX from 'xlsx';
import type { Asset, HistoryPoint, Quote, Settings, Tx } from '../types';
import { fxKey } from '../engine/portfolio';

export interface ImportResult {
  assets: Asset[];
  txs: Tx[];
  quotes: Quote[];
  history: HistoryPoint[];
  settings: Partial<Settings>;
  warnings: string[];
  /** Totales que la propia Excel tenía calculados, para comparar */
  excelTotals: {
    invested?: number;
    value?: number;
    pnl?: number;
    dividends?: number;
    dividendsYear?: number;
    realized?: number;
  };
}

type Sheet = XLSX.WorkSheet;

function cell(ws: Sheet, addr: string): unknown {
  const c = ws[addr] as XLSX.CellObject | undefined;
  return c ? c.v : undefined;
}

function num(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.replace(',', '.'));
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function str(v: unknown): string {
  if (v == null) return '';
  return String(v).trim();
}

/** Fecha serial de Excel/Sheets (o Date) -> YYYY-MM-DD */
export function excelDate(v: unknown): string | undefined {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const n = num(v);
  if (n == null || n < 20000 || n > 80000) return undefined;
  const ms = Date.UTC(1899, 11, 30) + Math.floor(n) * 864e5;
  return new Date(ms).toISOString().slice(0, 10);
}

let idCounter = 0;
function uid(prefix: string) {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}`;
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

export function importWorkbook(data: ArrayBuffer | Uint8Array): ImportResult {
  const wb = XLSX.read(data, { type: 'array', cellDates: false, cellFormula: false, cellHTML: false, cellText: false, cellStyles: false, cellNF: false });
  const warnings: string[] = [];
  const assets: Asset[] = [];
  const txs: Tx[] = [];
  const quotes: Quote[] = [];
  const history: HistoryPoint[] = [];
  const settings: Partial<Settings> = {};
  const excelTotals: ImportResult['excelTotals'] = {};
  const now = new Date().toISOString();
  let seq = 0;

  // --- Dashboard: ajustes generales
  const dash = wb.Sheets['Dashboard'];
  if (dash) {
    settings.startDate = excelDate(cell(dash, 'B5'));
    settings.liquidity = num(cell(dash, 'D5')) ?? 0;
    settings.costOfLiving = num(cell(dash, 'F5')) ?? 0;
    const base = str(cell(dash, 'H5'));
    if (base) settings.baseCurrency = base;
    settings.investGoal = num(cell(dash, 'K8')) ?? 0;
    excelTotals.invested = num(cell(dash, 'J5'));
    excelTotals.pnl = num(cell(dash, 'K5'));
    excelTotals.dividends = num(cell(dash, 'N5'));
    excelTotals.dividendsYear = num(cell(dash, 'O5'));
    excelTotals.realized = num(cell(dash, 'P5'));
    excelTotals.value = num(cell(dash, 'B10'));
  } else warnings.push('No se encontró la hoja "Dashboard".');

  // --- Cartera: nombres y últimos precios / cambios conocidos
  const names = new Map<string, { name: string; price?: number; fx?: number; currency: string }>();
  const cartera = wb.Sheets['Cartera'];
  if (cartera) {
    const range = XLSX.utils.decode_range(cartera['!ref'] ?? 'A1:A1');
    for (let r = 2; r <= range.e.r; r++) {
      const row = r + 1;
      const ticker = str(cell(cartera, `B${row}`));
      if (!ticker) continue;
      names.set(ticker, {
        name: str(cell(cartera, `C${row}`)),
        price: num(cell(cartera, `K${row}`)),
        fx: num(cell(cartera, `I${row}`)),
        currency: str(cell(cartera, `H${row}`)),
      });
    }
  }

  // --- Una hoja por empresa: B6 = "Operación" y ticker en B3
  const fxSeen = new Map<string, number>();
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (str(cell(ws, 'B6')) !== 'Operación') continue;
    const ticker = str(cell(ws, 'B3'));
    if (!ticker) continue;
    const currency = str(cell(ws, 'C3')) || 'EUR';
    const info = names.get(ticker);
    const name = info?.name || sheetName;
    const asset: Asset = {
      id: uid('a'),
      ticker,
      name,
      currency,
      country: str(cell(ws, 'E3')),
      sector: str(cell(ws, 'F3')),
      type: guessType(ticker, name),
      group: /\(IB\)/.test(sheetName) ? 'IB' : undefined,
    };
    assets.push(asset);

    const range = XLSX.utils.decode_range(ws['!ref'] ?? 'A1:A1');
    const last = Math.min(range.e.r + 1, 1000);
    for (let row = 7; row <= last; row++) {
      // operaciones B:G
      const op = str(cell(ws, `B${row}`)).toLowerCase();
      const kind = OP_KIND[op];
      const date = excelDate(cell(ws, `C${row}`));
      if (op && !kind) warnings.push(`${sheetName} fila ${row}: operación "${op}" no reconocida, se ignora.`);
      if (kind && date) {
        const shares = num(cell(ws, `D${row}`)) ?? 0;
        if (kind === 'split') {
          txs.push({ id: uid('t'), assetId: asset.id, kind, date, seq: seq++, shares });
        } else if (shares) {
          txs.push({
            id: uid('t'),
            assetId: asset.id,
            kind,
            date,
            seq: seq++,
            shares,
            price: num(cell(ws, `E${row}`)) ?? 0,
            fee: num(cell(ws, `F${row}`)) ?? 0,
            fx: currency === 'EUR' ? 1 : (num(cell(ws, `G${row}`)) ?? 1),
          });
        }
      } else if (kind && !date) warnings.push(`${sheetName} fila ${row}: operación sin fecha, se ignora.`);

      // dividendos P:Q (netos, en EUR)
      const dDate = excelDate(cell(ws, `P${row}`));
      const dAmt = num(cell(ws, `Q${row}`));
      if (dDate && dAmt) {
        txs.push({ id: uid('t'), assetId: asset.id, kind: 'dividend', date: dDate, seq: seq++, amount: dAmt });
      }

      // opciones S:U (prima en divisa del activo × cambio)
      const oDate = excelDate(cell(ws, `S${row}`));
      const oAmt = num(cell(ws, `T${row}`));
      if (oDate && oAmt) {
        const ofx = currency === 'EUR' ? 1 : (num(cell(ws, `U${row}`)) ?? 1);
        txs.push({
          id: uid('t'),
          assetId: asset.id,
          kind: 'option',
          date: oDate,
          seq: seq++,
          amount: oAmt * ofx,
          note: `Prima ${oAmt} ${currency} × ${ofx}`,
        });
      }
    }

    // precio actual: el de la Cartera (último calculado por Google Finance)
    if (info?.price != null) quotes.push({ key: ticker, value: info.price, updated: now });
    const fx = info?.fx ?? num(cell(ws, 'D3'));
    if (currency !== 'EUR' && fx) fxSeen.set(currency, fx);
  }
  for (const [cur, v] of fxSeen) quotes.push({ key: fxKey(cur), value: v, updated: now });

  // --- Ventas: posiciones ya cerradas (ganancia/pérdida) y sus dividendos
  const ventas = wb.Sheets['Ventas'];
  if (ventas) {
    const range = XLSX.utils.decode_range(ventas['!ref'] ?? 'A1:A1');
    for (let row = 4; row <= range.e.r + 1; row++) {
      const dDate = excelDate(cell(ventas, `B${row}`));
      const dAmt = num(cell(ventas, `C${row}`));
      if (dDate && dAmt) {
        txs.push({ id: uid('t'), kind: 'dividend', date: dDate, seq: seq++, amount: dAmt, label: 'Posiciones cerradas' });
      }
      const sDate = excelDate(cell(ventas, `E${row}`));
      const gain = num(cell(ventas, `H${row}`)) ?? 0;
      const loss = num(cell(ventas, `I${row}`)) ?? 0;
      if (sDate && (gain || loss)) {
        const t = str(cell(ventas, `F${row}`));
        const n = str(cell(ventas, `G${row}`));
        txs.push({
          id: uid('t'),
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
  const rent = wb.Sheets['Rent'];
  if (rent) {
    const range = XLSX.utils.decode_range(rent['!ref'] ?? 'A1:A1');
    for (let row = 2; row <= range.e.r + 1; row++) {
      const d = excelDate(cell(rent, `A${row}`));
      const r = num(cell(rent, `B${row}`));
      // la hoja tiene filas basura (p. ej. 42 = 4200 %): se descartan valores imposibles
      if (d && r != null && Math.abs(r) < 5) history.push({ date: d, rent: r });
    }
  }

  if (!assets.length) warnings.push('No se encontró ninguna hoja de empresa (con "Operación" en B6).');
  return { assets, txs, quotes, history, settings, warnings, excelTotals };
}
