/**
 * Prepara los datos iniciales cifrados y el enlace privado.
 *
 * Desde la Excel (la app queda sin conectar):
 *   npm run seal -- "C:\ruta\Cartera.xlsx"
 *
 * Desde la hoja de Google con el puente (la app queda conectada a la hoja):
 *   npm run seal -- --sheet https://script.google.com/macros/s/…/exec --token-file C:\ruta\clave.txt
 *
 * Escribe public/seed.enc (se puede publicar: está cifrado) e imprime el enlace privado.
 * La clave del enlace solo aparece en la consola, y la del puente va cifrada dentro de seed.enc.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { importWorkbook } from '../src/importer/excel';
import { bookFromBridge, importBook, type BridgeData, type ImportResult } from '../src/importer/book';
import { sealSeed } from '../src/lock';
import type { Settings } from '../src/types';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const sheetUrl = opt('--sheet');
const tokenFile = opt('--token-file');
const site = opt('--site') ?? 'https://tablon-torrero.github.io/mi-cartera/';
const path = args[0];

let r: ImportResult;
let extra: Partial<Settings> = {};
if (sheetUrl) {
  if (!tokenFile) throw new Error('Falta --token-file con la clave del puente.');
  const token = readFileSync(tokenFile, 'utf8').trim();
  const res = await fetch(sheetUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token, ops: [] }) });
  const json = (await res.json()) as { ok: boolean; data?: BridgeData; error?: string };
  if (!json.ok || !json.data) throw new Error(`El puente ha respondido: ${json.error ?? res.status}`);
  r = importBook(bookFromBridge(json.data));
  extra = { sheetUrl, sheetToken: token, sheetDocUrl: json.data.url, lastSync: new Date().toISOString() };
} else if (path) {
  r = importWorkbook(readFileSync(path));
} else {
  console.error('Uso: npm run seal -- <archivo.xlsx>  |  npm run seal -- --sheet <url /exec> --token-file <archivo>  [--site <url-de-la-app>]');
  process.exit(1);
}

if (r.warnings.length) console.warn('Avisos:\n - ' + r.warnings.join('\n - '));
const { file, key } = await sealSeed({ assets: r.assets, txs: r.txs, quotes: r.quotes, history: r.history, settings: { ...r.settings, ...extra } });
writeFileSync(new URL('../public/seed.enc', import.meta.url), file);
console.log(`\n${r.assets.length} empresas, ${r.txs.length} movimientos${sheetUrl ? ', conectada a la hoja' : ''} -> public/seed.enc (${file.length} bytes)`);
console.log(`\nENLACE PRIVADO (no lo publiques):\n${site}#activar=${key}\n`);
