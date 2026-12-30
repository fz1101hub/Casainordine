// Tema chiaro e scuro nell'app compilata in demo (scelta dell'utente del 1° dicembre 2026):
// - senza una scelta segue il dispositivo, già al primo disegno (niente lampo chiaro);
// - in Impostazioni si sceglie Chiaro, Scuro o Come il dispositivo; la scelta resta dopo aver ricaricato;
// - con «come il dispositivo» il cambio del telefono si vede subito;
// - la stampa resta chiara anche con il tema scuro; la barra del telefono prende il colore del tema.
// Il contrasto dei testi nei due temi lo controlla scripts/check-accessibility.mjs.
// Uso: node scripts/prove-tema.mjs [http://localhost:3000]
import { chromium } from 'playwright';
import { translate } from '../lib/i18n.mjs';
import { THEME_COLORS, THEME_KEY } from '../lib/theme.mjs';

const BASE = process.argv[2] || 'http://localhost:3000';
const tr = key => translate('it', key);
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'ok ' : 'NO '} ${label}`); if (!ok) failures++; };

// Luminosità (0 nero, 1 bianco) del colore di sfondo calcolato.
const lightness = page => page.evaluate(() => {
  const c = getComputedStyle(document.body).backgroundColor.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
  return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
});
const theme = page => page.evaluate(() => document.documentElement.getAttribute('data-theme'));

const browser = await chromium.launch();
try {
  // 1. Dispositivo scuro, nessuna scelta: scuro dal primo disegno.
  const dark = await browser.newContext({ locale: 'it-IT', colorScheme: 'dark', viewport: { width: 1280, height: 860 } });
  await dark.addInitScript(() => { try { localStorage.setItem('casainordine-language-v32', 'it'); } catch {} });
  const page = await dark.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE + '/', { waitUntil: 'commit' });
  await page.waitForFunction(() => document.body !== null, null, { timeout: 15000 });
  check(await theme(page) === 'dark', 'dispositivo scuro: tema scuro già prima che parta l\'app');
  await page.waitForLoadState('networkidle');
  check(await lightness(page) < 0.15, `sfondo scuro (luminosità ${(await lightness(page)).toFixed(2)})`);
  check(await page.locator('meta[name="theme-color"]').first().getAttribute('content') !== null, 'colore della barra del telefono presente');

  // 2. Impostazioni → Chiaro: subito chiaro, e resta dopo aver ricaricato.
  const closed = page.locator('nav .nav-group-head[aria-expanded="false"]');
  for (let n = 0; n < 12 && await closed.count(); n++) await closed.first().click();
  await page.getByRole('button', { name: tr('nav.settings'), exact: true }).first().click();
  const radio = name => page.getByRole('radio', { name: tr('settings.theme.' + name) });
  await radio('auto').waitFor({ timeout: 10000 });
  check(await radio('auto').isChecked(), 'all\'inizio è scelto «Come il dispositivo»');
  await radio('light').check();
  check(await theme(page) === 'light' && await lightness(page) > 0.85, 'scelto Chiaro: pagina chiara su un dispositivo scuro');
  check(await page.evaluate(k => localStorage.getItem(k), THEME_KEY) === 'light', 'la scelta resta su questo dispositivo');
  check(await page.locator('meta[name="theme-color"]').first().getAttribute('content') === THEME_COLORS.light, 'barra del telefono con il colore del tema chiaro');
  await page.reload({ waitUntil: 'networkidle' });
  check(await theme(page) === 'light', 'dopo aver ricaricato resta chiaro');

  // 3. Scuro, poi la stampa: resta chiara.
  for (let n = 0; n < 12 && await closed.count(); n++) await closed.first().click();
  await page.getByRole('button', { name: tr('nav.settings'), exact: true }).first().click();
  await radio('dark').check();
  check(await theme(page) === 'dark' && await lightness(page) < 0.15, 'scelto Scuro: pagina scura');
  await page.emulateMedia({ media: 'print' });
  // Senza sfondo si vede la carta (così un foglio in più non si riempie di colore): conta che la scritta sia scura.
  const paper = await page.evaluate(() => { const light = value => { const c = value.match(/\d+(\.\d+)?/g).map(Number); return c[3] === 0 ? 1 : (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255; }, look = e => getComputedStyle(e); return { ground: Math.min(light(look(document.documentElement).backgroundColor), light(look(document.body).backgroundColor)), ink: light(look(document.body).color) }; });
  check(paper.ground > 0.85 && paper.ink < 0.4, `in stampa la pagina resta chiara, con la scritta scura (${paper.ground.toFixed(2)}, ${paper.ink.toFixed(2)})`);
  await page.emulateMedia({ media: 'screen' });

  // 4. Come il dispositivo: niente scelta salvata, e il cambio del dispositivo si vede subito.
  await radio('auto').check();
  check(await page.evaluate(k => localStorage.getItem(k), THEME_KEY) === null, '«Come il dispositivo» non lascia una scelta salvata');
  check(await theme(page) === 'dark', 'dispositivo scuro → scuro');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'light', null, { timeout: 5000 }).catch(() => {});
  check(await theme(page) === 'light', 'il dispositivo passa al chiaro: l\'app lo segue senza ricaricare');
  check(!errors.length, `nessun errore nella pagina${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  await dark.close();

  // 5. Dispositivo chiaro con la scelta Scuro salvata: scuro dal primo disegno.
  const light = await browser.newContext({ locale: 'it-IT', colorScheme: 'light' });
  await light.addInitScript(k => { try { localStorage.setItem(k, 'dark'); } catch {} }, THEME_KEY);
  const second = await light.newPage();
  await second.goto(BASE + '/', { waitUntil: 'commit' });
  await second.waitForFunction(() => document.body !== null, null, { timeout: 15000 });
  check(await theme(second) === 'dark', 'scelta Scuro salvata: scuro anche su un dispositivo chiaro, dal primo disegno');
  await light.close();
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
}
console.log(failures ? `\nTema: ${failures} non superate.` : '\nTema: tutte superate.');
process.exit(failures ? 1 : 0);
