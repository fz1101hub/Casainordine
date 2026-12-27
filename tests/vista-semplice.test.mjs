// Vista semplice (26 dicembre 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SIMPLE_KEY, SIMPLE_TILES, readSimple, saveSimple, simplePhones, simpleTiles } from '../lib/simple-view.mjs';
import { MENU_IDS } from '../lib/menu-preferences.mjs';
import { telLink } from '../lib/contacts.mjs';

test('la scelta resta sul dispositivo; senza memoria del browser si parte dalla vista completa', () => {
  const box = new Map(), storage = { getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: k => box.delete(k) }, broken = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } };
  assert.equal(readSimple(storage), false); saveSimple(storage, true); assert.deepEqual([readSimple(storage), box.get(SIMPLE_KEY)], [true, '1']); saveSimple(storage, false); assert.equal(box.size, 0); assert.deepEqual([readSimple(broken), saveSimple(broken, true), readSimple(undefined)], [false, false, false]);
});

test('i pulsanti: i preferiti del menu, o sei scelti', () => {
  assert.ok(SIMPLE_TILES.every(id => MENU_IDS.includes(id))); assert.deepEqual(simpleTiles(null), [...SIMPLE_TILES]); assert.deepEqual(simpleTiles({ menu_favorites: ['bills', 'inventata', 'shopping', 'dashboard'] }), ['bills', 'shopping']);
});

test('chi chiamare: solo i preferiti con un numero vero', () => {
  const c = (name, phone, extra) => ({ id: name, name, role: '', phone, phone2: '', favorite: true, ...extra });
  assert.deepEqual(simplePhones([c('Zia', '333 1234567'), c('Medico', '', { phone2: '0521 1' }), c('Anna', 'boh'), c('Bruno', '333', { favorite: false }), c('Dottore', '0521 123456', { role: 'medico' })], telLink).map(p => [p.name, p.phone]), [['Dottore', '0521 123456'], ['Medico', '0521 1'], ['Zia', '333 1234567']]);
});

test('la stessa chiave nella pagina e nella funzione', () => {
  assert.match(readFileSync(new URL('../app/simple-view.js', import.meta.url), 'utf8'), new RegExp(`'${SIMPLE_KEY}'`));
});
