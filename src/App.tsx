import { useCallback, useEffect, useMemo, useState } from 'react';
import { db, saveSettings, useAppData, type AppData } from './db';
import { computePortfolio, type PortfolioStats } from './engine/portfolio';
import { PrivacyContext, today } from './format';
import { refreshPrices } from './prices';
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

  useEffect(() => {
    const on = () => {
      setRoute(parseHash());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const stats = useMemo(() => (data ? computePortfolio(data.assets, data.txs, data.quotes, today()) : undefined), [data]);

  const onRefresh = useCallback(async () => {
    if (!data) return;
    setLoadingPrices(true);
    setPriceMsg(null);
    try {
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

  // actualizar precios al abrir la app si hay hoja configurada y han pasado >30 min
  useEffect(() => {
    if (!data?.settings.priceCsvUrl || !data.assets.length) return;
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
                <button className="btn" onClick={onRefresh} disabled={loadingPrices} title="Actualizar precios">
                  <Icon name="refresh" className={loadingPrices ? 'spin' : undefined} />
                  <span>Precios</span>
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
              <a className="btn icon tab-only" href="#/ajustes" aria-label="Ajustes"><Icon name="gear" /></a>
            </div>
          </div>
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
          initial={txModal.txId ? data.txs.find((t) => t.id === txModal.txId) : undefined}
          onClose={() => setTxModal(null)}
        />
      )}
    </PrivacyContext.Provider>
  );
}
