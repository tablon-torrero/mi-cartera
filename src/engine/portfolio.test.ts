import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { computeAsset, computePortfolio, xirr } from './portfolio';
import { importWorkbook } from '../importer/excel';
import type { Asset, Tx } from '../types';

const usd: Asset = { id: 'a', ticker: 'NYSE:MAIN', name: 'Main', currency: 'USD', country: '', sector: '', type: 'Acción' };
let seq = 0;
const buy = (date: string, shares: number, price: number, fee: number, fx: number): Tx => ({
  id: String(seq), assetId: 'a', kind: 'buy', date, seq: seq++, shares, price, fee, fx,
});

describe('computeAsset (reglas de la Excel)', () => {
  it('precio medio sin comisión, invertido con comisión, venta al precio medio', () => {
    const txs: Tx[] = [
      buy('2026-01-02', 10, 57.63, 1.18, 0.8501),
      buy('2026-02-27', 8, 54.5, 0.85, 0.8487),
      { id: 's', assetId: 'a', kind: 'sell', date: '2026-09-15', seq: seq++, shares: 5, price: 56.63, fee: 1.15, fx: 0.867 },
    ];
    const q = new Map([['NYSE:MAIN', 56.95], ['FX:USD', 0.91982]]);
    const s = computeAsset(usd, txs, q, '2026-12-08');
    const pm = (10 * 57.63 + 8 * 54.5) / 18;
    expect(s.pm).toBeCloseTo(pm, 8);
    expect(s.shares).toBe(13);
    const investedLocal = 10 * 57.63 + 1.18 + 8 * 54.5 + 0.85 - 5 * pm;
    expect(s.investedLocal).toBeCloseTo(investedLocal, 6);
    expect(s.realizedLocal).toBeCloseTo(5 * 56.63 - 1.15 - 5 * pm, 6);
    expect(s.valueEUR).toBeCloseTo(13 * 56.95 * 0.91982, 6);
  });

  it('split multiplica acciones y divide el precio medio', () => {
    const s = computeAsset(
      usd,
      [buy('2026-01-02', 10, 100, 0, 1), { id: 'x', assetId: 'a', kind: 'split', date: '2026-03-01', seq: seq++, shares: 4 }],
      new Map([['NYSE:MAIN', 30], ['FX:USD', 1]]),
    );
    expect(s.shares).toBe(40);
    expect(s.pm).toBeCloseTo(25);
    expect(s.valueEUR).toBeCloseTo(1200);
  });
});

describe('xirr', () => {
  it('10 % en un año', () => {
    expect(xirr([{ date: '2025-01-01', amount: -100 }, { date: '2026-01-01', amount: 110 }])).toBeCloseTo(0.1, 3);
  });
});

const XLSX_PATH = process.env.CARTERA_XLSX;
describe.skipIf(!XLSX_PATH || !existsSync(XLSX_PATH))('importar la Excel real y cuadrar con sus totales', () => {
  it('totales coinciden con el Dashboard de la Excel', () => {
    const r = importWorkbook(readFileSync(XLSX_PATH!));
    const p = computePortfolio(r.assets, r.txs, r.quotes, '2026-12-08');
    const t = r.excelTotals;
    console.log({
      assets: r.assets.length, open: p.open.length, txs: r.txs.length, warnings: r.warnings.slice(0, 5),
      app: { invested: p.investedEUR, value: p.valueEUR, pnl: p.pnlEUR, div: p.dividendsEUR, divYear: p.dividendsYearEUR, realized: p.realizedEUR },
      excel: t, missing: p.missingPrices,
    });
    expect(p.investedEUR).toBeCloseTo(t.invested!, 0);
    expect(p.valueEUR).toBeCloseTo(t.value!, 0);
    expect(p.dividendsEUR).toBeCloseTo(t.dividends!, 0);
    expect(p.realizedEUR).toBeCloseTo(t.realized!, 0);
  }, 60000);
});
