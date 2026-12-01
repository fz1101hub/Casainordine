// Genera i dizionari per il browser dal catalogo lib/i18n.mjs, che resta l'unica fonte dei testi.
// - lib/i18n-dicts/<lingua>.json: testi dell'app (il browser scarica solo la lingua scelta);
// - lib/i18n-dicts/<lingua>.<sezione>.json: testi delle sezioni che si aprono a parte (V20 e Automazioni, SECTIONS in lib/i18n-core.mjs), scaricati quando le apri;
// - public/offline-copy.js: testi della pagina offline (funziona senza rete, quindi tutte le lingue).
// Le chiavi «server.*» (email, notifiche, avvisi del cron) restano solo sul server.
// Parte da solo con npm install, npm run build e npm run dev; i file generati non si committano.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { TRANSLATIONS } from '../lib/i18n.mjs';
import { SECTIONS, MAIN_TEXTS, isCoreKey } from '../lib/i18n-core.mjs';

export { SECTIONS };
export function groupOf(key) {
  const prefix = key.split('.', 1)[0];
  if (prefix === 'server' || prefix === 'offline' || SECTIONS.includes(prefix)) return prefix;
  // «app»: i testi della prima visita (schermata di accesso); «main»: quelli del resto dell'app.
  return isCoreKey(key) ? 'app' : MAIN_TEXTS;
}

// { it: { app: {...}, v20: {...}, offline: {...}, server: {...} }, en: {...}, ... }
export function dictionaries() {
  return Object.fromEntries(Object.entries(TRANSLATIONS).map(([code, entries]) => {
    const groups = { app: {}, [MAIN_TEXTS]: {}, offline: {}, server: {}, ...Object.fromEntries(SECTIONS.map(section => [section, {}])) };
    for (const [key, value] of Object.entries(entries)) groups[groupOf(key)][key] = value;
    return [code, groups];
  }));
}

export function offlineCopy(all = dictionaries()) {
  return Object.fromEntries(Object.entries(all).map(([code, groups]) => [code,
    Object.fromEntries(Object.entries(groups.offline).map(([key, value]) => [key.slice('offline.'.length), value]))]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = fileURLToPath(new URL('../lib/i18n-dicts/', import.meta.url));
  mkdirSync(dir, { recursive: true });
  const all = dictionaries();
  for (const [code, groups] of Object.entries(all)) {
    writeFileSync(`${dir}${code}.json`, JSON.stringify(groups.app));
    writeFileSync(`${dir}${code}.${MAIN_TEXTS}.json`, JSON.stringify(groups[MAIN_TEXTS]));
    for (const section of SECTIONS) writeFileSync(`${dir}${code}.${section}.json`, JSON.stringify(groups[section]));
  }
  writeFileSync(fileURLToPath(new URL('../public/offline-copy.js', import.meta.url)),
    '// Generato da scripts/build-i18n.mjs a partire da lib/i18n.mjs: non modificare a mano.\n' +
    `export const OFFLINE_COPY = ${JSON.stringify(offlineCopy(all))};\n`);
  // Versione della cache del service worker (public/sw.js): impronta dei file che il telefono tiene
  // in cache. Prima il nome si cambiava a mano, e un testo nuovo della pagina offline (questo file è
  // generato e non sta in git) non arrivava mai ai telefoni con l'app installata.
  const shell = ['offline.html', 'offline-standalone.js', 'offline-i18n.js', 'offline-copy.js', 'sos-private.js', 'sos-vault.js', 'icon-192.png', 'icon-512.png'];
  const hash = createHash('sha256');
  for (const name of shell) { const file = fileURLToPath(new URL(`../public/${name}`, import.meta.url)); if (existsSync(file)) hash.update(name).update(readFileSync(file)); }
  writeFileSync(fileURLToPath(new URL('../public/sw-version.js', import.meta.url)),
    '// Generato da scripts/build-i18n.mjs: impronta dei file della cache del service worker.\n' +
    `self.CASA_SHELL_VERSION='${hash.digest('hex').slice(0, 16)}';\n`);
  console.log(`Dizionari scritti in lib/i18n-dicts/ (${Object.keys(all).join(', ')}; resto dell'app in .${MAIN_TEXTS}.json; sezioni ${SECTIONS.join(', ')}), public/offline-copy.js e public/sw-version.js`);
}
