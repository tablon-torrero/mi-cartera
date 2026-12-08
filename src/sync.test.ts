import { describe, expect, it } from 'vitest';
import { bookFromBridge, decodeAddr, importBook, sheetIdOf, sheetRefOf, type BridgeData } from './importer/book';
import { toSheetTx, txOps } from './sync';
import type { Tx } from './types';

/** fila de una pestaña de empresa: valores por letra de columna */
function row(cells: Record<string, unknown>) {
  const r: unknown[] = Array(21).fill('');
  for (const [k, v] of Object.entries(cells)) r[decodeAddr(`${k}1`)[1]] = v;
  return r;
}

function assetSheet(id: number, name: string, ticker: string, cur: string, rows: Record<string, unknown>[]) {
  const top = [row({}), row({}), row({ B: ticker, C: cur, E: 'EE. UU.', F: 'Consumo' }), row({}), row({}), row({ B: 'Operación' })];
  return { id, name, rows: [...top, ...rows.map(row)] };
}

const snapshot: BridgeData = {
  tz: 'Europe/Madrid',
  updated: '2026-12-08T10:00:00Z',
  url: 'https://docs.google.com/spreadsheets/d/x/edit',
  sheets: [
    { id: 0, name: 'Dashboard', rows: [[], [], [], [], ['', '2023-01-02', '', 1500, '', 2000, '', 'EUR'], [], [], ['', '', '', '', '', '', '', '', '', '', 100000]] },
    { id: 1, name: 'Cartera', rows: [[], [], ['', 'NYSE:KO', 'Coca-Cola', '', '', '', '', 'USD', 0.9, '', 62.5]] },
    assetSheet(555, 'Coca-Cola', 'NYSE:KO', 'USD', [
      { B: 'Compra', C: '2024-03-01', D: 10, E: 60, F: 1, G: 0.92, P: '2024-04-01', Q: 4.1, S: '2024-05-01', T: 20, U: 0.9 },
      { B: 'Venta', C: '2024-06-01', D: 4, E: 65, G: 0.93 },
    ]),
    assetSheet(777, '123', '', 'EUR', []), // pestaña libre
    { id: 9, name: 'Ventas', rows: [[], [], [], ['', '2022-05-01', 3.2, '', '2022-06-01', 'BME:REP', 'Repsol', 50, 0]] },
    { id: 10, name: 'Rent', rows: [['Fecha', 'Rent'], ['2024-01-01', 0.05], ['2024-01-02', 42]] },
  ],
};

describe('hoja de Google', () => {
  const r = importBook(bookFromBridge(snapshot));

  it('lee empresas con ids estables y salta las pestañas libres', () => {
    expect(r.assets.map((a) => a.id)).toEqual(['s555']);
    expect(r.assets[0]).toMatchObject({ ticker: 'NYSE:KO', name: 'Coca-Cola', currency: 'USD' });
    expect(sheetIdOf('s555')).toBe(555);
  });

  it('lee operaciones, dividendos y primas con la fila de la hoja', () => {
    const ids = r.txs.map((t) => t.id);
    expect(ids).toEqual(['s555:op:7', 's555:div:7', 's555:opt:7', 's555:op:8', 'v:div:4', 'v:sale:4']);
    const buy = r.txs[0];
    expect(buy).toMatchObject({ kind: 'buy', date: '2024-03-01', shares: 10, price: 60, fee: 1, fx: 0.92 });
    const opt = r.txs[2];
    expect(opt.amount).toBeCloseTo(18);
    expect(opt.fx).toBe(0.9);
    expect(sheetRefOf('s555:div:7')).toEqual({ sheetId: 555, block: 'div', row: 7 });
    expect(sheetRefOf('v:div:4')).toBeUndefined();
  });

  it('lee ajustes, precios e histórico', () => {
    expect(r.settings).toMatchObject({ startDate: '2023-01-02', liquidity: 1500, costOfLiving: 2000, investGoal: 100000 });
    expect(r.quotes).toContainEqual(expect.objectContaining({ key: 'NYSE:KO', value: 62.5 }));
    expect(r.history).toEqual([{ date: '2024-01-01', rent: 0.05 }]);
  });
});

describe('escritura en la hoja', () => {
  const buy: Tx = { id: 's555:op:7', assetId: 's555', kind: 'buy', date: '2024-03-01', seq: 0, shares: 10, price: 60, fee: 1, fx: 0.92 };

  it('convierte movimientos a filas de la hoja', () => {
    expect(toSheetTx(buy, 'USD')).toEqual({ label: 'Compra', date: '2024-03-01', shares: 10, price: 60, fee: 1, fx: 0.92 });
    expect(toSheetTx({ ...buy, fx: 0.5 }, 'EUR').fx).toBe(1);
    const opt: Tx = { id: 'n', kind: 'option', date: '2024-05-01', seq: 1, amount: 18, fx: 0.9 };
    expect(toSheetTx(opt, 'USD')).toEqual({ date: '2024-05-01', amount: 20, fx: 0.9 });
    expect(() => toSheetTx({ ...opt, kind: 'deposit' }, 'EUR')).toThrow();
  });

  it('nuevo -> addTx; editado en su sitio -> updateTx; cambia de tipo o empresa -> borrar y añadir', () => {
    const fresh = { ...buy, id: 't_new' };
    expect(txOps(fresh, undefined, 555, 'USD')).toEqual([{ type: 'addTx', sheetId: 555, block: 'op', tx: toSheetTx(fresh, 'USD') }]);
    expect(txOps({ ...buy, shares: 12 }, buy, 555, 'USD')[0]).toMatchObject({ type: 'updateTx', sheetId: 555, block: 'op', row: 7 });
    const asDiv: Tx = { ...buy, kind: 'dividend', amount: 5 };
    expect(txOps(asDiv, buy, 555, 'USD').map((o) => o.type)).toEqual(['deleteTx', 'addTx']);
    expect(txOps(buy, buy, 999, 'USD')).toEqual([
      { type: 'deleteTx', sheetId: 555, block: 'op', row: 7 },
      { type: 'addTx', sheetId: 999, block: 'op', tx: toSheetTx(buy, 'USD') },
    ]);
  });

  it('no deja tocar lo que viene de la hoja Ventas', () => {
    const legacy: Tx = { id: 'v:div:4', kind: 'dividend', date: '2022-05-01', seq: 0, amount: 3.2 };
    expect(() => txOps(legacy, legacy, 555, 'EUR')).toThrow(/Ventas/);
  });
});
