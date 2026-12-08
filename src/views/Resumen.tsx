import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ViewProps } from '../App';
import { go } from '../App';
import { nextDividendGoal, portfolioFlows, xirr } from '../engine/portfolio';
import { eur, fdate, pct, signedEur, today, tone, usePrivacy } from '../format';
import { Kpi, Seg } from '../components/ui';

type Range = '3m' | '1a' | 'ytd' | 'todo';

export function Resumen({ data, stats }: ViewProps) {
  const privacy = usePrivacy();
  const s = stats;
  const liquidity = data.settings.liquidity || 0;
  const monthly = s.monthlyDividendAvg;
  const goal = nextDividendGoal(monthly);
  const prevGoal = [0, 20, 50, 100, 150, 200, 300, 400, 500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000].filter((g) => g < goal).pop() ?? 0;
  const ladder = goal > prevGoal ? Math.min(1, (monthly - prevGoal) / (goal - prevGoal)) : 1;
  const investGoal = data.settings.investGoal;
  const irr = useMemo(() => xirr(portfolioFlows(data.txs, s.valueEUR, today())), [data.txs, s.valueEUR]);

  const [range, setRange] = useState<Range>('todo');
  const series = useMemo(() => {
    const pts = data.history.filter((h) => Math.abs(h.rent) < 5).map((h) => ({ date: h.date, rent: h.rent }));
    const t = today();
    if (!pts.length || pts[pts.length - 1].date !== t) pts.push({ date: t, rent: s.rentEUR });
    const from =
      range === 'todo' ? '' : range === 'ytd' ? `${t.slice(0, 4)}-01-01` : new Date(Date.now() - (range === '3m' ? 91 : 365) * 864e5).toISOString().slice(0, 10);
    return pts.filter((p) => p.date >= from).map((p) => ({ ...p, t: Date.parse(p.date) }));
  }, [data.history, s.rentEUR, range]);

  const movers = [...s.open].sort((a, b) => b.rentEUR - a.rentEUR);
  const best = movers.slice(0, 4);
  const worst = movers.slice(-4).reverse();

  return (
    <div className="stack">
      <h1>Resumen</h1>

      <section className="hero">
        <div className="hero-value">
          <div>
            <p className="label">Valor de la cartera</p>
            <p className="big">{eur(s.valueEUR + liquidity, privacy, 0)}</p>
          </div>
          <p className={`pnl ${tone(s.pnlEUR)}`}>
            {signedEur(s.pnlEUR, privacy)} · {pct(s.rentEUR, true)} sobre lo invertido
          </p>
          <dl className="hero-figs">
            <div><dt>Invertido</dt><dd>{eur(s.investedEUR, privacy, 0)}</dd></div>
            <div><dt>Liquidez</dt><dd>{eur(liquidity, privacy, 0)}</dd></div>
            <div><dt>Posiciones</dt><dd>{s.open.length}</dd></div>
          </dl>
        </div>

        <div className="income">
          <div>
            <p className="label">Tus dividendos pagan de media</p>
            <p className="big">{eur(monthly, privacy)}<small>/mes</small></p>
          </div>
          <div className="ladder">
            <div className="ladder-track" role="progressbar" aria-valuemin={prevGoal} aria-valuemax={goal} aria-valuenow={Math.round(monthly)} aria-label="Progreso hacia el siguiente objetivo de dividendo mensual">
              <i className="ladder-fill" style={{ width: `${ladder * 100}%` }} />
            </div>
            <div className="ladder-legend">
              <span>{eur(prevGoal, privacy, 0)}</span>
              <span>Siguiente objetivo: {eur(goal, privacy, 0)}/mes</span>
            </div>
          </div>
          <p className="small" style={{ color: '#7a5a17' }}>
            {eur(s.dividendsYearEUR, privacy)} cobrados este año · yield on cost {pct(s.yoc)} · yield actual {pct(s.currentYield)}
          </p>
        </div>
      </section>

      <dl className="kpis">
        <Kpi label="Ganancia total" value={signedEur(s.pnlTotalEUR, privacy)} className={tone(s.pnlTotalEUR)} />
        <Kpi label="Rentabilidad + dividendos" value={pct(s.rentWithDividends, true)} className={tone(s.rentWithDividends)} />
        <Kpi label="Rentabilidad anual (XIRR)" value={irr == null ? '—' : pct(irr, true)} className={tone(irr ?? 0)} />
        <Kpi label="Sin efecto divisa" value={pct(s.rentLocal, true)} className={tone(s.rentLocal)} />
        <Kpi label="Dividendos totales" value={eur(s.dividendsEUR, privacy)} />
        <Kpi label="Ganancia de ventas" value={signedEur(s.realizedEUR, privacy)} className={tone(s.realizedEUR)} />
        {investGoal > 0 && <Kpi label={`Objetivo ${eur(investGoal, privacy, 0)}`} value={pct((s.valueEUR + liquidity) / investGoal)} />}
        {data.settings.costOfLiving > 0 && <Kpi label="Independencia financiera" value={pct(monthly / data.settings.costOfLiving)} />}
      </dl>

      <section className="panel">
        <div className="panel-head">
          <h2>Rentabilidad acumulada</h2>
          <Seg<Range>
            label="Periodo"
            value={range}
            onChange={setRange}
            options={[
              { value: '3m', label: '3 meses' },
              { value: 'ytd', label: 'Este año' },
              { value: '1a', label: '1 año' },
              { value: 'todo', label: 'Todo' },
            ]}
          />
        </div>
        {series.length > 1 ? (
          <div style={{ height: 260 }}>
            <ResponsiveContainer>
              <AreaChart data={series} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0f5c55" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#0f5c55" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#e3e8e2" vertical={false} />
                <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={(t: number) => fdate(new Date(t).toISOString())} minTickGap={50} tickLine={false} axisLine={false} />
                <YAxis tickFormatter={(v: number) => pct(v).replace(',00', '')} width={56} tickLine={false} axisLine={false} />
                <Tooltip formatter={(v: number) => [pct(v), 'Rentabilidad']} labelFormatter={(t: number) => fdate(new Date(t).toISOString())} />
                <Area type="monotone" dataKey="rent" stroke="#0f5c55" strokeWidth={2} fill="url(#g)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="muted">La gráfica aparece cuando haya más de un día de datos.</p>
        )}
        <p className="muted small" style={{ marginTop: 8 }}>
          Se guarda un punto cada día que abres la app. El histórico anterior viene de la hoja (pestaña Rent).
        </p>
      </section>

      <div className="cols">
        <section className="panel">
          <div className="panel-head"><h2>Las que más suben</h2></div>
          <div className="rank">
            {best.map((a) => (
              <a key={a.asset.id} className="rank-row" href={`#/activo/${a.asset.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                <span>{a.asset.name}</span>
                <span className={tone(a.rentEUR)}>{pct(a.rentEUR, true)}</span>
              </a>
            ))}
          </div>
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Las que más bajan</h2></div>
          <div className="rank">
            {worst.map((a) => (
              <a key={a.asset.id} className="rank-row" href={`#/activo/${a.asset.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                <span>{a.asset.name}</span>
                <span className={tone(a.rentEUR)}>{pct(a.rentEUR, true)}</span>
              </a>
            ))}
          </div>
        </section>
      </div>

      {s.missingPrices.length > 0 && (
        <p className="notice warn">
          Sin precio actual: {s.missingPrices.join(', ')}. Configura la hoja de precios en <a href="#/ajustes" onClick={() => go('ajustes')}>Ajustes</a> o pon el precio a mano en la ficha.
        </p>
      )}
    </div>
  );
}
