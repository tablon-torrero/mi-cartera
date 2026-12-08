import { useMemo, useState } from 'react';
import type { ViewProps } from '../App';
import { go } from '../App';
import type { AssetStats } from '../engine/portfolio';
import { eur, money, num, pct, signedEur, tone, usePrivacy } from '../format';
import { Seg } from '../components/ui';

type SortKey = 'name' | 'value' | 'pnl' | 'rent' | 'weight' | 'div';
type Show = 'open' | 'closed';

export function Cartera({ stats }: ViewProps) {
  const privacy = usePrivacy();
  const [show, setShow] = useState<Show>('open');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'value', dir: -1 });
  const [q, setQ] = useState('');
  const total = stats.valueEUR || 1;

  const rows = useMemo(() => {
    const list = (show === 'open' ? stats.open : stats.closed).filter((s) => {
      const t = q.trim().toLowerCase();
      return !t || s.asset.name.toLowerCase().includes(t) || s.asset.ticker.toLowerCase().includes(t);
    });
    const val = (s: AssetStats): number | string => {
      switch (sort.key) {
        case 'name': return s.asset.name.toLowerCase();
        case 'value': case 'weight': return s.valueEUR;
        case 'pnl': return show === 'open' ? s.pnlEUR : s.realizedEUR;
        case 'rent': return s.rentEUR;
        case 'div': return s.dividendsEUR;
      }
    };
    return [...list].sort((a, b) => {
      const x = val(a), y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [stats, show, sort, q]);

  const th = (key: SortKey, label: string, cls = 'num') => (
    <th className={cls} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
      <button onClick={() => setSort((p) => ({ key, dir: p.key === key ? ((-p.dir) as 1 | -1) : key === 'name' ? 1 : -1 }))}>
        {label}{sort.key === key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
      </button>
    </th>
  );

  return (
    <div className="stack">
      <h1>Cartera</h1>
      <section className="panel">
        <div className="panel-head">
          <Seg<Show>
            label="Posiciones"
            value={show}
            onChange={setShow}
            options={[
              { value: 'open', label: `Abiertas (${stats.open.length})` },
              { value: 'closed', label: `Cerradas (${stats.closed.length})` },
            ]}
          />
          <label className="field" style={{ minWidth: 200 }}>
            <input type="search" placeholder="Buscar empresa o ticker" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
          </label>
        </div>

        <div className="table-wrap pos-table">
          <table>
            <thead>
              <tr>
                {th('name', 'Empresa', '')}
                <th className="num">Acciones</th>
                <th className="num">Precio medio</th>
                <th className="num">Precio</th>
                {th('value', 'Valor')}
                {th('pnl', show === 'open' ? 'Ganancia' : 'Ganancia venta')}
                {th('rent', 'Rentab.')}
                {th('div', 'Dividendos')}
                {show === 'open' && th('weight', 'Peso')}
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const w = s.valueEUR / total;
                const pnl = show === 'open' ? s.pnlEUR : s.realizedEUR;
                return (
                  <tr key={s.asset.id} className="link" onClick={() => go('activo', s.asset.id)}>
                    <td>
                      <a href={`#/activo/${s.asset.id}`} className="name-cell" style={{ color: 'inherit', textDecoration: 'none' }} onClick={(e) => e.stopPropagation()}>
                        <b>{s.asset.name}</b>
                        <span>{s.asset.ticker} · {s.asset.currency}</span>
                      </a>
                    </td>
                    <td className="num">{num(s.shares, privacy)}</td>
                    <td className="num">{money(s.avgCost || undefined, s.asset.currency)}</td>
                    <td className="num">{money(s.price, s.asset.currency)}</td>
                    <td className="num">{eur(s.valueEUR, privacy)}</td>
                    <td className={`num ${tone(pnl)}`}>{signedEur(pnl, privacy)}</td>
                    <td className={`num ${tone(s.rentEUR)}`}>{show === 'open' ? pct(s.rentEUR, true) : '—'}</td>
                    <td className="num">{eur(s.dividendsEUR, privacy)}</td>
                    {show === 'open' && (
                      <td className="num">
                        <span className="weight"><i style={{ width: Math.max(2, w * 70) }} />{pct(w)}</span>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="pos-list">
          {rows.map((s) => {
            const pnl = show === 'open' ? s.pnlEUR : s.realizedEUR;
            return (
              <button key={s.asset.id} className="pos-item" onClick={() => go('activo', s.asset.id)}>
                <b>{s.asset.name}</b>
                <b className="r">{eur(s.valueEUR, privacy)}</b>
                <span className="muted small">{s.asset.ticker} · {num(s.shares, privacy)} acc.</span>
                <span className={`r small ${tone(pnl)}`}>{signedEur(pnl, privacy)}{show === 'open' ? ` · ${pct(s.rentEUR, true)}` : ''}</span>
              </button>
            );
          })}
        </div>

        {!rows.length && <p className="muted">No hay posiciones {show === 'open' ? 'abiertas' : 'cerradas'}{q ? ' con esa búsqueda' : ''}.</p>}
      </section>
    </div>
  );
}
