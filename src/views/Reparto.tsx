import { useMemo, useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import type { ViewProps } from '../App';
import { groupBy, type AssetStats } from '../engine/portfolio';
import { eur, pct, signedEur, tone, usePrivacy } from '../format';
import { Seg } from '../components/ui';

type By = 'sector' | 'country' | 'currency' | 'type' | 'group' | 'asset';

const COLORS = ['#0f5c55', '#c08a1e', '#5b8f6c', '#8c6bb1', '#3d7ea6', '#b2442f', '#7b8f3a', '#d07a4f', '#4c5c56', '#a3b8a9', '#e0b95a', '#6fa8a1'];

export function Reparto({ stats }: ViewProps) {
  const privacy = usePrivacy();
  const [by, setBy] = useState<By>('sector');
  const key: Record<By, (s: AssetStats) => string> = {
    sector: (s) => s.asset.sector,
    country: (s) => s.asset.country,
    currency: (s) => s.asset.currency,
    type: (s) => s.asset.type,
    group: (s) => s.asset.group ?? '',
    asset: (s) => s.asset.name,
  };
  const groups = useMemo(() => groupBy(stats.open, key[by]), [stats.open, by]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = stats.valueEUR || 1;

  // quién suma y quién resta
  const contrib = [...stats.open].sort((a, b) => b.pnlEUR - a.pnlEUR);
  const maxAbs = Math.max(1, ...contrib.map((c) => Math.abs(c.pnlEUR)));

  return (
    <div className="stack">
      <h1>Reparto</h1>
      <section className="panel">
        <div className="panel-head">
          <Seg<By>
            label="Agrupar por"
            value={by}
            onChange={setBy}
            options={[
              { value: 'sector', label: 'Sector' },
              { value: 'country', label: 'País' },
              { value: 'currency', label: 'Divisa' },
              { value: 'type', label: 'Tipo' },
              { value: 'group', label: 'Grupo' },
              { value: 'asset', label: 'Empresa' },
            ]}
          />
        </div>
        <div className="cols" style={{ alignItems: 'center' }}>
          <div style={{ height: 280 }}>
            <ResponsiveContainer>
              <PieChart>
                <Pie data={groups} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="92%" paddingAngle={1} stroke="none">
                  {groups.map((g, i) => <Cell key={g.name} fill={COLORS[i % COLORS.length]} />)}
                </Pie>
                <Tooltip formatter={(v: number, n: string) => [`${pct(v / total)} · ${eur(v, privacy, 0)}`, n]} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Nombre</th><th className="num">Peso</th><th className="num">Valor</th><th className="num">Ganancia</th></tr>
              </thead>
              <tbody>
                {groups.map((g, i) => (
                  <tr key={g.name}>
                    <td><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: COLORS[i % COLORS.length], marginRight: 8 }} />{g.name}</td>
                    <td className="num">{pct(g.value / total)}</td>
                    <td className="num">{eur(g.value, privacy, 0)}</td>
                    <td className={`num ${tone(g.value - g.invested)}`}>{signedEur(g.value - g.invested, privacy)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><h2>Quién suma y quién resta</h2><span className="muted small">ganancia en EUR de cada posición abierta</span></div>
        {contrib.map((c) => (
          <div key={c.asset.id} className="bar-row" style={{ gridTemplateColumns: 'minmax(90px,180px) 1fr 1fr 90px' }}>
            <a className="label" href={`#/activo/${c.asset.id}`} style={{ color: 'inherit' }}>{c.asset.name}</a>
            <span className="bar" style={{ background: 'none', display: 'flex', justifyContent: 'flex-end' }}>
              {c.pnlEUR < 0 && <i style={{ width: `${(-c.pnlEUR / maxAbs) * 100}%`, background: 'var(--neg)' }} />}
            </span>
            <span className="bar" style={{ background: 'none' }}>
              {c.pnlEUR > 0 && <i style={{ width: `${(c.pnlEUR / maxAbs) * 100}%`, background: 'var(--pos)' }} />}
            </span>
            <span className={`right ${tone(c.pnlEUR)}`}>{signedEur(c.pnlEUR, privacy)}</span>
          </div>
        ))}
      </section>
    </div>
  );
}
