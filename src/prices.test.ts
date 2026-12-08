import { describe, expect, it } from 'vitest';
import { parsePriceCsv, sheetTemplate } from './prices';
import type { Asset } from './types';

const a = (ticker: string, currency: string): Asset => ({ id: ticker, ticker, name: ticker, currency, country: '', sector: '', type: 'Acción' });

describe('precios desde Google Sheets', () => {
  it('lee CSV con coma decimal (hoja en español) y pasa peniques a libras', () => {
    const csv = 'Clave,Valor\nNYSE:MAIN,"56,95"\nLON:ULVR,4512\nFX:USD,"0,91982"\nBME:LOG,#N/A\n';
    const q = parsePriceCsv(csv, [a('NYSE:MAIN', 'USD'), a('LON:ULVR', 'GBP'), a('BME:LOG', 'EUR')]);
    expect(Object.fromEntries(q.map((x) => [x.key, x.value]))).toEqual({ 'NYSE:MAIN': 56.95, 'LON:ULVR': 45.12, 'FX:USD': 0.91982 });
  });
  it('lee CSV con punto decimal', () => {
    const q = parsePriceCsv('NYSE:MAIN,56.95\nFX:USD,1234.5', [a('NYSE:MAIN', 'USD')]);
    expect(q.map((x) => x.value)).toEqual([56.95, 1234.5]);
  });
  it('plantilla con tickers y divisas', () => {
    const t = sheetTemplate([a('NYSE:MAIN', 'USD'), a('BME:LOG', 'EUR')]);
    expect(t.split('\n')).toEqual(['Clave\tValor', 'BME:LOG\t=GOOGLEFINANCE(A2)', 'NYSE:MAIN\t=GOOGLEFINANCE(A3)', 'FX:USD\t=GOOGLEFINANCE("CURRENCY:USDEUR")']);
  });
});
