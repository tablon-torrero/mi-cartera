/**
 * Prepara los datos iniciales cifrados a partir de la Excel.
 *   npm run seal -- "C:\ruta\Cartera.xlsx"
 * Escribe public/seed.enc (se puede publicar: está cifrado) e imprime el enlace privado.
 * La clave solo aparece en la consola: no se guarda en ningún archivo.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { importWorkbook } from '../src/importer/excel';
import { sealSeed } from '../src/lock';

const path = process.argv[2];
const site = process.argv[3] ?? 'https://tablon-torrero.github.io/mi-cartera/';
if (!path) {
  console.error('Uso: npm run seal -- <archivo.xlsx> [url-de-la-app]');
  process.exit(1);
}

const r = importWorkbook(readFileSync(path));
if (r.warnings.length) console.warn('Avisos:\n - ' + r.warnings.join('\n - '));
const { file, key } = await sealSeed({ assets: r.assets, txs: r.txs, quotes: r.quotes, history: r.history, settings: r.settings });
writeFileSync(new URL('../public/seed.enc', import.meta.url), file);
console.log(`\n${r.assets.length} empresas, ${r.txs.length} movimientos -> public/seed.enc (${file.length} bytes)`);
console.log(`\nENLACE PRIVADO (no lo publiques):\n${site}#activar=${key}\n`);
