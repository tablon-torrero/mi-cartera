import { useState } from 'react';
import type { ViewProps } from '../App';
import { go } from '../App';
import { db, exportBackup, importBackup, replaceAll, saveSettings } from '../db';
import { computePortfolio } from '../engine/portfolio';
import { eur, parseNum, today } from '../format';
import type { ImportResult } from '../importer/excel';
import { sheetTemplate } from '../prices';
import { Icon } from '../components/ui';
import { LockScreen } from '../components/LockScreen';
import { createPinRecord } from '../lock';
import { linkOf, syncSheet, useSyncStatus } from '../sync';

function runImport(file: File): Promise<ImportResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../importer/worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      worker.terminate();
      if (e.data.ok) resolve(e.data.result);
      else reject(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || 'No se pudo leer el archivo.'));
    };
    file.arrayBuffer().then((buf) => worker.postMessage(buf, [buf]), reject);
  });
}

export function Ajustes({ data }: ViewProps) {
  const st = data.settings;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'warn' | ''; text: React.ReactNode } | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [form, setForm] = useState({
    liquidity: String(st.liquidity || '').replace('.', ','),
    costOfLiving: String(st.costOfLiving || '').replace('.', ','),
    investGoal: String(st.investGoal || '').replace('.', ','),
    priceCsvUrl: st.priceCsvUrl,
  });
  const [copied, setCopied] = useState(false);
  const [changingPin, setChangingPin] = useState(false);
  const connected = Boolean(linkOf(st));
  const sync = useSyncStatus();
  const [link, setLink] = useState({ url: '', token: '' });

  const onExcel = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    setMsg({ tone: '', text: 'Leyendo la Excel… puede tardar unos segundos.' });
    try {
      const r = await runImport(f);
      setPreview(r);
      setMsg(null);
    } catch (e) {
      setMsg({ tone: 'warn', text: `No se pudo importar: ${e instanceof Error ? e.message : e}` });
    } finally {
      setBusy(false);
    }
  };

  const confirmImport = async () => {
    if (!preview) return;
    if (data.assets.length && !confirm('Esto sustituye todos los datos actuales de la app por los de la Excel. ¿Seguir?')) return;
    await replaceAll(preview);
    setPreview(null);
    setMsg({ tone: 'ok', text: 'Excel importada.' });
    go('resumen');
  };

  const saveGeneral = async () => {
    const general = {
      liquidity: parseNum(form.liquidity) ?? 0,
      costOfLiving: parseNum(form.costOfLiving) ?? 0,
      investGoal: parseNum(form.investGoal) ?? 0,
    };
    if (connected) {
      setBusy(true);
      try {
        await syncSheet([{ type: 'updateSettings', settings: general }]);
        setMsg({ tone: 'ok', text: 'Ajustes guardados en la hoja de Google.' });
      } catch (e) {
        setMsg({ tone: 'warn', text: e instanceof Error ? e.message : String(e) });
      } finally {
        setBusy(false);
      }
      return;
    }
    await saveSettings({ ...general, priceCsvUrl: form.priceCsvUrl.trim() });
    setMsg({ tone: 'ok', text: 'Ajustes guardados.' });
  };

  const connect = async () => {
    const l = { url: link.url.trim(), token: link.token.trim() };
    if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(l.url) || !l.token) {
      return setMsg({ tone: 'warn', text: 'Pega la dirección del puente (termina en /exec) y su clave.' });
    }
    if (data.assets.length && !confirm('Los datos de la app se sustituyen por los de la hoja de Google. ¿Seguir?')) return;
    setBusy(true);
    try {
      await syncSheet([], l);
      await saveSettings({ sheetUrl: l.url, sheetToken: l.token });
      setLink({ url: '', token: '' });
      setMsg({ tone: 'ok', text: 'Conectada a la hoja de Google.' });
    } catch (e) {
      setMsg({ tone: 'warn', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!confirm('La app deja de leer y escribir en la hoja de Google. Los datos que ya tiene se quedan en este dispositivo. ¿Desconectar?')) return;
    await saveSettings({ sheetUrl: undefined, sheetToken: undefined });
    setMsg({ tone: 'ok', text: 'Desconectada. Los cambios ya solo se guardan en este dispositivo.' });
  };

  const syncNow = async () => {
    try {
      await syncSheet();
      setMsg({ tone: 'ok', text: 'Datos al día con la hoja de Google.' });
    } catch (e) {
      setMsg({ tone: 'warn', text: e instanceof Error ? e.message : String(e) });
    }
  };

  const download = async () => {
    const b = await exportBackup();
    const blob = new Blob([JSON.stringify(b, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cartera-copia-${today()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const restore = async (f?: File) => {
    if (!f) return;
    if (!confirm('Esto sustituye todos los datos actuales por los de la copia. ¿Seguir?')) return;
    try {
      await importBackup(JSON.parse(await f.text()));
      setMsg({ tone: 'ok', text: 'Copia restaurada.' });
    } catch (e) {
      setMsg({ tone: 'warn', text: e instanceof Error ? e.message : String(e) });
    }
  };

  const wipe = async () => {
    if (!confirm('¿Borrar todos los datos de la app en este dispositivo? Descarga antes una copia si la quieres conservar. No se puede deshacer.')) return;
    await Promise.all([db.assets.clear(), db.txs.clear(), db.quotes.clear(), db.history.clear()]);
    setMsg({ tone: 'ok', text: 'Datos borrados.' });
  };

  const template = sheetTemplate(data.assets, st.baseCurrency);
  const pv = preview ? computePortfolio(preview.assets, preview.txs, preview.quotes, today()) : undefined;

  return (
    <div className="stack">
      <h1>Ajustes</h1>
      {msg && <p className={`notice ${msg.tone}`} role="status">{msg.text}</p>}

      <section className="panel stack" style={{ gap: 12 }}>
        <h2>Manual de uso</h2>
        <p className="muted">Qué es cada pantalla, dónde está cada pestaña de tu hoja y cómo apuntar compras, ventas y dividendos.</p>
        <a className="btn primary" style={{ alignSelf: 'flex-start' }} href="./manual.html">Abrir el manual</a>
      </section>

      <section className="panel stack" style={{ gap: 12 }}>
        <h2>Hoja de Google</h2>
        {connected ? (
          <>
            <p className="muted">
              La app está conectada a tu hoja de Google. Lo que añades, cambias o borras aquí se guarda en la hoja, y lo que cambias en la hoja aparece aquí al sincronizar. Los precios los pone la hoja con Google Finance.
            </p>
            <p className="small">
              {st.lastSync ? <>Última sincronización: {new Date(st.lastSync).toLocaleString('es-ES')}. </> : null}
              {st.sheetDocUrl && <a href={st.sheetDocUrl} target="_blank" rel="noreferrer">Abrir la hoja</a>}
            </p>
            {sync.error && <p className="notice warn">{sync.error}</p>}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn primary" onClick={syncNow} disabled={sync.busy}><Icon name="refresh" className={sync.busy ? 'spin' : undefined} />{sync.busy ? 'Sincronizando…' : 'Sincronizar ahora'}</button>
              <button className="btn" onClick={disconnect} disabled={sync.busy}>Desconectar</button>
            </div>
          </>
        ) : (
          <>
            <p className="muted">Conecta la app a una copia de la hoja «Cartera» con el puente de Apps Script instalado. El enlace privado ya la conecta solo; esto es para hacerlo a mano.</p>
            <div className="grid-form">
              <label className="field"><span>Dirección del puente</span><input value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })} placeholder="https://script.google.com/macros/s/…/exec" /></label>
              <label className="field"><span>Clave</span><input value={link.token} onChange={(e) => setLink({ ...link, token: e.target.value })} autoComplete="off" /></label>
            </div>
            <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={connect} disabled={busy}>{busy ? 'Conectando…' : 'Conectar'}</button>
          </>
        )}
      </section>

      {!connected && (
      <section className="panel stack" style={{ gap: 12 }}>
        <h2>Importar la Excel</h2>
        <p className="muted">Lee cada hoja de empresa (compras, ventas, splits, dividendos y opciones), la hoja Ventas y el histórico de rentabilidad. Los precios se toman de la última vez que se abrió en Google Sheets.</p>
        <label className="btn" style={{ alignSelf: 'flex-start' }}>
          <Icon name="upload" />{busy ? 'Leyendo…' : 'Elegir archivo .xlsx'}
          <input type="file" accept=".xlsx,.xls" hidden disabled={busy} onChange={(e) => onExcel(e.target.files?.[0])} />
        </label>
        {preview && pv && (
          <div className="notice">
            <p><b>{preview.assets.length} empresas</b> y <b>{preview.txs.length} movimientos</b> encontrados.</p>
            <table style={{ margin: '10px 0', maxWidth: 480 }}>
              <thead><tr><th></th><th className="num">Excel</th><th className="num">App</th></tr></thead>
              <tbody>
                <tr><td>Invertido</td><td className="num">{eur(preview.excelTotals.invested)}</td><td className="num">{eur(pv.investedEUR)}</td></tr>
                <tr><td>Valor</td><td className="num">{eur(preview.excelTotals.value)}</td><td className="num">{eur(pv.valueEUR)}</td></tr>
                <tr><td>Dividendos</td><td className="num">{eur(preview.excelTotals.dividends)}</td><td className="num">{eur(pv.dividendsEUR)}</td></tr>
                <tr><td>Ganancia de ventas</td><td className="num">{eur(preview.excelTotals.realized)}</td><td className="num">{eur(pv.realizedEUR)}</td></tr>
              </tbody>
            </table>
            {preview.warnings.length > 0 && (
              <details><summary>{preview.warnings.length} avisos</summary><ul>{preview.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></details>
            )}
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <button className="btn primary" onClick={confirmImport}>Importar estos datos</button>
              <button className="btn" onClick={() => setPreview(null)}>Cancelar</button>
            </div>
          </div>
        )}
      </section>
      )}

      <section className="panel stack" style={{ gap: 12 }}>
        <h2>Datos generales</h2>
        <div className="grid-form">
          <label className="field"><span>Liquidez sin invertir (€)</span><input inputMode="decimal" value={form.liquidity} onChange={(e) => setForm({ ...form, liquidity: e.target.value })} /></label>
          <label className="field"><span>Coste de vida mensual (€)</span><input inputMode="decimal" value={form.costOfLiving} onChange={(e) => setForm({ ...form, costOfLiving: e.target.value })} /><span className="hint">Para calcular la independencia financiera.</span></label>
          <label className="field"><span>Objetivo de inversión (€)</span><input inputMode="decimal" value={form.investGoal} onChange={(e) => setForm({ ...form, investGoal: e.target.value })} /></label>
        </div>
        <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={saveGeneral} disabled={busy}>{connected ? 'Guardar en la hoja' : 'Guardar ajustes'}</button>
      </section>

      {!connected && (
      <section className="panel stack" style={{ gap: 12 }}>
        <h2>Precios</h2>
        <p className="muted">Los precios salen gratis de Google Finance a través de una hoja de Google tuya. Se prepara una sola vez:</p>
        <ol style={{ margin: 0, paddingLeft: 20 }} className="small">
          <li>Crea una hoja nueva en Google Sheets.</li>
          <li>Copia el texto de abajo y pégalo en la celda A1.</li>
          <li>En Archivo &gt; Compartir &gt; Publicar en la web, elige esa hoja y el formato «Valores separados por comas (.csv)», y pulsa Publicar.</li>
          <li>Copia el enlace que te da y pégalo aquí debajo.</li>
        </ol>
        <pre className="code">{template}</pre>
        <button
          className="btn"
          style={{ alignSelf: 'flex-start' }}
          onClick={async () => {
            await navigator.clipboard.writeText(template);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? 'Copiado' : 'Copiar texto para la hoja'}
        </button>
        <p className="muted small">Si compras una empresa nueva, vuelve aquí y copia el texto otra vez para añadir su ticker a la hoja.</p>
        <label className="field">
          <span>Enlace CSV publicado</span>
          <input value={form.priceCsvUrl} onChange={(e) => setForm({ ...form, priceCsvUrl: e.target.value })} placeholder="https://docs.google.com/spreadsheets/d/e/…/pub?output=csv" />
        </label>
        <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={saveGeneral}>Guardar enlace</button>
        {st.lastPriceUpdate && <p className="muted small">Última actualización: {new Date(st.lastPriceUpdate).toLocaleString('es-ES')}</p>}
      </section>
      )}

      <section className="panel stack" style={{ gap: 12 }}>
        <h2>PIN de acceso</h2>
        <p className="muted">La app pide el PIN al abrirse y tras 5 minutos en segundo plano. El candado de arriba la bloquea al momento.</p>
        <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setChangingPin(true)}><Icon name="lock" />Cambiar PIN</button>
      </section>

      {changingPin && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 100 }}>
          <LockScreen
            mode="create"
            message="Elige el PIN nuevo."
            onCreate={async (pin) => {
              await saveSettings(await createPinRecord(pin));
              setChangingPin(false);
              setMsg({ tone: 'ok', text: 'PIN cambiado.' });
            }}
          />
          <button className="btn ghost" style={{ position: 'fixed', top: 16, right: 16, color: '#fff' }} onClick={() => setChangingPin(false)}>Cancelar</button>
        </div>
      )}

      <section className="panel stack" style={{ gap: 12 }}>
        <h2>Copia de seguridad</h2>
        <p className="muted">{connected ? 'Los datos están en tu hoja de Google; esta copia es un extra, por si acaso.' : 'Los datos se guardan solo en este dispositivo. Descarga una copia de vez en cuando, y úsala también para pasar los datos al móvil o a otro ordenador.'}</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn" onClick={download}><Icon name="download" />Descargar copia</button>
          <label className="btn"><Icon name="upload" />Restaurar copia<input type="file" accept=".json" hidden onChange={(e) => restore(e.target.files?.[0])} /></label>
          <button className="btn danger" onClick={wipe}><Icon name="trash" />Borrar todos los datos</button>
        </div>
      </section>
    </div>
  );
}
