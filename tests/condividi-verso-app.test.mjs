// «Condividi» di Android verso l'app (26 dicembre 2026): public/sw.js mette da parte, lib/shared-in.mjs prende.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { SHARED_CACHE, SHARED_HOURS, sharedText, takeShared } from '../lib/shared-in.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
function fakeCaches() {
  const all = new Map();
  return { all, delete: async name => all.delete(name), keys: async () => [...all.keys()], match: async () => undefined,
    open: async name => { if (!all.has(name)) all.set(name, new Map()); const box = all.get(name); return { put: async (key, value) => { box.set(key, value); }, match: async key => box.get(key)?.clone(), addAll: async () => {} }; } };
}
function worker(caches) {
  const on = {}, self = { location: { origin: 'https://casa.example' }, addEventListener: (type, fn) => { on[type] = fn; }, clients: { claim: async () => {} }, skipWaiting: async () => {} };
  class Answer extends Response { static redirect(url, status) { return { url, status }; } }
  vm.runInNewContext(read('public/sw.js'), { self, importScripts: () => {}, caches, URL, Math, Promise, Response: Answer, Date, JSON, fetch: async () => 'rete' });
  const share = async (form, { path = '/condividi', mode = 'navigate' } = {}) => {
    let answer; on.fetch({ request: { url: 'https://casa.example' + path, method: 'POST', mode, formData: async () => { if (!form) throw new TypeError('rotto'); return form; } }, respondWith: p => { answer = p; } });
    return answer && await answer;
  };
  return { on, share };
}
const form = entries => { const f = new FormData(); for (const [k, v] of entries) f.append(k, v); return f; };

test('un PDF condiviso resta sul telefono, si apre una volta sola con il suo nome', async () => {
  const caches = fakeCaches(), sw = worker(caches);
  const answer = await sw.share(form([['title', 'Bolletta'], ['files', new File(['%PDF-1'], 'luce marzo.pdf', { type: 'application/pdf' })], ['files', new File(['x'], 'due.pdf', { type: 'application/pdf' })]]));
  assert.deepEqual([answer.url, answer.status], ['/?condiviso=1', 303]);
  const got = await takeShared(caches);
  assert.deepEqual([got.file.name, got.file.type, await got.file.text(), got.count], ['luce marzo.pdf', 'application/pdf', '%PDF-1', 2]);
  assert.equal(await takeShared(caches), null, 'una volta sola');
});

test('un testo diventa una frase; niente doppioni tra titolo, testo e indirizzo', async () => {
  const caches = fakeCaches(), sw = worker(caches);
  await sw.share(form([['title', ''], ['text', 'cena dai nonni\nsabato alle 20'], ['url', '']]));
  assert.deepEqual(await takeShared(caches), { text: 'cena dai nonni sabato alle 20' });
  assert.equal(sharedText({ title: 'Offerta', text: 'Offerta gas https://a.example/x', url: 'https://a.example/x' }), 'Offerta gas https://a.example/x');
  assert.equal(sharedText({ title: 'Ricetta', url: 'https://a.example' }), 'Ricetta https://a.example');
  assert.equal(sharedText({ text: 'a'.repeat(900) }).length, 300); assert.equal(sharedText({}), '');
});

test('niente di vecchio, niente di troppo grande, errori detti', async () => {
  const caches = fakeCaches(), sw = worker(caches);
  await sw.share(form([['text', 'pane']]));
  assert.equal(await takeShared(caches, Date.now() + SHARED_HOURS * 3600000 + 5000), null, 'dopo un\'ora non si apre'); assert.equal(caches.all.has(SHARED_CACHE), false);
  const huge = new File(['x'], 'film.pdf', { type: 'application/pdf' }); Object.defineProperty(huge, 'size', { value: 61 * 1024 * 1024 });
  await sw.share({ get: () => '', getAll: () => [huge] });
  assert.deepEqual(await takeShared(caches), { big: true });
  assert.equal((await sw.share(null)).url, '/?condiviso=no');
  await sw.share(form([['text', '   ']])); assert.equal(await takeShared(caches), null, 'condivisione vuota');
  assert.equal(await takeShared(null), null, 'browser senza cache');
});

test('una condivisione nuova prende il posto della vecchia; altre richieste non si toccano', async () => {
  const caches = fakeCaches(), sw = worker(caches);
  await sw.share(form([['files', new File(['1'], 'uno.pdf', { type: 'application/pdf' })]])); await sw.share(form([['text', 'latte']]));
  assert.deepEqual(await takeShared(caches), { text: 'latte' });
  assert.equal(await sw.share(form([]), { path: '/api/push/subscribe' }), undefined); assert.equal(await sw.share(form([]), { mode: 'cors' }), undefined);
});

test('un aggiornamento dell\'app non butta via quello che si è appena condiviso', async () => {
  const caches = fakeCaches(), sw = worker(caches);
  await sw.share(form([['text', 'pane']])); await caches.open('casa-shell-vecchia');
  let done; sw.on.activate({ waitUntil: p => { done = p; } }); await done;
  assert.deepEqual([...caches.all.keys()], [SHARED_CACHE]);
});

test('manifesto, uscita e testi', async () => {
  const manifest = read('app/manifest.js'), app = read('app/MainApp.jsx');
  assert.match(manifest, /share_target:\{action:'\/condividi',method:'POST',enctype:'multipart\/form-data'/);
  for (const name of ['title', 'text', 'url', 'files']) assert.match(manifest, new RegExp(`'${name}'`));
  assert.match(app, /caches\?\.delete\('casa-condivisi'\)/, 'all\'uscita non resta niente');
  assert.match(read('public/sw.js'), new RegExp(`SHARED='${SHARED_CACHE}'`));
  for (const lang of Object.keys(TRANSLATIONS)) for (const key of ['share.help', 'share.again', 'share.first', 'news.title.share', 'news.item.share']) assert.ok(TRANSLATIONS[lang][key], lang + key);
  const route = await import('../app/condividi/route.js').catch(() => null);
  if (route) assert.equal((await route.POST(new Request('https://casa.example/condividi', { method: 'POST' }))).headers.get('location'), 'https://casa.example/?condiviso=no');
});
