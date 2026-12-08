import { useMemo, useState } from 'react';
import type { ViewProps } from '../App';
import { sortTxs } from '../engine/portfolio';
import { TX_LABEL, type TxKind } from '../types';
import { TxRows } from './Activo';

export function Movimientos({ data, openTx }: ViewProps) {
  const [kind, setKind] = useState<TxKind | ''>('');
  const [year, setYear] = useState('');
  const [q, setQ] = useState('');
  const years = useMemo(() => [...new Set(data.txs.map((t) => t.date.slice(0, 4)))].sort().reverse(), [data.txs]);
  const byId = useMemo(() => new Map(data.assets.map((a) => [a.id, a])), [data.assets]);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return sortTxs(data.txs)
      .reverse()
      .filter((x) => (!kind || x.kind === kind) && (!year || x.date.startsWith(year)))
      .filter((x) => {
        if (!t) return true;
        const a = x.assetId ? byId.get(x.assetId) : undefined;
        return [a?.name, a?.ticker, x.label, x.note].some((v) => v?.toLowerCase().includes(t));
      });
  }, [data.txs, kind, year, q, byId]);
  const shown = rows.slice(0, 400);

  return (
    <div className="stack">
      <h1>Movimientos</h1>
      <section className="panel">
        <div className="grid-form" style={{ marginBottom: 14 }}>
          <label className="field"><span>Tipo</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as TxKind | '')}>
              <option value="">Todos</option>
              {(Object.keys(TX_LABEL) as TxKind[]).map((k) => <option key={k} value={k}>{TX_LABEL[k]}</option>)}
            </select>
          </label>
          <label className="field"><span>Año</span>
            <select value={year} onChange={(e) => setYear(e.target.value)}>
              <option value="">Todos</option>
              {years.map((y) => <option key={y}>{y}</option>)}
            </select>
          </label>
          <label className="field"><span>Buscar</span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Empresa, ticker o nota" /></label>
        </div>
        <p className="muted small" style={{ marginBottom: 8 }}>
          {rows.length} movimientos{rows.length > shown.length ? ` (se muestran los ${shown.length} más recientes)` : ''}
        </p>
        <TxRows txs={shown} assets={data.assets} openTx={openTx} showAsset />
      </section>
    </div>
  );
}
