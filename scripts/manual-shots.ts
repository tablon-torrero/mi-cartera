/**
 * Capturas del manual (public/manual/*.jpg) con datos inventados, en tamaño móvil.
 * Necesita la app en marcha (npm run dev -- --port 5174) y Google Chrome instalado.
 *   npx vite-node scripts/manual-shots.ts
 */
import { chromium, type Page } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const APP = process.env.APP_URL ?? 'http://localhost:5174/';
const OUT = new URL('../public/manual/', import.meta.url);
const PIN = '246810';
mkdirSync(OUT, { recursive: true });

// ---------------------------------------------------------------- datos de ejemplo
type A = { id: string; ticker: string; name: string; currency: string; country: string; sector: string; type: string };
const assets: A[] = [
  { id: 's101', ticker: 'NYSE:KO', name: 'Coca-Cola', currency: 'USD', country: 'EE. UU.', sector: 'Consumo', type: 'Acción' },
  { id: 's102', ticker: 'NYSE:O', name: 'Realty Income', currency: 'USD', country: 'EE. UU.', sector: 'Inmobiliario', type: 'Acción' },
  { id: 's103', ticker: 'BME:LOG', name: 'Logista', currency: 'EUR', country: 'España', sector: 'Industria', type: 'Acción' },
  { id: 's104', ticker: 'BME:ENG', name: 'Enagás', currency: 'EUR', country: 'España', sector: 'Energía', type: 'Acción' },
  { id: 's105', ticker: 'NASDAQ:PEP', name: 'PepsiCo', currency: 'USD', country: 'EE. UU.', sector: 'Consumo', type: 'Acción' },
  { id: 's106', ticker: 'NYSE:MAIN', name: 'Main Street Capital', currency: 'USD', country: 'EE. UU.', sector: 'Finanzas', type: 'Acción' },
  { id: 's107', ticker: 'BME:VIS', name: 'Viscofan', currency: 'EUR', country: 'España', sector: 'Consumo', type: 'Acción' },
  { id: 's108', ticker: 'EPA:MC', name: 'LVMH', currency: 'EUR', country: 'Francia', sector: 'Consumo', type: 'Acción' },
  { id: 's109', ticker: 'NYSE:VZ', name: 'Verizon', currency: 'USD', country: 'EE. UU.', sector: 'Telecomunicaciones', type: 'Acción' },
];
const price: Record<string, number> = { 'NYSE:KO': 71.4, 'NYSE:O': 58.9, 'BME:LOG': 31.2, 'BME:ENG': 15.1, 'NASDAQ:PEP': 151.3, 'NYSE:MAIN': 61.8, 'BME:VIS': 64.5, 'EPA:MC': 588, 'NYSE:VZ': 43 };
const FX = 0.92;

let seq = 0;
const rows: Record<string, number> = {};
const txs: Record<string, unknown>[] = [];
const nextRow = (aid: string, block: string) => {
  const k = `${aid}:${block}`;
  rows[k] = (rows[k] ?? 6) + 1;
  return `${k}:${rows[k]}`;
};
const buy = (aid: string, date: string, shares: number, px: number, fee = 1, kind = 'buy') => {
  const a = assets.find((x) => x.id === aid)!;
  txs.push({ id: nextRow(aid, 'op'), assetId: aid, kind, date, seq: seq++, shares, price: px, fee, fx: a.currency === 'EUR' ? 1 : FX });
};
const div = (aid: string, date: string, amount: number) => txs.push({ id: nextRow(aid, 'div'), assetId: aid, kind: 'dividend', date, seq: seq++, amount });

buy('s101', '2023-02-14', 20, 60.2);
buy('s101', '2024-05-08', 15, 62.9);
buy('s102', '2023-03-02', 30, 61.5);
buy('s102', '2024-11-20', 25, 55.8);
buy('s103', '2023-06-12', 60, 24.6);
buy('s104', '2023-09-05', 80, 16.9);
buy('s104', '2025-04-10', 50, 14.2);
buy('s105', '2024-02-01', 8, 168.5);
buy('s106', '2024-07-15', 25, 52.4);
buy('s107', '2025-01-22', 12, 57.9);
buy('s108', '2025-06-03', 2, 640);
buy('s109', '2023-04-18', 40, 37.1);
buy('s109', '2025-09-12', 40, 44.6, 1, 'sell');
buy('s103', '2026-03-18', 20, 28.3);
buy('s106', '2026-11-04', 10, 60.1);

// dividendos netos (EUR)
const months = (from: string, to: string, every: number) => {
  const out: string[] = [];
  const d = new Date(from + 'T00:00:00Z');
  while (d.toISOString().slice(0, 10) <= to) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCMonth(d.getUTCMonth() + every);
  }
  return out;
};
for (const d of months('2023-04-01', '2026-10-01', 3)) div('s101', d, d < '2024-06' ? 7.2 : 12.6);
for (const d of months('2023-04-15', '2026-11-15', 1)) div('s102', d, d < '2024-12' ? 5.1 : 9.4);
for (const d of months('2023-07-05', '2026-07-05', 6)) div('s103', d, d < '2026-04' ? 46.8 : 62.4);
for (const d of months('2023-12-20', '2026-07-20', 6)) div('s104', d, d < '2025-05' ? 41.2 : 66.9);
for (const d of months('2024-03-29', '2026-09-29', 3)) div('s105', d, 7.9);
for (const d of months('2024-08-15', '2026-11-15', 1)) div('s106', d, 3.9);
for (const d of months('2025-06-10', '2026-06-10', 6)) div('s107', d, 9.8);
for (const d of months('2025-12-04', '2026-04-25', 5)) div('s108', d, 13.4);
for (const d of months('2023-05-01', '2025-08-01', 3)) div('s109', d, 18.3);
txs.push({ id: 's101:opt:7', assetId: 's101', kind: 'option', date: '2025-10-17', seq: seq++, amount: 36.8, fx: FX, note: 'Prima 40 USD × 0.92' });
// lo que venía de la pestaña Ventas
txs.push({ id: 'v:sale:4', kind: 'realized', date: '2022-11-10', seq: seq++, amount: 182.4, label: 'BME:REP · Repsol' });
txs.push({ id: 'v:div:4', kind: 'dividend', date: '2022-07-06', seq: seq++, amount: 21.6, label: 'Posiciones cerradas' });

const quotes = [
  ...assets.map((a) => ({ key: a.ticker, value: price[a.ticker], updated: new Date().toISOString() })),
  { key: 'FX:USD', value: FX, updated: new Date().toISOString() },
];

// histórico de rentabilidad, cada 3 días
const history: { date: string; rent: number }[] = [];
{
  const d = new Date('2023-03-01T00:00:00Z');
  let i = 0;
  while (d.toISOString().slice(0, 10) <= '2026-12-07') {
    const t = i / 459;
    const wave = (0.025 * Math.sin(i / 17) + 0.01 * Math.sin(i / 5.3)) * (1 - 0.9 * t);
    history.push({ date: d.toISOString().slice(0, 10), rent: Math.round((0.053 * t + wave - 0.004) * 10000) / 10000 });
    d.setUTCDate(d.getUTCDate() + 3);
    i++;
  }
}

const demo = {
  assets,
  txs,
  quotes,
  history,
  settings: {
    startDate: '2023-02-14',
    liquidity: 2500,
    costOfLiving: 1800,
    investGoal: 40000,
    baseCurrency: 'EUR',
    sheetUrl: 'https://script.google.com/macros/s/ejemplo/exec',
    sheetToken: 'ejemplo',
    sheetDocUrl: 'https://docs.google.com/spreadsheets/d/ejemplo/edit',
    lastSync: new Date().toISOString(),
    privacy: false,
  },
};

// ---------------------------------------------------------------- capturas
const shot = async (page: Page, name: string, opts: { full?: boolean } = {}) => {
  await page.mouse.move(1, 1);
  // en las capturas largas, la barra de abajo y el botón + quedarían flotando en medio
  const hide = opts.full ? await page.addStyleTag({ content: '.tabbar, .fab { display: none !important; }' }) : null;
  await page.waitForTimeout(700);
  await page.screenshot({ path: new URL(`${name}.jpg`, OUT).pathname.replace(/^\/([A-Z]:)/, '$1'), type: 'jpeg', quality: 82, fullPage: opts.full });
  if (hide) await hide.evaluate((el) => (el as Element).remove());
  console.log('  ', name);
};
const go = async (page: Page, hash: string) => {
  await page.evaluate((h) => (window.location.hash = h), hash);
  // los gráficos se dibujan con una animación de ~1,5 s
  await page.waitForTimeout(2000);
  await page.evaluate(() => window.scrollTo(0, 0));
};
const typePin = async (page: Page) => {
  for (const d of PIN) await page.locator('.keypad button', { hasText: new RegExp(`^${d}$`) }).click();
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
// la app no debe llamar a ninguna hoja real
await ctx.route('https://script.google.com/**', (r) => r.abort());
const page = await ctx.newPage();
await page.goto(APP);
await page.waitForTimeout(1500);
// como texto: vite-node no debe transformar los import() que corren en el navegador
await page.evaluate(`(async () => {
  const { replaceAll, saveSettings } = await import('/src/db.ts');
  const { createPinRecord } = await import('/src/lock.ts');
  await replaceAll(${JSON.stringify(demo)});
  await saveSettings(await createPinRecord(${JSON.stringify(PIN)}));
})()`);
await page.reload();
await page.waitForTimeout(1200);
await shot(page, 'pin');
await typePin(page);
await page.waitForTimeout(1200);

await go(page, '#/resumen');
await shot(page, 'resumen');
await shot(page, 'resumen-completo', { full: true });
await go(page, '#/cartera');
await shot(page, 'cartera');
await go(page, '#/activo/s101');
await shot(page, 'ficha');
await shot(page, 'ficha-completa', { full: true });
await go(page, '#/movimientos');
await shot(page, 'movimientos');
await go(page, '#/dividendos');
await shot(page, 'dividendos');
await shot(page, 'dividendos-completo', { full: true });
await go(page, '#/reparto');
await shot(page, 'reparto');
await shot(page, 'reparto-completo', { full: true });
await go(page, '#/ajustes');
await shot(page, 'ajustes');
await shot(page, 'ajustes-completo', { full: true });

// formulario de movimiento
await go(page, '#/resumen');
await page.locator('.fab').click();
await page.waitForTimeout(500);
await shot(page, 'anadir-compra');
await page.locator('.modal select').first().selectOption('dividend');
await page.waitForTimeout(300);
await shot(page, 'anadir-dividendo');
await page.locator('.modal select').nth(1).selectOption('__new__');
await page.locator('.modal select').first().selectOption('buy');
await page.waitForTimeout(300);
await shot(page, 'anadir-empresa-nueva');
await page.keyboard.press('Escape');
await page.locator('.modal button', { hasText: 'Cancelar' }).click().catch(() => undefined);

// modo privacidad
await page.locator('button[aria-label="Ocultar importes"]').click();
await page.waitForTimeout(400);
await shot(page, 'privacidad');

await browser.close();
console.log('listo');
