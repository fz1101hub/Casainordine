import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GUEST_TOKEN, GUIDE_LIMITS, LINK_DAYS, TOPICS, dialable, guestUrl, guideParts, linkState, moveItem, nextPosition, normalizeGuide, normalizeGuideItem, normalizeWifi, wifiCode } from '../lib/guest-guide.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const items = [
  { id: 'a', kind: 'info', title: 'Riscaldamento', body: 'x', position: 2, sitter_only: false }, { id: 'b', kind: 'info', title: 'Allarme', body: 'x', position: 1, sitter_only: true },
  { id: 'c', kind: 'phone', title: 'Idraulico', phone: '011', position: 3, sitter_only: false }, { id: 'd', kind: 'info', title: 'Rifiuti', body: 'x', position: 4, sitter_only: false }];

test('codice del Wi-Fi: caratteri speciali, rete aperta, nascosta', () => {
  assert.equal(wifiCode({ wifi_name: 'CasaRossi', wifi_password: 'estate2026!', wifi_security: 'WPA' }), 'WIFI:T:WPA;S:CasaRossi;P:estate2026!;;');
  assert.equal(wifiCode({ wifi_name: 'Casa;"1"', wifi_password: 'a\\b:c,d;', wifi_security: 'WPA' }), 'WIFI:T:WPA;S:Casa\\;\\"1\\";P:a\\\\b\\:c\\,d\\;;;');
  assert.equal(wifiCode({ wifi_name: 'Bar', wifi_password: '', wifi_security: 'nopass', wifi_hidden: true }), 'WIFI:T:nopass;S:Bar;H:true;;');
  assert.equal(wifiCode({ wifi_name: 'Casa', wifi_password: '', wifi_security: 'WPA' }), 'WIFI:T:nopass;S:Casa;;', 'password non scritta');
  assert.equal(wifiCode({ wifi_name: '' }), ''); assert.equal(wifiCode(null), '');
});

test('parti della guida: in ordine, gli ospiti senza le voci di chi bada alla casa', () => {
  assert.deepEqual(guideParts(items).infos.map(i => i.id), ['b', 'a', 'd']);
  assert.deepEqual(guideParts(items, { sitter: false }).infos.map(i => i.id), ['a', 'd']);
  assert.deepEqual(guideParts(items).phones.map(i => i.id), ['c']);
  assert.equal(nextPosition(items), 5); assert.equal(nextPosition([]), 1);
});

test('spostare una voce: solo tra quelle dello stesso tipo, solo le righe che cambiano', () => {
  const apply = rows => items.map(i => rows.find(r => r.id === i.id) || i);
  assert.deepEqual(guideParts(apply(moveItem(items, 'd', -1))).infos.map(i => i.id), ['b', 'd', 'a']);
  assert.deepEqual(moveItem(items, 'b', -1), []); assert.deepEqual(moveItem(items, 'd', 1), []); assert.deepEqual(moveItem(items, 'z', 1), []);
  assert.deepEqual(moveItem([{ id: 'x', kind: 'info', position: 1 }, { id: 'y', kind: 'info', position: 2 }], 'y', -1).map(i => [i.id, i.position]), [['y', 1], ['x', 2]]);
});

test('controlli prima di salvare', () => {
  assert.equal(normalizeGuide({ name: '  ' }).error, 'guide.error.name');
  assert.equal(normalizeGuide({ name: ' Casa\u202e al  mare ', welcome: 'Ciao\r\n\r\n\r\n\r\nBenvenuti' }).value.welcome, 'Ciao\n\nBenvenuti');
  assert.equal(normalizeGuide({ name: ' Casa\u202e al  mare ' }).value.name, 'Casa al mare');
  const wifi = { wifi_name: 'CasaRossi', wifi_password: 'a b  c d e', wifi_security: 'WPA' };
  assert.equal(normalizeWifi(wifi).value.wifi_password, 'a b  c d e', 'gli spazi dentro la password contano');
  assert.equal(normalizeWifi({ ...wifi, wifi_password: 'corta' }).error, 'guide.error.wifiPassword');
  assert.equal(normalizeWifi({ ...wifi, wifi_password: 'x'.repeat(64) }).error, 'guide.error.wifiPassword');
  assert.equal(normalizeWifi({ ...wifi, wifi_security: 'nopass' }).value.wifi_password, '');
  assert.equal(normalizeWifi({ ...wifi, wifi_name: 'è'.repeat(17) }).error, 'guide.error.wifiName', '34 byte');
  assert.equal(normalizeWifi({ ...wifi, wifi_name: '' }).error, 'guide.error.wifiName');
  assert.equal(normalizeWifi({ wifi_name: '' }).value.wifi_name, '', 'si può togliere la rete');
  assert.equal(normalizeGuideItem({ kind: 'info', title: 'Gas', body: ' ' }).error, 'guide.error.body');
  assert.equal(normalizeGuideItem({ kind: 'info', title: 'G', body: 'x' }).error, 'guide.error.title');
  assert.equal(normalizeGuideItem({ kind: 'phone', title: 'Idraulico', phone: 'boh' }).error, 'guide.error.phone');
  assert.equal(normalizeGuideItem({ kind: 'phone', title: '', phone: '112' }).error, 'guide.error.who');
  assert.equal(normalizeGuideItem({ kind: 'info', title: 'Gas', body: 'x', phone: '011' }).value.phone, '');
  assert.equal(dialable('+39 011-123 456 (casa)'), '+39011123456');
});

test('link: stato, indirizzo, durate accettate dal database', () => {
  const now = Date.parse('2026-12-25T10:00:00Z');
  assert.equal(linkState({ expires_at: '2026-12-26T10:00:00Z' }, now), 'active');
  assert.equal(linkState({ expires_at: '2026-12-25T10:00:00Z' }, now), 'expired');
  assert.equal(linkState({ expires_at: '2026-12-26T10:00:00Z', revoked_at: '2026-12-25T09:00:00Z' }, now), 'revoked');
  assert.equal(guestUrl('https://x.it', 'a'.repeat(64)), `https://x.it/ospiti/${'a'.repeat(64)}`);
  assert.equal(guestUrl('https://x.it', '../altro'), '');
  assert.ok(!GUEST_TOKEN.test('A'.repeat(64)) && !GUEST_TOKEN.test('a'.repeat(63)));
  const sql = read('supabase/migrate_v93_guida_ospiti.sql');
  assert.match(sql, /p_days not between 1 and 90/); assert.ok(LINK_DAYS.every(n => n >= 1 && n <= 90));
  assert.ok(sql.includes(`>= ${GUIDE_LIMITS.links} then`) && sql.includes(`n >= ${GUIDE_LIMITS.items} then`) && sql.includes(`n >= ${GUIDE_LIMITS.guides} then`));
  assert.match(sql, /revoke all on function public\.v93_guide_open\(text\) from public, anon, authenticated;/);
});

test('pagina del link: solo dal server, niente indicizzazione, il titolo non dice di chi è la casa', () => {
  const page = read('app/ospiti/[token]/page.jsx');
  assert.match(page, /export const dynamic = 'force-dynamic'/);
  assert.match(page, /robots: \{ index: false, follow: false \}, referrer: 'no-referrer'/);
  assert.match(page, /getAdmin\(\)\.rpc\('v93_guide_open', \{ p_hash: hashToken\(token\) \}\)/);
  assert.doesNotMatch(page.match(/generateMetadata[\s\S]*?\n\}/)[0], /guide\.|open\(/);
  assert.match(read('lib/backup-tables.mjs'), /home_guide_links: '/, 'i link non entrano nel backup');
  assert.doesNotMatch(read('lib/search.mjs'), /wifi_password/);
});

test('argomenti e testi in tutte le lingue', () => {
  for (const [lang, dict] of Object.entries(TRANSLATIONS)) for (const topic of TOPICS) assert.ok(dict['guide.topic.' + topic], `${lang} ${topic}`);
});
