import { db, saveSettings } from './db';
import { fxKey } from './engine/portfolio';
import { parseNum } from './format';
import type { Asset, Quote } from './types';

/**
 * Precios desde una hoja de Google publicada como CSV.
 * Formato: columna A = clave (ticker tipo NYSE:MAIN o FX:USD), columna B = valor (GOOGLEFINANCE).
 */
export function sheetTemplate(assets: Asset[], base = 'EUR') {
  const tickers = [...new Set(assets.map((a) => a.ticker))].sort();
  const currencies = [...new Set(assets.map((a) => a.currency))].filter((c) => c !== base).sort();
  const rows = ['Clave\tValor'];
  // Sin IFERROR: así la fórmula no depende del separador (, o ;) del idioma de la hoja
  tickers.forEach((t) => rows.push(`${t}\t=GOOGLEFINANCE(A${rows.length + 1})`));
  currencies.forEach((c) => rows.push(`${fxKey(c)}\t=GOOGLEFINANCE("CURRENCY:${c}${base}")`));
  return rows.join('\n');
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

export function parsePriceCsv(text: string, assets: Asset[]): Quote[] {
  const gbp = new Set(assets.filter((a) => a.currency === 'GBP').map((a) => a.ticker));
  const now = new Date().toISOString();
  const out: Quote[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const [k, v] = parseCsvLine(raw);
    const key = (k ?? '').trim();
    const n = parseNum(v ?? '');
    if (!key || n == null || key.toLowerCase() === 'clave') continue;
    // Google Finance da los precios de Londres en peniques
    out.push({ key, value: gbp.has(key) ? n / 100 : n, updated: now });
  }
  return out;
}

export async function refreshPrices(url: string, assets: Asset[]) {
  if (!url) throw new Error('Falta el enlace de la hoja de precios (Ajustes > Precios).');
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`La hoja de precios respondió ${res.status}. Revisa que esté publicada como CSV.`);
  const text = await res.text();
  if (/<html/i.test(text.slice(0, 200))) throw new Error('El enlace no devuelve un CSV. Publica la hoja en formato CSV.');
  const quotes = parsePriceCsv(text, assets);
  if (!quotes.length) throw new Error('La hoja no tiene precios. Revisa que la columna A tenga los tickers y la B los valores.');
  await db.quotes.bulkPut(quotes);
  await saveSettings({ lastPriceUpdate: new Date().toISOString() });
  const known = new Set(quotes.map((q) => q.key));
  const missing = assets.filter((a) => !known.has(a.ticker)).map((a) => a.ticker);
  return { updated: quotes.length, missing };
}
