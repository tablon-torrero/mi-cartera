import { useState } from 'react';
import type { ViewProps } from '../App';
import { go } from '../App';
import { db } from '../db';
import { fxKey, sortTxs } from '../engine/portfolio';
import { eur, fdate, money, num, parseNum, pct, signedEur, tone, usePrivacy } from '../format';
import { TX_LABEL, type Asset, type AssetType, type Tx } from '../types';
import { Icon, Kpi, Modal } from '../components/ui';

export function TxRows({ txs, assets, openTx, showAsset }: { txs: Tx[]; assets: Asset[]; openTx: ViewProps['openTx']; showAsset?: boolean }) {
  const privacy = usePrivacy();
  const byId = new Map(assets.map((a) => [a.id, a]));
  const del = async (t: Tx) => {
    if (confirm(`¿Borrar ${TX_LABEL[t.kind].toLowerCase()} del ${fdate(t.date)}? No se puede deshacer.`)) await db.txs.delete(t.id);
  };
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Tipo</th>
            {showAsset && <th>Empresa</th>}
            <th className="num">Acciones</th>
            <th className="num">Precio</th>
            <th className="num">Comisión</th>
            <th className="num">Importe EUR</th>
            <th><span className="sr-only">Acciones</span></th>
          </tr>
        </thead>
        <tbody>
          {txs.map((t) => {
            const a = t.assetId ? byId.get(t.assetId) : undefined;
            const cur = a?.currency ?? 'EUR';
            const total =
              t.kind === 'buy' ? -((t.shares ?? 0) * (t.price ?? 0) + (t.fee ?? 0)) * (t.fx ?? 1)
              : t.kind === 'sell' ? ((t.shares ?? 0) * (t.price ?? 0) - (t.fee ?? 0)) * (t.fx ?? 1)
              : t.kind === 'split' ? undefined
              : t.kind === 'withdrawal' ? -(t.amount ?? 0)
              : t.amount;
            return (
              <tr key={t.id}>
                <td>{fdate(t.date)}</td>
                <td>
                  <span className={`chip ${t.kind === 'dividend' || t.kind === 'option' ? 'gold' : t.kind === 'sell' ? 'red' : ''}`}>{TX_LABEL[t.kind]}</span>
                  {t.note && <span className="muted small"> {t.note}</span>}
                </td>
                {showAsset && (
                  <td>{a ? <a href={`#/activo/${a.id}`}>{a.name}</a> : <span className="muted">{t.label ?? '—'}</span>}</td>
                )}
                <td className="num">{t.kind === 'split' ? `×${num(t.shares)}` : t.shares != null ? num(t.shares, privacy) : ''}</td>
                <td className="num">{t.price != null ? money(t.price, cur) : ''}</td>
                <td className="num">{t.fee ? money(t.fee, cur, privacy) : ''}</td>
                <td className={`num ${tone(total ?? 0)}`}>{total == null ? '' : signedEur(total, privacy)}</td>
                <td className="num">
                  <button className="btn icon ghost" onClick={() => openTx({ txId: t.id, assetId: t.assetId })} aria-label="Editar"><Icon name="edit" /></button>
                  <button className="btn icon ghost danger" onClick={() => del(t)} aria-label="Borrar"><Icon name="trash" /></button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AssetEditor({ asset, price, fx, onClose }: { asset: Asset; price?: number; fx?: number; onClose: () => void }) {
  const [a, setA] = useState(asset);
  const [p, setP] = useState(price == null ? '' : String(price).replace('.', ','));
  const [f, setF] = useState(fx == null ? '' : String(fx).replace('.', ','));
  const save = async () => {
    const now = new Date().toISOString();
    await db.assets.put({ ...a, ticker: a.ticker.trim().toUpperCase(), currency: a.currency.trim().toUpperCase() });
    const pv = parseNum(p);
    if (pv != null) await db.quotes.put({ key: a.ticker.trim().toUpperCase(), value: pv, updated: now });
    const fv = parseNum(f);
    if (fv != null && a.currency !== 'EUR') await db.quotes.put({ key: fxKey(a.currency.toUpperCase()), value: fv, updated: now });
    onClose();
  };
  const set = (k: keyof Asset) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setA({ ...a, [k]: e.target.value });
  return (
    <Modal title="Editar empresa" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" onClick={save}>Guardar</button></>}>
      <div className="grid-form">
        <label className="field"><span>Nombre</span><input value={a.name} onChange={set('name')} /></label>
        <label className="field"><span>Ticker</span><input value={a.ticker} onChange={set('ticker')} /></label>
        <label className="field"><span>Divisa</span><input value={a.currency} onChange={set('currency')} maxLength={3} /></label>
        <label className="field"><span>Tipo</span>
          <select value={a.type} onChange={(e) => setA({ ...a, type: e.target.value as AssetType })}><option>Acción</option><option>ETF</option><option>Otro</option></select>
        </label>
        <label className="field"><span>País</span><input value={a.country} onChange={set('country')} /></label>
        <label className="field"><span>Sector</span><input value={a.sector} onChange={set('sector')} /></label>
        <label className="field"><span>Grupo</span><input value={a.group ?? ''} onChange={set('group')} placeholder="Núcleo, Satélite…" /></label>
        <label className="field"><span>Precio actual ({a.currency})</span><input inputMode="decimal" value={p} onChange={(e) => setP(e.target.value)} /><span className="hint">Se sobrescribe al actualizar precios.</span></label>
        {a.currency !== 'EUR' && <label className="field"><span>Cambio {a.currency}/EUR hoy</span><input inputMode="decimal" value={f} onChange={(e) => setF(e.target.value)} /></label>}
      </div>
    </Modal>
  );
}

export function Activo({ data, stats, openTx, id }: ViewProps & { id: string }) {
  const privacy = usePrivacy();
  const [editing, setEditing] = useState(false);
  const s = stats.assets.find((x) => x.asset.id === id);
  if (!s) return <p className="muted">No existe esta empresa. <a href="#/cartera">Volver a la cartera</a></p>;
  const a = s.asset;
  const txs = sortTxs(data.txs.filter((t) => t.assetId === id)).reverse();
  const weight = stats.valueEUR ? s.valueEUR / stats.valueEUR : 0;

  const removeAsset = async () => {
    if (!confirm(`¿Borrar ${a.name} y sus ${txs.length} movimientos? No se puede deshacer.`)) return;
    await db.transaction('rw', db.assets, db.txs, async () => {
      await db.txs.where('assetId').equals(id).delete();
      await db.assets.delete(id);
    });
    go('cartera');
  };

  return (
    <div className="stack">
      <div>
        <a href="#/cartera" className="btn ghost" style={{ paddingLeft: 0 }}><Icon name="back" />Cartera</a>
      </div>
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>{a.name}</h1>
          <p className="muted">
            {a.ticker} · {a.currency} · {a.type}{a.sector ? ` · ${a.sector}` : ''}{a.country ? ` · ${a.country}` : ''}{a.group ? ` · ${a.group}` : ''}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn" onClick={() => setEditing(true)}><Icon name="edit" />Editar</button>
          <button className="btn danger" onClick={removeAsset}><Icon name="trash" />Borrar</button>
        </div>
      </div>

      <dl className="kpis">
        <Kpi label="Valor" value={eur(s.valueEUR, privacy)} />
        <Kpi label="Ganancia" value={signedEur(s.pnlEUR, privacy)} className={tone(s.pnlEUR)} />
        <Kpi label="Rentabilidad EUR" value={s.open ? pct(s.rentEUR, true) : '—'} className={tone(s.rentEUR)} />
        <Kpi label={`Rentabilidad ${a.currency}`} value={s.open ? pct(s.rentLocal, true) : '—'} className={tone(s.rentLocal)} />
        <Kpi label="Acciones" value={num(s.shares, privacy)} />
        <Kpi label="Precio medio" value={money(s.avgCost || undefined, a.currency)} />
        <Kpi label="Precio actual" value={money(s.price, a.currency)} />
        <Kpi label="Invertido" value={eur(s.investedEUR, privacy)} />
        <Kpi label="Dividendos cobrados" value={eur(s.dividendsEUR, privacy)} />
        <Kpi label="Yield on cost (12 m)" value={pct(s.yoc)} />
        <Kpi label="Ganancia de ventas" value={signedEur(s.realizedEUR, privacy)} className={tone(s.realizedEUR)} />
        <Kpi label="Peso en cartera" value={pct(weight)} />
        {s.optionsEUR !== 0 && <Kpi label="Primas de opciones" value={eur(s.optionsEUR, privacy)} />}
      </dl>

      <section className="panel">
        <div className="panel-head">
          <h2>Movimientos</h2>
          <button className="btn primary" onClick={() => openTx({ assetId: id })}><Icon name="plus" />Añadir</button>
        </div>
        {txs.length ? <TxRows txs={txs} assets={data.assets} openTx={openTx} /> : <p className="muted">Aún no hay movimientos.</p>}
      </section>

      {editing && <AssetEditor asset={a} price={s.price} fx={s.fxNow} onClose={() => setEditing(false)} />}
    </div>
  );
}
