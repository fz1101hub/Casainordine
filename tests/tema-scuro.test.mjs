import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { THEMES, THEME_KEY, THEME_SCRIPT, normalizeTheme, readTheme, resolveTheme, saveTheme } from '../lib/theme.mjs';

const memory = (initial = {}) => { const data = { ...initial }; return { getItem: k => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, removeItem: k => { delete data[k]; }, data }; };

test('tema: scelte valide, «come il dispositivo» se manca o è strana', () => {
  assert.deepEqual(THEMES, ['auto', 'light', 'dark']);
  for (const value of [undefined, null, '', 'blu', 'DARK']) assert.equal(normalizeTheme(value), 'auto');
  assert.equal(resolveTheme('auto', true), 'dark');
  assert.equal(resolveTheme('auto', false), 'light');
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('dark', false), 'dark');
});

test('tema: salvato su questo dispositivo; «auto» non lascia niente; senza localStorage non si rompe', () => {
  const s = memory();
  assert.equal(readTheme(s), 'auto');
  assert.ok(saveTheme(s, 'dark')); assert.equal(s.data[THEME_KEY], 'dark'); assert.equal(readTheme(s), 'dark');
  assert.ok(saveTheme(s, 'auto')); assert.equal(THEME_KEY in s.data, false);
  const broken = { getItem() { throw new Error('bloccato'); }, setItem() { throw new Error('pieno'); }, removeItem() { throw new Error('bloccato'); } };
  assert.equal(readTheme(broken), 'auto');
  assert.equal(saveTheme(broken, 'dark'), false);
  assert.equal(readTheme(null), 'auto');
});

test('script nel <head>: mette data-theme prima del primo disegno, anche senza localStorage', () => {
  const run = (stored, prefersDark, storageThrows = false) => {
    const attrs = {};
    const context = {
      window: { matchMedia: () => ({ matches: prefersDark }) },
      matchMedia: () => ({ matches: prefersDark }),
      localStorage: storageThrows ? { getItem() { throw new Error('bloccato'); } } : memory(stored === null ? {} : { [THEME_KEY]: stored }),
      document: { documentElement: { setAttribute: (k, v) => { attrs[k] = v; } } },
    };
    vm.runInNewContext(THEME_SCRIPT, context);
    return attrs['data-theme'];
  };
  assert.equal(run(null, true), 'dark');
  assert.equal(run(null, false), 'light');
  assert.equal(run('light', true), 'light');
  assert.equal(run('dark', false), 'dark');
  assert.equal(run(null, true, true), 'dark');
});

test('foglio di stile: ogni colore ha il valore chiaro e quello scuro; lo scuro solo sullo schermo', () => {
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  const used = new Set(css.match(/var\(--t-[a-z]+-[0-9a-f]+(?:a\d+)?\)/g).map(v => v.slice(4, -1)));
  const light = css.match(/:root\{(--border:[^}]*)\}/)[1];
  const darkBlock = css.match(/@media screen\{:root\[data-theme=dark\]\{([^}]*)\}\}/)[1];
  for (const name of used) {
    assert.ok(light.includes(`${name}:`), `${name}: valore chiaro`);
    assert.ok(darkBlock.includes(`${name}:`), `${name}: valore scuro`);
  }
  assert.ok(used.size > 200, `segnaposto usati: ${used.size}`);
  assert.match(darkBlock, /color-scheme:dark/);
  for (const main of ['--bg', '--surface', '--text', '--muted', '--line', '--green']) assert.match(darkBlock, new RegExp(`${main}:#[0-9a-f]{6}`));
});

test('foglio di stile: niente colori scritti direttamente fuori dalle variabili (resterebbero chiari nel tema scuro)', () => {
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/:root\s*\{[^}]*\}/g, '')                               // valori chiari
    .replace(/@media screen\{:root\[data-theme=dark\]\{[^}]*\}\}/, '') // valori scuri
    .replace(/@media screen\{:root\[data-theme=dark\][^{]*\{[^}]*\}\}/g, '') // ritocchi del tema scuro
    .replace(/\.theme-swatch[\w-]*\{[^}]*\}/g, '');                   // i pallini che mostrano i due temi
  const literal = /#[0-9a-fA-F]{3,8}\b|rgba?\(|(?<![\w-])(white|black)(?![\w-])/;
  const loose = [];
  for (const m of css.matchAll(/([\w-]+)\s*:\s*([^;{}]*)/g)) {
    const [, prop, value] = m;
    if (/shadow|filter/.test(prop)) continue; // le ombre restano uguali nei due temi
    if (literal.test(value.replace(/var\(--[\w-]+\s*,[^)]*\)/g, ''))) loose.push(`${prop}:${value}`.slice(0, 80));
  }
  assert.deepEqual(loose, [], 'usa una variabile --t-… con il valore chiaro e quello scuro');
});
