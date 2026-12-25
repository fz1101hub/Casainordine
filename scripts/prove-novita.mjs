// «Cosa c'è di nuovo» nella Home (scelta dell'utente del 1 dicembre 2026), nel browser con accesso e
// il Supabase finto: si vede, ogni pulsante apre la sua sezione, si chiude e resta chiuso dopo aver
// ricaricato, dalle Impostazioni si riapre; accessibilità e telefono.
// Uso: node scripts/prove-novita.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';
import { NEWS_ITEMS, NEWS_FIRST } from '../lib/whats-new.mjs';

const { check, finish } = checker('Cosa c’è di nuovo');
const tr = (key, params) => translate('it', key, params);
const ANNA = '11111111-1111-4111-8111-111111111111';
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', ANNA, 'anna@example.org');
const browser = await launch();
const ui = await openPage(browser);
const { page } = ui;
await page.clock.setFixedTime(new Date('2026-12-01T09:00:00Z'));
const main = page.locator('main');
const panel = main.locator('.whats-new');
const overflow = () => page.evaluate(() => document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth);

try {
  check(await ui.login(anna), 'Anna entra');
  await panel.waitFor({ timeout: 15000 });
  check(await panel.getByRole('heading', { name: tr('news.title') }).count() === 1, 'pannello nella Home');
  check(await panel.locator('.whats-new-list li').count() === NEWS_FIRST, `all'inizio le ultime ${NEWS_FIRST}`);
  const showAll = () => panel.getByRole('button', { name: tr('news.showAll', { count: NEWS_ITEMS.length }) }).click();
  await showAll();
  check(await panel.locator('.whats-new-list li').count() === NEWS_ITEMS.length, `«Mostra tutte»: ${NEWS_ITEMS.length} novità`);
  const violations = await ui.axe();
  check(!violations.length, `accessibilità (${violations.join(', ')})`);

  // Ogni pulsante porta alla sua sezione; aprire non chiude il pannello.
  await panel.getByRole('button', { name: tr('news.openAria', { what: tr('nav.health') }) }).click();
  await main.getByRole('heading', { level: 1, name: tr('nav.health') }).waitFor({ timeout: 10000 });
  check(true, '«Apri» porta a Salute');
  await ui.go(tr('nav.dashboard'));
  await panel.waitFor({ timeout: 10000 });
  await showAll();
  await panel.getByRole('button', { name: tr('news.openAria', { what: tr('nav.taxes') }) }).click();
  await main.getByRole('heading', { level: 1, name: tr('nav.taxes') }).waitFor({ timeout: 10000 });
  check(true, '«Apri» porta alle Spese detraibili');
  await ui.go(tr('nav.dashboard'));
  await panel.waitFor({ timeout: 10000 });

  // Telefono.
  await page.setViewportSize({ width: 360, height: 780 });
  await page.waitForTimeout(300);
  check(await overflow() <= 1, `sul telefono niente esce dallo schermo (${await overflow()} px)`);
  await page.setViewportSize({ width: 1280, height: 900 });

  // Si chiude e resta chiuso.
  await panel.getByRole('button', { name: tr('news.close') }).click();
  await page.waitForTimeout(300);
  check(await panel.count() === 0, 'chiuso');
  await page.reload();
  await main.locator('.home3').waitFor({ timeout: 15000 });
  await page.waitForTimeout(500);
  check(await panel.count() === 0, 'dopo aver ricaricato resta chiuso');

  // Dalle Impostazioni si riapre.
  await ui.go(tr('nav.settings'));
  await main.getByRole('button', { name: tr('news.reopen') }).click();
  await panel.waitFor({ timeout: 10000 });
  check(await panel.isVisible(), 'dalle Impostazioni si riapre nella Home');
  await panel.getByRole('button', { name: tr('news.closeAria') }).click();
  await page.waitForTimeout(300);
  check(await panel.count() === 0, 'si chiude anche con la X');
  check(!ui.errors.length, `nessun errore nella pagina ${ui.errors.slice(0, 3).join(' | ')}`);
} finally { await ui.context.close(); await browser.close(); await fake.close(); }
finish();
