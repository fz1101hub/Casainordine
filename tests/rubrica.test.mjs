// Rubrica di famiglia (26 dicembre 2026; migrate_v101).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONTACT_CATEGORIES, groupContacts, linkedContacts, mailLink, mapLink, normalizeContact, searchContacts, telLink, vcard } from '../lib/contacts.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';

const verdi = { id: '1', name: 'Dott.ssa Verdi', role: 'Pediatra', category: 'health', phone: '+39 02 123.45.67', phone2: '', email: 'verdi@example.org', address: 'Via Po 3, Milano', hours: 'Lun-ven 9-12', notes: '', favorite: true };
const nonna = { id: '2', name: 'Nonna Pía', role: '', category: 'family', phone: '333 1112223', favorite: false }, zia = { id: '3', name: 'Zia', category: 'family', phone: '344', favorite: false };

test('chiamare, scrivere, trovare la strada: solo collegamenti veri', () => {
  assert.deepEqual([telLink('+39 02 123.45.67'), telLink('800-123 456'), telLink('*133#'), telLink('0039+2'), telLink('12'), telLink('chiedi a Luca'), telLink('')], ['tel:+39021234567', 'tel:800123456', 'tel:*133#', 'tel:00392', null, null, null]);
  assert.equal(mailLink('verdi@example.org'), 'mailto:verdi@example.org'); assert.equal(mailLink('a?bcc=x@example.org'), 'mailto:a%3Fbcc%3Dx@example.org', 'niente altri destinatari nascosti'); assert.equal(mailLink('verdi'), null); assert.equal(mailLink('a@b.it"><x'), null);
  assert.equal(mapLink('Via Po 3, Milano'), 'https://www.google.com/maps/search/?api=1&query=Via%20Po%203%2C%20Milano'); assert.equal(mapLink('  '), null);
});

test('gruppi: in primo piano una volta sola, poi per categoria', () => {
  assert.deepEqual(groupContacts([zia, nonna, verdi, { id: '4', name: 'X', category: 'boh', phone: '1' }]).map(g => [g.id, g.contacts.map(c => c.id)]), [['favorite', ['1']], ['family', ['2', '3']], ['other', ['4']]]);
  assert.deepEqual(groupContacts([]), []);
});

test('ricerca: senza accenti, più parole, anche una parte del numero', () => {
  const find = text => searchContacts([verdi, nonna, zia], text).map(c => c.id);
  assert.deepEqual([find('pia'), find('verdi pediatra'), find('verdi idraulico'), find('111 222'), find('02 1234'), find(''), find('34')], [['2'], ['1'], [], ['2'], ['1'], ['1', '2', '3'], []]);
});

test('professionisti e amministratori: solo quelli che si possono chiamare o a cui si può scrivere', () => {
  const list = linkedContacts({ professionals: [{ id: 'p', name: 'Rossi', trade: 'Idraulico', phone: '02 999888', email: '' }, { id: 'q', name: 'Senza', trade: 'Elettricista', phone: '', email: '' }], condos: [{ id: 'c', name: 'Condominio Po', admin_name: 'Studio Bianchi', admin_phone: '', admin_email: 'b@example.org' }, { id: 'd', name: 'Vuoto', admin_name: '', admin_phone: '', admin_email: '' }] });
  assert.deepEqual(list.map(c => [c.name, c.role, c.tab]), [['Rossi', 'Idraulico', 'professionals'], ['Studio Bianchi', 'Condominio Po', 'condo']]);
});

test('scheda per il telefono: virgole, a capo e punti e virgola al loro posto', () => {
  const card = vcard({ ...verdi, name: 'Verdi; Anna', notes: 'Citofono 2\nScala B' });
  assert.equal(card, ['BEGIN:VCARD', 'VERSION:3.0', 'N:;Verdi\\; Anna;;;', 'FN:Verdi\\; Anna', 'TITLE:Pediatra', 'TEL;TYPE=VOICE,PREF:+39 02 123.45.67', 'EMAIL:verdi@example.org', 'ADR:;;Via Po 3\\, Milano;;;;', 'NOTE:Lun-ven 9-12\\nCitofono 2\\nScala B', 'END:VCARD', ''].join('\r\n'));
});

test('controlli prima di salvare', () => {
  const check = form => normalizeContact({ name: 'Nonna', phone: '333 111', ...form });
  assert.deepEqual([check({ name: ' ' }).error, check({ phone: 'boh' }).error, check({ email: 'nonna' }).error, check({ phone: '' }).error], ['contacts.error.name', 'contacts.error.phone', 'contacts.error.email', 'contacts.error.empty']);
  assert.equal(check({ phone: '', address: 'Via Po 3' }).value.address, 'Via Po 3'); assert.equal(check({ category: 'boh' }).value.category, 'other'); assert.equal(check({ favorite: 'x' }).value.favorite, false);
});

test('collegata a backup, cestino e ricerca; testi in tutte le lingue', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  for (const path of ['lib/backup-tables.mjs', 'lib/backup-restore.mjs', 'lib/undo.mjs', 'lib/history-filter.mjs', 'lib/search.mjs']) assert.match(read(path), /'home_contacts'/, path);
  for (const lang of Object.keys(TRANSLATIONS)) for (const key of ['nav.contacts', 'news.item.contacts', 'undo.kind.home_contacts', 'history.table.home_contacts', ...CONTACT_CATEGORIES.map(c => 'contacts.category.' + c)]) assert.ok(TRANSLATIONS[lang][key], lang + key);
});
