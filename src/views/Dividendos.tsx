import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ViewProps } from '../App';
import { dividendsByMonth } from '../engine/portfolio';
import { eur, MONTHS, MONTHS_LONG, parseNum, pct, today, usePrivacy } from '../format';
import { Kpi } from '../components/ui';

function heatColor(v: number, max: number) {
  if (!v) return 'transparent';
  const t = Math.min(1, v / (max || 1));
  // de oro claro a oro profundo
  const a = 0.14 + t * 0.86;
  return `rgba(192, 138, 30, ${a.toFixed(2)})`;
}

export function simulate(opts: { start: number; target: number; contribution: number; yieldPct: number; growthPct: number; reinvest: boolean }) {
  let annual = opts.start;
  const pts: { m: number; monthly: number }[] = [{ m: 0, monthly: annual / 12 }];
  for (let m = 1; m <= 12 * 60; m++) {
    const reinvested = opts.reinvest ? annual / 12 : 0;
    annual += (opts.contribution + reinvested) * (opts.yieldPct / 100);
    if (m % 12 === 0) annual *= 1 + opts.growthPct / 100;
    if (m % 3 === 0) pts.push({ m, monthly: annual / 12 });
    if (annual / 12 >= opts.target) return { months: m, pts };
  }
  return { months: undefined, pts };
}

export function Dividendos({ data, stats }: ViewProps) {
  const privacy = usePrivacy();
  const t = today();
  const year = Number(t.slice(0, 4));
  const byMonth = useMemo(() => dividendsByMonth(data.txs), [data.txs]);
  const years = Object.keys(byMonth).sort();
  const cur = byMonth[year] ?? Array(12).fill(0);
  const prev = byMonth[year - 1] ?? Array(12).fill(0);
  const prevYTD = prev.slice(0, Number(t.slice(5, 7))).reduce((a, b) => a + b, 0);
  const curYTD = cur.reduce((a, b) => a + b, 0);
  const max = Math.max(0, ...Object.values(byMonth).flat());

  const chart = MONTHS.map((m, i) => ({ m, [String(year)]: cur[i], [String(year - 1)]: prev[i] }));

  const byCompany = useMemo(() => {
    const names = new Map(data.assets.map((a) => [a.id, a.name]));
    const m = new Map<string, number>();
    for (const x of data.txs) {
      if (x.kind !== 'dividend') continue;
      const k = x.assetId ? names.get(x.assetId) ?? '—' : x.label ?? 'Otros';
      m.set(k, (m.get(k) ?? 0) + (x.amount ?? 0));
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [data.txs, data.assets]);
  const topCompany = byCompany[0]?.[1] ?? 1;

  const bestMonth = cur.indexOf(Math.max(...cur));

  // simulador
  const [target, setTarget] = useState(String(data.settings.costOfLiving || 1000));
  const [contribution, setContribution] = useState('300');
  const [yieldPct, setYieldPct] = useState(((stats.currentYield || 0.04) * 100).toFixed(1).replace('.', ','));
  const [growth, setGrowth] = useState('5');
  const [reinvest, setReinvest] = useState(true);
  const sim = useMemo(
    () =>
      simulate({
        start: stats.dividends12mEUR,
        target: parseNum(target) ?? 0,
        contribution: parseNum(contribution) ?? 0,
        yieldPct: parseNum(yieldPct) ?? 0,
        growthPct: parseNum(growth) ?? 0,
        reinvest,
      }),
    [stats.dividends12mEUR, target, contribution, yieldPct, growth, reinvest],
  );
  const reach = sim.months != null ? new Date(Date.UTC(year, Number(t.slice(5, 7)) - 1 + sim.months, 1)) : undefined;

  return (
    <div className="stack">
      <h1>Dividendos</h1>

      <dl className="kpis">
        <Kpi label={`Cobrado en ${year}`} value={eur(curYTD, privacy)} />
        <Kpi label={`Mismo periodo ${year - 1}`} value={eur(prevYTD, privacy)} />
        <Kpi label="Crecimiento" value={prevYTD ? pct(curYTD / prevYTD - 1, true) : '—'} className={curYTD >= prevYTD ? 'pos' : 'neg'} />
        <Kpi label="Últimos 12 meses" value={eur(stats.dividends12mEUR, privacy)} />
        <Kpi label="Media mensual" value={eur(stats.monthlyDividendAvg, privacy)} />
        <Kpi label="Total cobrado" value={eur(stats.dividendsEUR, privacy)} />
        <Kpi label="Mejor mes del año" value={curYTD ? MONTHS_LONG[bestMonth] : '—'} />
        <Kpi label="Yield on cost" value={pct(stats.yoc)} />
      </dl>

      <section className="panel">
        <div className="panel-head"><h2>{year} frente a {year - 1}</h2></div>
        <div style={{ height: 260 }}>
          <ResponsiveContainer>
            <BarChart data={chart} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#e3e8e2" vertical={false} />
              <XAxis dataKey="m" tickLine={false} axisLine={false} />
              <YAxis width={48} tickLine={false} axisLine={false} tickFormatter={(v: number) => (privacy ? '' : `${v} €`)} />
              <Tooltip formatter={(v: number) => eur(v, privacy)} />
              <Legend />
              <Bar dataKey={String(year - 1)} fill="#e8d3a2" radius={[4, 4, 0, 0]} />
              <Bar dataKey={String(year)} fill="#c08a1e" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><h2>Mapa por meses</h2></div>
        <div className="heat" role="table" aria-label="Dividendos por año y mes">
          <div className="h" />
          {MONTHS.map((m) => <div key={m} className="h">{m}</div>)}
          <div className="h th t">Total</div>
          {years.map((y) => (
            <div key={y} style={{ display: 'contents' }} role="row">
              <div className="y">{y}</div>
              {byMonth[y].map((v, i) => (
                <div key={i} title={`${MONTHS_LONG[i]} ${y}: ${eur(v, privacy)}`} style={{ background: heatColor(v, max), color: v / (max || 1) > 0.55 ? '#fff' : 'var(--ink-2)' }}>
                  {v ? (privacy ? '•' : Math.round(v)) : ''}
                </div>
              ))}
              <div className="t">{eur(byMonth[y].reduce((a, b) => a + b, 0), privacy, 0)}</div>
            </div>
          ))}
        </div>
      </section>

      <div className="cols">
        <section className="panel">
          <div className="panel-head"><h2>Por empresa</h2><span className="muted small">desde el inicio</span></div>
          {byCompany.map(([name, v]) => (
            <div key={name} className="bar-row">
              <span className="label" title={name}>{name}</span>
              <span className="bar"><i style={{ width: `${(v / topCompany) * 100}%`, background: 'var(--gold)' }} /></span>
              <span className="right">{eur(v, privacy, 0)}</span>
            </div>
          ))}
        </section>

        <section className="panel">
          <div className="panel-head"><h2>¿Cuándo vivo de mis dividendos?</h2></div>
          <div className="grid-form">
            <label className="field"><span>Objetivo €/mes</span><input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
            <label className="field"><span>Aportación €/mes</span><input inputMode="decimal" value={contribution} onChange={(e) => setContribution(e.target.value)} /></label>
            <label className="field"><span>Yield de compra %</span><input inputMode="decimal" value={yieldPct} onChange={(e) => setYieldPct(e.target.value)} /></label>
            <label className="field"><span>Crecimiento dividendo %/año</span><input inputMode="decimal" value={growth} onChange={(e) => setGrowth(e.target.value)} /></label>
          </div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '12px 0' }}>
            <input type="checkbox" checked={reinvest} onChange={(e) => setReinvest(e.target.checked)} /> Reinvertir los dividendos
          </label>
          <p className="notice" style={{ background: 'var(--gold-2)', color: '#5e430c' }}>
            {reach
              ? <>Llegarías a <b>{eur(parseNum(target) ?? 0, privacy, 0)}/mes</b> hacia <b>{MONTHS_LONG[reach.getUTCMonth()]} de {reach.getUTCFullYear()}</b> (en {Math.floor(sim.months! / 12)} años y {sim.months! % 12} meses).</>
              : 'Con estos números no llegas al objetivo en 60 años. Prueba a subir la aportación.'}
          </p>
          <div style={{ height: 180, marginTop: 12 }}>
            <ResponsiveContainer>
              <LineChart data={sim.pts.map((p) => ({ año: year + p.m / 12, mensual: p.monthly }))} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="#e3e8e2" vertical={false} />
                <XAxis dataKey="año" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(v: number) => String(Math.floor(v))} tickLine={false} axisLine={false} />
                <YAxis width={48} tickLine={false} axisLine={false} tickFormatter={(v: number) => (privacy ? '' : `${Math.round(v)}`)} />
                <Tooltip formatter={(v: number) => [eur(v, privacy), 'Dividendo mensual']} labelFormatter={(v: number) => String(Math.floor(v))} />
                <Line type="monotone" dataKey="mensual" stroke="#c08a1e" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="muted small">Estimación orientativa: supone que el yield y el crecimiento se mantienen.</p>
        </section>
      </div>
    </div>
  );
}
