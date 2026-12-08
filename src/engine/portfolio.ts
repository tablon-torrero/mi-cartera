import type { Asset, Quote, Tx } from '../types';

const EPS = 1e-9;

export interface AssetStats {
  asset: Asset;
  shares: number;
  /** Precio medio sin comisiones (el "P. M. Acumulado" de la Excel); se usa para el coste de las ventas */
  pm: number;
  /** Precio medio con comisiones = invertido / acciones (el "Precio Medio" de la Excel) */
  avgCost: number;
  investedLocal: number;
  investedEUR: number;
  realizedLocal: number;
  realizedEUR: number;
  dividendsEUR: number;
  optionsEUR: number;
  price?: number;
  fxNow?: number;
  valueLocal: number;
  valueEUR: number;
  pnlEUR: number;
  rentLocal: number;
  rentEUR: number;
  open: boolean;
  /** dividendos cobrados en los últimos 12 meses / invertido */
  yoc: number;
  firstDate?: string;
}

export function sortTxs(txs: Tx[]): Tx[] {
  return [...txs].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq));
}

export function fxKey(currency: string) {
  return `FX:${currency}`;
}

export function quoteMap(quotes: Quote[]) {
  const m = new Map<string, number>();
  for (const q of quotes) m.set(q.key, q.value);
  return m;
}

export function fxFor(currency: string, quotes: Map<string, number>, base = 'EUR') {
  if (currency === base) return 1;
  return quotes.get(fxKey(currency));
}

/** Replica los cálculos de cada hoja de empresa de la Excel. */
export function computeAsset(
  asset: Asset,
  txs: Tx[],
  quotes: Map<string, number>,
  today = new Date().toISOString().slice(0, 10),
): AssetStats {
  let shares = 0;
  let pm = 0;
  let investedLocal = 0;
  let investedEUR = 0;
  let realizedLocal = 0;
  let realizedEUR = 0;
  let dividendsEUR = 0;
  let dividends12m = 0;
  let optionsEUR = 0;
  const yearAgo = shiftDate(today, -365);
  let firstDate: string | undefined;

  for (const t of sortTxs(txs)) {
    const fx = t.fx ?? 1;
    switch (t.kind) {
      case 'buy': {
        const sh = t.shares ?? 0;
        const px = t.price ?? 0;
        const total = sh * px + (t.fee ?? 0);
        if (!firstDate) firstDate = t.date;
        pm = shares + sh > EPS ? (shares * pm + sh * px) / (shares + sh) : 0;
        shares += sh;
        investedLocal += total;
        investedEUR += total * fx;
        break;
      }
      case 'sell': {
        const sh = t.shares ?? 0;
        const px = t.price ?? 0;
        const cost = sh * pm;
        const proceeds = sh * px - (t.fee ?? 0);
        investedLocal -= cost;
        investedEUR -= cost * fx;
        realizedLocal += proceeds - cost;
        realizedEUR += (proceeds - cost) * fx;
        shares -= sh;
        if (shares < EPS) {
          shares = 0;
          // posición cerrada: el coste que queda (comisiones de compra) es pérdida realizada
          realizedLocal -= investedLocal;
          realizedEUR -= investedEUR;
          investedLocal = 0;
          investedEUR = 0;
        }
        break;
      }
      case 'split': {
        const f = t.shares ?? 1;
        if (f > 0) {
          shares *= f;
          pm /= f;
        }
        break;
      }
      case 'dividend':
        dividendsEUR += t.amount ?? 0;
        if (t.date > yearAgo) dividends12m += t.amount ?? 0;
        break;
      case 'option':
        optionsEUR += t.amount ?? 0;
        break;
    }
  }

  const price = quotes.get(asset.ticker);
  const fxNow = fxFor(asset.currency, quotes);
  const open = shares > EPS;
  const valueLocal = open && price != null ? shares * price : 0;
  const valueEUR = fxNow != null ? valueLocal * fxNow : 0;
  return {
    asset,
    shares,
    pm,
    avgCost: open ? investedLocal / shares : 0,
    investedLocal,
    investedEUR,
    realizedLocal,
    realizedEUR,
    dividendsEUR,
    optionsEUR,
    price,
    fxNow,
    valueLocal,
    valueEUR,
    pnlEUR: open ? valueEUR - investedEUR : 0,
    rentLocal: open && investedLocal ? valueLocal / investedLocal - 1 : 0,
    rentEUR: open && investedEUR ? valueEUR / investedEUR - 1 : 0,
    open,
    yoc: investedEUR > 0 ? dividends12m / investedEUR : 0,
    firstDate,
  };
}

export interface PortfolioStats {
  assets: AssetStats[];
  open: AssetStats[];
  closed: AssetStats[];
  investedEUR: number;
  valueEUR: number;
  pnlEUR: number;
  rentEUR: number;
  rentLocal: number;
  dividendsEUR: number;
  dividendsYearEUR: number;
  dividends12mEUR: number;
  monthlyDividendAvg: number;
  realizedEUR: number;
  optionsEUR: number;
  rentWithDividends: number;
  pnlTotalEUR: number;
  yoc: number;
  currentYield: number;
  deposits: number;
  withdrawals: number;
  missingPrices: string[];
}

export function shiftDate(iso: string, days: number) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function computePortfolio(
  assets: Asset[],
  txs: Tx[],
  quotes: Quote[],
  today = new Date().toISOString().slice(0, 10),
): PortfolioStats {
  const qm = quoteMap(quotes);
  const byAsset = new Map<string, Tx[]>();
  for (const t of txs) {
    if (!t.assetId) continue;
    const l = byAsset.get(t.assetId) ?? [];
    l.push(t);
    byAsset.set(t.assetId, l);
  }
  const stats = assets.map((a) => computeAsset(a, byAsset.get(a.id) ?? [], qm, today));
  const open = stats.filter((s) => s.open);
  const closed = stats.filter((s) => !s.open);

  const sum = (f: (s: AssetStats) => number, list = stats) => list.reduce((acc, s) => acc + f(s), 0);
  const investedEUR = sum((s) => s.investedEUR, open);
  const valueEUR = sum((s) => s.valueEUR, open);
  const investedLocalEURfx = sum((s) => s.investedLocal * (s.fxNow ?? 0), open);
  const valueLocalEURfx = sum((s) => s.valueLocal * (s.fxNow ?? 0), open);

  const year = today.slice(0, 4);
  const yearAgo = shiftDate(today, -365);
  let dividendsEUR = 0;
  let dividendsYearEUR = 0;
  let dividends12mEUR = 0;
  let realizedLegacy = 0;
  let deposits = 0;
  let withdrawals = 0;
  for (const t of txs) {
    if (t.kind === 'dividend') {
      const a = t.amount ?? 0;
      dividendsEUR += a;
      if (t.date.startsWith(year)) dividendsYearEUR += a;
      if (t.date > yearAgo && t.date <= today) dividends12mEUR += a;
    } else if (t.kind === 'realized') realizedLegacy += t.amount ?? 0;
    else if (t.kind === 'deposit') deposits += t.amount ?? 0;
    else if (t.kind === 'withdrawal') withdrawals += t.amount ?? 0;
  }
  const realizedEUR = sum((s) => s.realizedEUR) + realizedLegacy;
  const optionsEUR = sum((s) => s.optionsEUR);
  const pnlEUR = valueEUR - investedEUR;
  const missingPrices = open.filter((s) => s.price == null || s.fxNow == null).map((s) => s.asset.ticker);

  return {
    assets: stats,
    open,
    closed,
    investedEUR,
    valueEUR,
    pnlEUR,
    rentEUR: investedEUR ? valueEUR / investedEUR - 1 : 0,
    // rentabilidad en divisa de origen (sin efecto divisa), ponderada al cambio actual
    rentLocal: investedLocalEURfx ? valueLocalEURfx / investedLocalEURfx - 1 : 0,
    dividendsEUR,
    dividendsYearEUR,
    dividends12mEUR,
    monthlyDividendAvg: dividends12mEUR / 12,
    realizedEUR,
    optionsEUR,
    rentWithDividends: investedEUR ? (valueEUR + dividendsEUR) / investedEUR - 1 : 0,
    pnlTotalEUR: pnlEUR + dividendsEUR + realizedEUR + optionsEUR,
    yoc: investedEUR ? dividends12mEUR / investedEUR : 0,
    currentYield: valueEUR ? dividends12mEUR / valueEUR : 0,
    deposits,
    withdrawals,
    missingPrices,
  };
}

/** Dividendos por año y mes: { 2026: [ene..dic] } */
export function dividendsByMonth(txs: Tx[]) {
  const out: Record<string, number[]> = {};
  for (const t of txs) {
    if (t.kind !== 'dividend') continue;
    const y = t.date.slice(0, 4);
    const m = Number(t.date.slice(5, 7)) - 1;
    (out[y] ??= Array(12).fill(0))[m] += t.amount ?? 0;
  }
  return out;
}

/** Siguiente objetivo de dividendo mensual (misma escalera que la Excel). */
export function nextDividendGoal(monthly: number) {
  const steps = [20, 50, 100, 150, 200, 300, 400, 500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000];
  return steps.find((s) => monthly < s) ?? Math.ceil(monthly / 1000 + 1) * 1000;
}

export function groupBy(stats: AssetStats[], key: (s: AssetStats) => string) {
  const m = new Map<string, { invested: number; value: number; count: number }>();
  for (const s of stats) {
    const k = key(s) || 'Sin asignar';
    const e = m.get(k) ?? { invested: 0, value: 0, count: 0 };
    e.invested += s.investedEUR;
    e.value += s.valueEUR;
    e.count += 1;
    m.set(k, e);
  }
  return [...m.entries()]
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.value - a.value);
}

/** XIRR (rentabilidad del dinero, anualizada). flows: importe negativo = aportación. */
export function xirr(flows: { date: string; amount: number }[]): number | undefined {
  if (flows.length < 2) return undefined;
  const t0 = new Date(flows[0].date).getTime();
  const years = flows.map((f) => (new Date(f.date).getTime() - t0) / (365.25 * 864e5));
  const npv = (r: number) => flows.reduce((acc, f, i) => acc + f.amount / Math.pow(1 + r, years[i]), 0);
  let lo = -0.99;
  let hi = 10;
  let flo = npv(lo);
  const fhi = npv(hi);
  if (flo * fhi > 0) return undefined;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid);
    if (Math.abs(fm) < 1e-7) return mid;
    if (fm * flo < 0) hi = mid;
    else {
      lo = mid;
      flo = fm;
    }
  }
  return (lo + hi) / 2;
}

/** Flujos de caja en EUR de la cartera para XIRR: compras (-), ventas (+), dividendos (+), valor actual (+). */
export function portfolioFlows(txs: Tx[], valueEUR: number, today: string) {
  const flows: { date: string; amount: number }[] = [];
  for (const t of sortTxs(txs)) {
    const fx = t.fx ?? 1;
    if (t.kind === 'buy') flows.push({ date: t.date, amount: -((t.shares ?? 0) * (t.price ?? 0) + (t.fee ?? 0)) * fx });
    else if (t.kind === 'sell') flows.push({ date: t.date, amount: ((t.shares ?? 0) * (t.price ?? 0) - (t.fee ?? 0)) * fx });
    else if (t.kind === 'dividend' || t.kind === 'option') flows.push({ date: t.date, amount: t.amount ?? 0 });
  }
  flows.push({ date: today, amount: valueEUR });
  return flows;
}
