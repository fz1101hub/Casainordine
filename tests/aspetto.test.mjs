import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import vm from 'node:vm';
import { DEFAULT_LOOK, LOOKS, LOOK_KEY, LOOK_OPTIONS, LOOK_SCRIPT, lookAttributes, normalizeLook, readLook, saveLook } from '../lib/look.mjs';
import { MAIN, STYLES, buildLook } from '../scripts/build-look.mjs';
import { AGENDA_GROUPS, AGENDA_KINDS, agendaShown } from '../lib/agenda.mjs';
import { translate } from '../lib/i18n.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../app/look.css'), pages = read('../app/look-pages.css'), styles = read('../app/look-styles.css'), colors = read('../app/look-colors.css');
const memory = (initial = {}) => { const data = { ...initial }; return { getItem: k => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, removeItem: k => { delete data[k]; }, data }; };

test('aspetto: scelte valide, quelle di partenza se mancano o sono strane', () => {
  for (const value of [null, undefined, 'x', {}, { look: 'blu', tape: 1, hand: true }]) assert.deepEqual(normalizeLook(value), DEFAULT_LOOK);
  assert.deepEqual(normalizeLook({ look: 'essenziale', tape: 'few', hand: 'no', altro: 1 }), { look: 'essenziale', tape: 'few', hand: 'no' });
});

test('aspetto: salvato su questo dispositivo; le scelte di partenza non lasciano niente; senza localStorage non si rompe', () => {
  const s = memory();
  assert.ok(saveLook(s, { look: 'taccuino', tape: 'few', hand: 'yes' }));
  assert.deepEqual(readLook(s), { look: 'taccuino', tape: 'few', hand: 'yes' });
  assert.ok(saveLook(s, DEFAULT_LOOK)); assert.equal(LOOK_KEY in s.data, false);
  assert.deepEqual(readLook(memory({ [LOOK_KEY]: '{rotto' })), DEFAULT_LOOK);
  const broken = { getItem() { throw new Error('bloccato'); }, setItem() { throw new Error('pieno'); }, removeItem() { throw new Error('bloccato'); } };
  assert.deepEqual(readLook(broken), DEFAULT_LOOK); assert.equal(saveLook(broken, { tape: 'few' }), false); assert.deepEqual(readLook(null), DEFAULT_LOOK);
});

test('script nel <head>: gli attributi ci sono prima del primo disegno, solo con valori previsti', () => {
  const run = (stored, throws = false) => {
    const attrs = {};
    vm.runInNewContext(LOOK_SCRIPT, { localStorage: throws ? { getItem() { throw new Error('bloccato'); } } : memory(stored === null ? {} : { [LOOK_KEY]: stored }), document: { documentElement: { setAttribute: (k, v) => { attrs[k] = v; } } } });
    return attrs;
  };
  const start = { 'data-look': 'taccuino', 'data-style': 'taccuino', 'data-tape': 'many', 'data-hand': 'yes' };
  assert.deepEqual(run(null), start); assert.deepEqual(run('{rotto'), start); assert.deepEqual(run(null, true), start); assert.deepEqual(run('{"look":"<b>"}'), start);
  assert.deepEqual(run('{"look":"essenziale","tape":"few","hand":"no"}'), { 'data-look': 'essenziale', 'data-style': 'essenziale', 'data-tape': 'few', 'data-hand': 'no' });
  for (const look of LOOKS) assert.deepEqual(run(JSON.stringify({ look })), Object.fromEntries(Object.entries(lookAttributes({ look })).map(([k, v]) => [`data-${k}`, v])), `${look}: come dalle Impostazioni`);
  assert.deepEqual(lookAttributes({ look: 'natura' }), { look: 'taccuino', style: 'natura', tape: 'many', hand: 'yes' }, 'Natura e Domestica sono fatte sul Taccuino');
});

test('colori: look-colors.css è aggiornato con globals.css (node scripts/build-look.mjs)', () => assert.equal(colors, buildLook(read('../app/globals.css'))));

test('colori principali: testo leggibile sulla carta, chiara e scura (WCAG AA)', () => {
  const lum = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const value = (name, dark, style) => { const block = style ? styles.match(new RegExp(`:root\\[data-style=${style}\\]${dark ? '\\[data-theme=dark\\]' : ''}\\{([^}]*)\\}`))[1] : dark ? css.match(/\[data-look=taccuino\]\[data-theme=dark\]\{([^}]*)\}/)[1] : css.match(/:root\[data-look=taccuino\]\{([^}]*)\}/)[1]; return block.match(new RegExp(`--${name}:(#[0-9a-f]{6})`))[1]; };
  for (const [style, sets] of [['', MAIN], ...Object.entries(STYLES)]) for (const [theme, m] of Object.entries(sets)) {
    const dark = theme === 'dark', name = `${style || 'taccuino'} ${theme}`, papers = ['sheet', 'note-rose', 'note-yellow', 'note-green', 'note-blue'].map(n => value(n, dark, style));
    for (const paper of [m.bg, m.surface, m.soft]) for (const ink of [m.ink, m.text, m.muted, m['green-dark']]) assert.ok(ratio(ink, paper) >= 4.5, `${name}: ${ink} su ${paper} ${ratio(ink, paper).toFixed(2)}`);
    for (const paper of papers) for (const ink of [m.ink, m.text, value('pen', dark, style)]) assert.ok(ratio(ink, paper) >= 4.5, `${name}: ${ink} su ${paper} ${ratio(ink, paper).toFixed(2)}`);
    assert.ok(ratio(m.ink, value('marker', dark, style)) >= 4.5 && ratio(m.ink, value('marker-warm', dark, style)) >= 4.5, `${name}: testo sul pennello`);
    if (style) { assert.ok(ratio(dark ? m.bg : '#ffffff', m.green) >= 4.5, `${name}: scritta sul pulsante`); assert.ok(ratio(value('accent', dark, style), m.surface) >= 4.5, `${name}: accento`); }
  }
});

test('fogli di stile dell\'aspetto: i colori solo nelle variabili, con lo scuro; le immagini esistono e pesano poco', () => {
  const light = css.match(/:root\[data-look=taccuino\]\{([^}]*)\}/)[1], dark = css.match(/\[data-look=taccuino\]\[data-theme=dark\]\{([^}]*)\}/)[1];
  const fixed = new Set(['font-title', 'font-hand', 'hand-size', 'grain']);
  for (const [, name] of light.matchAll(/--([\w-]+):/g)) if (!fixed.has(name)) assert.ok(dark.includes(`--${name}:`), `--${name}: valore scuro`);
  for (const style of Object.keys(STYLES)) { const day = styles.match(new RegExp(`:root\\[data-style=${style}\\]\\{([^}]*)\\}`))[1], night = styles.match(new RegExp(`:root\\[data-style=${style}\\]\\[data-theme=dark\\]\\{([^}]*)\\}`))[1]; for (const [, name] of day.matchAll(/--([\w-]+):/g)) assert.ok(night.includes(`--${name}:`), `${style} --${name}: valore scuro`); }
  const rest = (css + pages + styles).replace(/\/\*[\s\S]*?\*\//g, '').replace(/:root[^{]*\{[^}]*\}/g, '');
  for (const m of rest.matchAll(/([\w-]+)\s*:\s*([^;{}]*)/g)) if (!/shadow|filter|mask/.test(m[1])) assert.doesNotMatch(m[2], /#[0-9a-fA-F]{3,8}\b|rgba?\(|(?<![\w-])(white|black)(?![\w-])/, m[0].slice(0, 90));
  for (const [, file] of (css + pages + styles).matchAll(/url\(\/look\/([\w.-]+)\)/g)) assert.ok(existsSync(new URL(`../public/look/${file}`, import.meta.url)), file);
  const dir = new URL('../public/look/', import.meta.url), total = readdirSync(dir).reduce((sum, f) => sum + statSync(new URL(f, dir)).size, 0);
  assert.ok(total < 260 * 1024, `immagini: ${Math.round(total / 1024)} KB`);
});

test('sul telefono una riga toccata non resta colorata: gli sfondi al passaggio del mouse solo dove c\'è un mouse', () => {
  const all = read('../app/globals.css') + pages + styles;
  for (const name of ['home-today-item', 'agenda-item', 'btn-soft', 'icon-button', 'nav-item', 'mini-pay']) for (const m of all.matchAll(new RegExp(`(.{0,24})(?:\\[data-[\\w-]+=\\w+\\] )?\\.${name}:hover\\{background:var`, 'g'))) assert.match(m[1], /@media\(hover:hover\)\{$/, m[0]);
});

test('Agenda: ogni tipo sta in una linguetta sola; la linguetta restringe i tipi scelti', () => {
  assert.deepEqual(Object.values(AGENDA_GROUPS).flat().sort(), [...AGENDA_KINDS].sort());
  assert.deepEqual(agendaShown(['bill', 'task', 'school'], 'money'), ['bill']); assert.deepEqual(agendaShown(['bill', 'task'], 'all'), ['bill', 'task']); assert.deepEqual(agendaShown([], 'home'), []);
});

test('testi dell\'aspetto e della barra in tutte le lingue', () => {
  const keys = ['settings.look.title', 'settings.look.help', 'settings.look.look', 'settings.look.tape', 'settings.look.hand', ...LOOKS.map(l => `settings.look.look.${l}`), ...Object.entries(LOOK_OPTIONS).flatMap(([k, list]) => list.map(v => `settings.look.${k}.${v}`)), 'bar.label', 'bar.dashboard', 'bar.agenda', 'bar.shopping', 'bar.bills', 'bar.more', 'bar.add', 'agenda.filter', 'agenda.tabs', ...['all', ...Object.keys(AGENDA_GROUPS)].map(g => `agenda.tab.${g}`)];
  for (const lang of ['it', 'en', 'es', 'fr', 'de', 'pt']) for (const key of keys) assert.notEqual(translate(lang, key), key, `${lang} ${key}`);
});
