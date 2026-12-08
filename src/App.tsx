import { useCallback, useEffect, useMemo, useState } from 'react';
import { db, replaceAll, saveSettings, useAppData, type AppData } from './db';
import { activationKeyFromHash, checkPin, createPinRecord, openSeed, type SeedPayload } from './lock';
import { LockScreen, Splash } from './components/LockScreen';
import { computePortfolio, type PortfolioStats } from './engine/portfolio';
import { PrivacyContext, today } from './format';
import { refreshPrices } from './prices';
import { linkOf, syncSheet, useSyncStatus } from './sync';
import { Icon } from './components/ui';
import { TxForm } from './components/TxForm';
import { Resumen } from './views/Resumen';
import { Cartera } from './views/Cartera';
import { Activo } from './views/Activo';
import { Dividendos } from './views/Dividendos';
import { Reparto } from './views/Reparto';
import { Movimientos } from './views/Movimientos';
import { Ajustes } from './views/Ajustes';

export type Page = 'resumen' | 'cartera' | 'activo' | 'dividendos' | 'reparto' | 'movimientos' | 'ajustes';
export interface Route { page: Page; id?: string }

function parseHash(): Route {
  const [, page, id] = window.location.hash.split('/');
  const pages: Page[] = ['resumen', 'cartera', 'activo', 'dividendos', 'reparto', 'movimientos', 'ajustes'];
  return pages.includes(page as Page) ? { page: page as Page, id } : { page: 'resumen' };
}

export function go(page: Page, id?: string) {
  window.location.hash = `#/${page}${id ? '/' + id : ''}`;
}

export interface ViewProps {
  data: AppData;
  stats: PortfolioStats;
  openTx: (opts?: { assetId?: string; txId?: string }) => void;
}

const NAV: { page: Page; label: string; icon: string }[] = [
  { page: 'resumen', label: 'Resumen', icon: 'home' },
  { page: 'cartera', label: 'Cartera', icon: 'list' },
  { page: 'dividendos', label: 'Dividendos', icon: 'coins' },
  { page: 'reparto', label: 'Reparto', icon: 'pie' },
  { page: 'movimientos', label: 'Movimientos', icon: 'swap' },
];

export default function App() {
  const data = useAppData();
  const [route, setRoute] = useState<Route>(parseHash);
  const [txModal, setTxModal] = useState<{ assetId?: string; txId?: string } | null>(null);
  const [priceMsg, setPriceMsg] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const [loadingPrices, setLoadingPrices] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [activation, setActivation] = useState<
    { status: 'loading' } | { status: 'ready'; payload: SeedPayload } | { status: 'error'; error: string } | null
  >(null);

  // enlace privado #activar=CLAVE: descargar y descifrar los datos iniciales
  useEffect(() => {
    const key = activationKeyFromHash(window.location.hash);
    if (!key) return;
    // quitar la clave de la barra de direcciones y del historial
    history.replaceState(null, '', window.location.pathname + window.location.search + '#/resumen');
    setActivation({ status: 'loading' });
    (async () => {
      try {
        const res = await fetch('seed.enc', { cache: 'no-store' });
        if (!res.ok) throw new Error('No se encontraron los datos en la web.');
        const payload = await openSeed(new Uint8Array(await res.arrayBuffer()), key);
        setActivation({ status: 'ready', payload });
      } catch (e) {
        setActivation({ status: 'error', error: e instanceof Error ? e.message : String(e) });
      }
    })();
  }, []);

  // bloquear de nuevo si la app pasa más de 5 minutos en segundo plano
  useEffect(() => {
    let hiddenAt = 0;
    const on = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 5 * 60 * 1000) setUnlocked(false);
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  useEffect(() => {
    const on = () => {
      setRoute(parseHash());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const connected = Boolean(linkOf(data?.settings));
  const sync = useSyncStatus();

  const stats = useMemo(() => (data ? computePortfolio(data.assets, data.txs, data.quotes, today()) : undefined), [data]);

  const onRefresh = useCallback(async () => {
    if (!data) return;
    setLoadingPrices(true);
    setPriceMsg(null);
    try {
      if (linkOf(data.settings)) {
        await syncSheet();
        setPriceMsg({ tone: 'ok', text: 'Datos y precios al día con la hoja de Google.' });
        return;
      }
      const r = await refreshPrices(data.settings.priceCsvUrl, data.assets);
      setPriceMsg({
        tone: r.missing.length ? 'warn' : 'ok',
        text: r.missing.length ? `Precios actualizados. Sin precio: ${r.missing.join(', ')}.` : `Precios actualizados (${r.updated}).`,
      });
    } catch (e) {
      setPriceMsg({ tone: 'warn', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setLoadingPrices(false);
    }
  }, [data]);

  // modo conectado: traer la hoja al entrar y al volver a la app (si han pasado >2 min)
  useEffect(() => {
    if (!unlocked || !data || !linkOf(data.settings)) return;
    const pull = () => {
      const s = data.settings;
      const last = s.lastSync ? Date.parse(s.lastSync) : 0;
      if (document.visibilityState === 'visible' && Date.now() - last > 2 * 60 * 1000) void syncSheet().catch(() => undefined);
    };
    pull();
    document.addEventListener('visibilitychange', pull);
    return () => document.removeEventListener('visibilitychange', pull);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlocked, Boolean(data), data?.settings.lastSync, data?.settings.sheetUrl]);

  // actualizar precios al abrir la app si hay hoja configurada y han pasado >30 min
  useEffect(() => {
    if (!data?.settings.priceCsvUrl || !data.assets.length || linkOf(data.settings)) return;
    const last = data.settings.lastPriceUpdate ? Date.parse(data.settings.lastPriceUpdate) : 0;
    if (Date.now() - last > 30 * 60 * 1000) void onRefresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(data)]);

  // guardar un punto diario del histórico de rentabilidad
  useEffect(() => {
    if (!stats || !stats.open.length || stats.missingPrices.length) return;
    void db.history.put({ date: today(), rent: stats.rentEUR, value: stats.valueEUR, invested: stats.investedEUR });
  }, [stats]);

  if (!data || !stats) return null;

  // ---------- acceso con PIN ----------
  if (activation?.status === 'loading') return <Splash title="Preparando tus datos…" />;
  if (activation?.status === 'error') {
    return (
      <Splash
        title="No se pudieron cargar los datos"
        text={activation.error}
        action={<button className="btn primary" onClick={() => setActivation(null)}>Continuar</button>}
      />
    );
  }
  const seed = activation?.status === 'ready' ? activation.payload : undefined;
  const applySeed = async () => {
    if (seed) await replaceAll(seed);
    setActivation(null);
  };
  if (!data.settings.pinHash) {
    return (
      <LockScreen
        mode="create"
        message={
          seed
            ? `Tus datos están listos: ${seed.assets.length} empresas y ${seed.txs.length} movimientos. Crea un PIN para protegerlos. Te lo pedirá cada vez que entres.`
            : 'Te lo pedirá cada vez que entres en la app.'
        }
        onCreate={async (pin) => {
          await applySeed();
          await saveSettings(await createPinRecord(pin));
          setUnlocked(true);
        }}
      />
    );
  }
  if (!unlocked) {
    return (
      <LockScreen
        mode="unlock"
        message={seed ? 'Introduce tu PIN para cargar los datos del enlace.' : undefined}
        onUnlock={async (pin) => {
          if (!(await checkPin(pin, data.settings))) return false;
          if (seed && (!data.assets.length || confirm('¿Sustituir los datos de este dispositivo por los del enlace?'))) await applySeed();
          else setActivation(null);
          setUnlocked(true);
          return true;
        }}
        onForgot={async () => {
          if (!confirm('Para entrar sin el PIN hay que borrar los datos de este dispositivo. Después podrás recuperarlos abriendo otra vez el enlace privado o restaurando una copia de seguridad. ¿Borrar y crear un PIN nuevo?')) return;
          await Promise.all([db.assets.clear(), db.txs.clear(), db.quotes.clear(), db.history.clear(), db.settings.clear()]);
          window.location.reload();
        }}
      />
    );
  }
  const privacy = data.settings.privacy;
  const props: ViewProps = { data, stats, openTx: (o) => setTxModal(o ?? {}) };
  const empty = data.assets.length === 0;
  const page = empty && route.page !== 'ajustes' ? 'vacio' : route.page;
  const activeNav = route.page === 'activo' ? 'cartera' : route.page;

  return (
    <PrivacyContext.Provider value={privacy}>
      <div className="shell">
        <nav className="rail" aria-label="Secciones">
          <div className="brand"><img src="./icon.svg" alt="" />Mi Cartera</div>
          {NAV.map((n) => (
            <a key={n.page} className="navlink" href={`#/${n.page}`} aria-current={activeNav === n.page ? 'page' : undefined}>
              <Icon name={n.icon} />{n.label}
            </a>
          ))}
          <div className="spacer" />
          <a className="navlink" href="#/ajustes" aria-current={activeNav === 'ajustes' ? 'page' : undefined}>
            <Icon name="gear" />Ajustes
          </a>
        </nav>

        <main>
          <div className="topbar">
            <div />
            <div className="actions">
              {!empty && (
                <button className="btn" onClick={onRefresh} disabled={loadingPrices || sync.busy} title={connected ? 'Traer los datos de la hoja de Google' : 'Actualizar precios'}>
                  <Icon name="refresh" className={loadingPrices || sync.busy ? 'spin' : undefined} />
                  <span>{connected ? 'Sincronizar' : 'Precios'}</span>
                </button>
              )}
              <button
                className="btn icon"
                onClick={() => saveSettings({ privacy: !privacy })}
                aria-pressed={privacy}
                title={privacy ? 'Mostrar importes' : 'Ocultar importes'}
                aria-label={privacy ? 'Mostrar importes' : 'Ocultar importes'}
              >
                <Icon name={privacy ? 'eyeOff' : 'eye'} />
              </button>
              <button className="btn icon" onClick={() => setUnlocked(false)} aria-label="Bloquear" title="Bloquear"><Icon name="lock" /></button>
              <a className="btn icon tab-only" href="#/ajustes" aria-label="Ajustes"><Icon name="gear" /></a>
            </div>
          </div>
          {connected && sync.error && !priceMsg && (
            <p className="notice warn" style={{ marginBottom: 18 }} role="status">{sync.error}</p>
          )}
          {priceMsg && (
            <p className={`notice ${priceMsg.tone}`} style={{ marginBottom: 18 }} role="status">
              {priceMsg.text}{' '}
              <button className="btn ghost small" onClick={() => setPriceMsg(null)}>Cerrar</button>
            </p>
          )}

          {page === 'vacio' && (
            <div className="empty panel">
              <h1>Trae tu Excel y empieza</h1>
              <p>Importa la Excel de la cartera y la app recupera todas tus compras, ventas y dividendos. También puedes empezar de cero añadiendo tu primer movimiento.</p>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                <a className="btn primary" href="#/ajustes">Importar Excel</a>
                <button className="btn" onClick={() => setTxModal({})}>Añadir movimiento</button>
              </div>
            </div>
          )}
          {page === 'resumen' && <Resumen {...props} />}
          {page === 'cartera' && <Cartera {...props} />}
          {page === 'activo' && <Activo {...props} id={route.id!} />}
          {page === 'dividendos' && <Dividendos {...props} />}
          {page === 'reparto' && <Reparto {...props} />}
          {page === 'movimientos' && <Movimientos {...props} />}
          {page === 'ajustes' && <Ajustes {...props} />}
        </main>

        <nav className="tabbar" aria-label="Secciones">
          {NAV.map((n) => (
            <a key={n.page} className="navlink" href={`#/${n.page}`} aria-current={activeNav === n.page ? 'page' : undefined}>
              <Icon name={n.icon} />{n.label}
            </a>
          ))}
        </nav>

        {!empty && (
          <button className="fab" onClick={() => setTxModal({ assetId: route.page === 'activo' ? route.id : undefined })} aria-label="Añadir movimiento" title="Añadir movimiento">
            <Icon name="plus" />
          </button>
        )}
      </div>

      {txModal && (
        <TxForm
          assets={data.assets}
          quotes={data.quotes}
          defaultAssetId={txModal.assetId}
          connected={connected}
          initial={txModal.txId ? data.txs.find((t) => t.id === txModal.txId) : undefined}
          onClose={() => setTxModal(null)}
        />
      )}
    </PrivacyContext.Provider>
  );
}
