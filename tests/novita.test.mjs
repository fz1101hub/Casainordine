// «Cosa c'è di nuovo» (scelta dell'utente del 1 dicembre 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NEWS_ITEMS, NEWS_KEY, NEWS_VERSION, newsSeen, markNewsSeen, resetNews, newsHidden } from '../lib/whats-new.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const memory = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };

test('si chiude una volta per versione; senza localStorage non si rompe', () => {
  const s = memory();
  assert.equal(newsSeen(s), false);
  assert.equal(markNewsSeen(s), true);
  assert.equal(newsSeen(s), true);
  assert.equal(s.m.get(NEWS_KEY), NEWS_VERSION);
  s.setItem(NEWS_KEY, '2026-11');
  assert.equal(newsSeen(s), false, 'una versione nuova si mostra di nuovo');
  markNewsSeen(s); resetNews(s);
  assert.equal(newsSeen(s), false, 'dalle Impostazioni si riapre');
  const broken = { getItem() { throw new Error('bloccato'); }, setItem() { throw new Error('bloccato'); }, removeItem() { throw new Error('bloccato'); } };
  assert.equal(newsSeen(broken), false);
  assert.equal(markNewsSeen(broken), false);
  assert.equal(resetNews(null), false);
});

test('nei primi giorni di un account nuovo le novità non si mostrano, a meno di chiederle', () => {
  const now = Date.parse('2026-12-25T10:00:00Z'), s = memory();
  assert.equal(newsHidden(s, { createdAt: '2026-12-24T10:00:00Z', now }), true, 'registrato ieri');
  assert.equal(newsHidden(s, { createdAt: '2026-11-24T10:00:00Z', now }), false, 'registrato un mese fa');
  assert.equal(newsHidden(s, { now }), false, 'nella prova');
  resetNews(s);
  assert.equal(newsHidden(s, { createdAt: '2026-12-24T10:00:00Z', now }), false, 'riaperte dalle Impostazioni');
  markNewsSeen(s);
  assert.equal(newsHidden(s, { createdAt: '2026-11-24T10:00:00Z', now }), true, 'già chiuse');
});

test('ogni novità porta a una sezione che esiste, con i testi in 6 lingue', () => {
  const page = read('app/MainApp.jsx');
  for (const item of NEWS_ITEMS) {
    assert.match(page, new RegExp(`id:'${item.tab}'|tab==='${item.tab}'`), item.tab);
    for (const lang of ['it', 'en', 'es', 'fr', 'de', 'pt']) for (const key of [item.title, `news.item.${item.id}`]) assert.ok(TRANSLATIONS[lang][key], `${lang} ${key}`);
  }
  assert.match(read('app/PersonalizedHome.jsx'), /<WhatsNew onNavigate=\{onNavigate\} createdAt=\{user\?\.created_at\|\|null\}\/>/);
  assert.match(page, /resetNews\(/);
  assert.match(read('app/WhatsNew.jsx'), /useEffect\(\(\) => \{ setOpen\(!newsHidden\(store\(\), \{ createdAt \}\)\); \}, \[createdAt\]\);/, 'deciso dopo il primo disegno (niente differenze di idratazione)');
});
