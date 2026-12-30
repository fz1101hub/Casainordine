// Telefono stretto e parole lunghe (30 dicembre 2026, giro 33): ogni sezione in tedesco, a 320 di larghezza, con tutto quello che si può
// aprire aperto. Niente deve uscire dallo schermo: nella revisione completa cinque pagine erano più larghe del telefono.
// Uso: node scripts/prove-schermo-stretto.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { MENU_GROUPS } from '../lib/menu-groups.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Telefono stretto, in tedesco');
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', at = '2026-01-01T00:00:00Z', lang = 'de';
const { fake, person } = await startScenario({ tokenTtl: 500 * 86400 }), anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: at }]); fake.seed('home_members', [[A, anna.email, 'owner'], [B, 'bruno@example.org', 'editor']].map(([user_id, email, role]) => ({ home_id: HOME, user_id, email, role, joined_at: at }))); fake.seed('user_language_preferences', [{ user_id: A, language: lang, updated_at: at }]);
const browser = await launch(), ui = await openPage(browser, { language: lang, locale: 'de-DE', fixedTime: '2026-12-30T09:00:00Z', viewport: { width: 320, height: 720 }, device: { isMobile: true, hasTouch: true } }), { page } = ui, wide = [];
try {
  await page.emulateMedia({ reducedMotion: 'reduce' }); check(await ui.login(anna), 'Anna entra'); await page.locator('select.house-switch').selectOption(HOME); await page.waitForTimeout(1200); const ids = ['dashboard', ...MENU_GROUPS.flatMap(g => g.items), 'settings'];
  for (const id of ids) {
    await ui.go(translate(lang, `nav.${id}`)); await page.waitForTimeout(450); for (const d of await page.locator('main details:not([open]) > summary').all()) await d.click({ timeout: 800 }).catch(() => {});
    const out = await page.evaluate(() => { const w = document.documentElement.clientWidth; if (document.documentElement.scrollWidth <= w) return ''; const e = [...document.querySelectorAll('main *')].filter(x => x.getBoundingClientRect().right > w + 0.5 && x.getBoundingClientRect().width > 0).at(-1); return `${document.documentElement.scrollWidth - w} px, ${e?.tagName} «${(e?.textContent || '').trim().slice(0, 50)}»`; }); if (out) wide.push(`${id}: ${out}`);
  }
  check(!wide.length, `${ids.length} sezioni, nessuna più larga dello schermo${wide.length ? ` — ${wide.join(' | ')}` : ''}`); check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) { check(false, `errore: ${error.message.slice(0, 400)}`); } finally { await browser.close(); fake.close(); }
finish();
