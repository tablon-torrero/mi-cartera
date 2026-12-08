import { useMemo, useState } from 'react';
import { db, newId, nextSeq } from '../db';
import { fxFor, quoteMap } from '../engine/portfolio';
import { parseNum, today } from '../format';
import { TX_LABEL, type Asset, type AssetType, type Quote, type Tx, type TxKind } from '../types';
import { Modal } from './ui';
import { sheetIdOf, sheetRefOf } from '../importer/book';
import { SHEET_KINDS, syncSheet, txOps } from '../sync';

const KINDS: TxKind[] = ['buy', 'sell', 'dividend', 'option', 'split', 'deposit', 'withdrawal'];
const NEW = '__new__';

const s = (v: number | undefined) => (v == null ? '' : String(v).replace('.', ','));

export function TxForm({
  assets,
  quotes,
  initial,
  defaultAssetId,
  connected,
  onClose,
}: {
  assets: Asset[];
  quotes: Quote[];
  initial?: Tx;
  defaultAssetId?: string;
  /** conectada a la hoja de Google: se guarda allí */
  connected?: boolean;
  onClose: () => void;
}) {
  const sorted = useMemo(() => [...assets].sort((a, b) => a.name.localeCompare(b.name)), [assets]);
  const [kind, setKind] = useState<TxKind>(initial?.kind ?? 'buy');
  const [assetId, setAssetId] = useState(initial?.assetId ?? defaultAssetId ?? sorted[0]?.id ?? NEW);
  const [date, setDate] = useState(initial?.date ?? today());
  const [shares, setShares] = useState(s(initial?.shares));
  const [price, setPrice] = useState(s(initial?.price));
  const [fee, setFee] = useState(s(initial?.fee));
  const [fx, setFx] = useState(s(initial?.fx));
  const [amount, setAmount] = useState(s(initial?.amount));
  const [note, setNote] = useState(initial?.note ?? '');
  const [na, setNa] = useState({ ticker: '', name: '', currency: 'USD', country: '', sector: '', type: 'Acción' as AssetType });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const kinds = connected ? SHEET_KINDS : KINDS;
  const readOnly = Boolean(connected && initial && !sheetRefOf(initial.id));

  const needsAsset = !['deposit', 'withdrawal'].includes(kind);
  const isTrade = kind === 'buy' || kind === 'sell';
  const asset = assets.find((a) => a.id === assetId);
  const currency = assetId === NEW ? na.currency.toUpperCase() : asset?.currency ?? 'EUR';
  const fxNow = fxFor(currency, quoteMap(quotes));

  const total = (parseNum(shares) ?? 0) * (parseNum(price) ?? 0) + (kind === 'sell' ? -1 : 1) * (parseNum(fee) ?? 0);

  async function save() {
    setError('');
    if (busy || readOnly) return;
    setBusy(true);
    try {
      await doSave();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function doSave() {
    const creating = needsAsset && assetId === NEW;
    if (creating && (!na.ticker.trim() || !na.name.trim())) return setError('Escribe el ticker y el nombre de la empresa nueva.');
    if (!date) return setError('Pon la fecha.');
    const tx: Tx = { id: initial?.id ?? newId('t'), kind, date, seq: initial?.seq ?? (await nextSeq()), note: note.trim() || undefined, label: initial?.label };
    if (isTrade) {
      const sh = parseNum(shares);
      const px = parseNum(price);
      if (!sh || sh <= 0 || px == null) return setError('Pon acciones y precio.');
      tx.shares = sh;
      tx.price = px;
      tx.fee = parseNum(fee) ?? 0;
      tx.fx = currency === 'EUR' ? 1 : parseNum(fx) ?? fxNow;
      if (!tx.fx) return setError(`Pon el cambio ${currency}/EUR de ese día.`);
    } else if (kind === 'split') {
      const f = parseNum(shares);
      if (!f || f <= 0) return setError('Pon el factor del split (2 = cada acción pasa a ser 2).');
      tx.shares = f;
    } else {
      const a = parseNum(amount);
      if (a == null || a === 0) return setError('Pon el importe.');
      tx.amount = a;
      if (kind === 'option') {
        tx.fx = currency === 'EUR' ? 1 : initial?.kind === 'option' && initial.fx ? initial.fx : fxNow;
        if (connected && !tx.fx) return setError(`Falta el cambio ${currency}/EUR para guardar la prima.`);
      }
    }

    const newAsset = {
      ticker: na.ticker.trim().toUpperCase(),
      name: na.name.trim(),
      currency: na.currency.trim().toUpperCase() || 'EUR',
      country: na.country.trim(),
      sector: na.sector.trim(),
    };
    let aid: string | undefined = needsAsset ? assetId : undefined;

    if (connected) {
      if (creating) {
        // la empresa nueva ocupa una pestaña libre de la hoja
        const d = await syncSheet([{ type: 'addAsset', asset: newAsset }]);
        if (d.result?.sheetId == null) throw new Error('La hoja no ha creado la pestaña de la empresa.');
        aid = `s${d.result.sheetId}`;
        setAssetId(aid);
        await db.assets.update(aid, { type: na.type });
      }
      const gid = sheetIdOf(aid);
      if (gid == null) throw new Error('Esta empresa no está en la hoja de Google.');
      await syncSheet(txOps({ ...tx, assetId: aid }, initial, gid, currency));
    } else {
      if (creating) {
        aid = newId('a');
        await db.assets.add({ id: aid, ...newAsset, type: na.type });
      }
      await db.txs.put({ ...tx, assetId: aid });
    }
    onClose();
  }

  return (
    <Modal
      title={initial ? 'Editar movimiento' : 'Añadir movimiento'}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn primary" onClick={save} disabled={busy || readOnly}>{busy ? 'Guardando en la hoja…' : initial ? 'Guardar cambios' : 'Añadir'}</button>
        </>
      }
    >
      <div className="stack" style={{ gap: 12 }}>
        {readOnly && <p className="notice">Este movimiento viene de la hoja Ventas (posiciones ya cerradas). Para cambiarlo, edítalo en Google Sheets.</p>}
        <label className="field">
          <span>Tipo</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as TxKind)}>
            {kinds.map((k) => <option key={k} value={k}>{TX_LABEL[k]}</option>)}
            {initial?.kind === 'realized' && <option value="realized">{TX_LABEL.realized}</option>}
          </select>
        </label>

        {needsAsset && (
          <label className="field">
            <span>Empresa o ETF</span>
            <select value={assetId} onChange={(e) => setAssetId(e.target.value)}>
              {sorted.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.ticker})</option>)}
              <option value={NEW}>+ Empresa nueva…</option>
            </select>
          </label>
        )}

        {needsAsset && assetId === NEW && (
          <div className="grid-form">
            <label className="field"><span>Ticker</span><input value={na.ticker} onChange={(e) => setNa({ ...na, ticker: e.target.value })} placeholder="NYSE:KO" /><span className="hint">Como en Google Finance</span></label>
            <label className="field"><span>Nombre</span><input value={na.name} onChange={(e) => setNa({ ...na, name: e.target.value })} placeholder="Coca-Cola" /></label>
            <label className="field"><span>Divisa</span><input value={na.currency} onChange={(e) => setNa({ ...na, currency: e.target.value })} maxLength={3} /></label>
            <label className="field"><span>Tipo</span>
              <select value={na.type} onChange={(e) => setNa({ ...na, type: e.target.value as AssetType })}>
                <option>Acción</option><option>ETF</option><option>Otro</option>
              </select>
            </label>
            <label className="field"><span>País</span><input value={na.country} onChange={(e) => setNa({ ...na, country: e.target.value })} /></label>
            <label className="field"><span>Sector</span><input value={na.sector} onChange={(e) => setNa({ ...na, sector: e.target.value })} /></label>
          </div>
        )}

        <label className="field">
          <span>Fecha</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>

        {isTrade && (
          <div className="grid-form">
            <label className="field"><span>Acciones</span><input inputMode="decimal" value={shares} onChange={(e) => setShares(e.target.value)} /></label>
            <label className="field"><span>Precio ({currency})</span><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
            <label className="field"><span>Comisión ({currency})</span><input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="0" /></label>
            {currency !== 'EUR' && (
              <label className="field">
                <span>Cambio {currency}/EUR</span>
                <input inputMode="decimal" value={fx} onChange={(e) => setFx(e.target.value)} placeholder={fxNow ? String(fxNow).replace('.', ',') : ''} />
                <span className="hint">Del día de la operación. Vacío = cambio de hoy.</span>
              </label>
            )}
          </div>
        )}
        {isTrade && total > 0 && (
          <p className="muted small">
            Total: {total.toLocaleString('es-ES', { maximumFractionDigits: 2 })} {currency}
            {currency !== 'EUR' && (parseNum(fx) ?? fxNow) ? ` ≈ ${(total * (parseNum(fx) ?? fxNow ?? 0)).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })}` : ''}
          </p>
        )}

        {kind === 'split' && (
          <label className="field">
            <span>Factor</span>
            <input inputMode="decimal" value={shares} onChange={(e) => setShares(e.target.value)} placeholder="2" />
            <span className="hint">2 = split 2×1. Para un contrasplit 1×10 pon 0,1.</span>
          </label>
        )}

        {!isTrade && kind !== 'split' && (
          <label className="field">
            <span>Importe neto (EUR)</span>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            {kind === 'dividend' && <span className="hint">Lo que te llega a la cuenta, después de retenciones.</span>}
          </label>
        )}

        {!connected && (
          <label className="field">
            <span>Nota</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Opcional" />
          </label>
        )}

        {error && <p className="notice warn" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
