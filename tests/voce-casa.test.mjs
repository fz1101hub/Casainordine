// Aggiunta rapida e a voce per la riunione, i posti e le spese di gruppo (giro 24): lib/quick-home.mjs. Oggi è lunedì 11 gennaio 2027.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HOME_TYPES, homeEntry, matchPlace, placeKind } from '../lib/quick-home.mjs';
import { parseMany } from '../lib/quick-many.mjs';
import { LANGUAGES, translate } from '../lib/i18n.mjs';

const today = '2027-01-11', place = (id, name, parent_id = null, kind = 'room', code = '') => ({ id, name, parent_id, kind, code });
const places = [place('studio', 'Studio'), place('cassS', 'Cassetto', 'studio', 'furniture'), place('cucina', 'Cucina'), place('cassC', 'Cassetto', 'cucina', 'furniture'), place('cantina', 'Cantina'), place('natale', 'Natale', 'cantina', 'box', '3')];
const groups = [{ id: 'g', title: 'Sardegna con i Bianchi', people: [{ id: 'p1', name: 'Anna', ours: true }, { id: 'p2', name: 'Luca', ours: true }, { id: 'p3', name: 'Marco', ours: false }, { id: 'p4', name: 'Giulia Verdi', ours: false }] }];
const context = (language, more) => ({ places, groups, language, today, ...more }), say = (text, language = 'it', more = {}) => parseMany(text, { today, language, home: true, kind: p => homeEntry(p, context(language, more))?.type }).map(p => { const h = homeEntry(p, context(language, more)); return h ? [h.type, h.home] : [p.type, p.title]; });
const one = (text, language, more) => { const all = say(text, language, more); assert.equal(all.length, 1, text); return all[0]; };

test('dove l\'ho messo: il posto che c\'è, uno nuovo, uno dentro l\'altro', () => {
  const thing = text => { const [type, h] = one(text); assert.equal(type, 'thing', text); return [h.things, h.place_id, h.parent_id, h.place]; };
  assert.deepEqual(thing('ho messo i passaporti nel cassetto dello studio'), ['Passaporti', 'cassS', '', '']); assert.deepEqual(thing('abbiamo messo i guanti da sci in cantina'), ['Guanti da sci', 'cantina', '', '']); assert.deepEqual(thing('ho messo le lucine nella scatola 3'), ['Lucine', 'natale', '', '']); assert.deepEqual(thing('ho messo il presepe nella scatola di Natale'), ['Presepe', 'natale', '', '']);
  assert.deepEqual(thing('ho messo il trapano nell\'armadio grigio in cantina'), ['Trapano', '', 'cantina', 'Armadio grigio']); assert.deepEqual(thing('ho messo i passaporti e le carte nella cassaforte'), ['Passaporti, Carte', '', '', 'Cassaforte']); assert.deepEqual(thing('ho messo il libro in inglese nello studio'), ['Libro in inglese', 'studio', '', '']); assert.deepEqual(thing('ho messo il sale da cucina in cantina'), ['Sale da cucina', 'cantina', '', '']);
  assert.deepEqual(thing('ho messo i passaporti nel cassetto'), ['Passaporti', '', '', ''], 'due cassetti: si sceglie'); assert.deepEqual(thing('i passaporti sono in cantina'), ['Passaporti', 'cantina', '', '']); assert.equal(matchPlace('', places), null); assert.deepEqual(['Scatola blu', 'Armadio', 'Soffitta', 'Dalla vicina'].map(placeKind), ['box', 'furniture', 'room', 'other']);
  for (const text of ['i nonni sono in vacanza', 'Luca è in gita', 'ho messo le palline', 'latte e pane', 'dentista martedì alle 9']) assert.notEqual(one(text)[0], 'thing', text); assert.notEqual(one('ho messo i passaporti in cantina', 'it', { things: false })[0], 'thing', 'senza la tabella non si propone');
});
test('in riunione: un punto, non un appuntamento', () => {
  const point = text => { const [type, h] = one(text); assert.equal(type, 'point', text); return h.point; };
  assert.equal(point('in riunione: paghetta di Luca, vacanze e cane'), 'Paghetta di Luca, vacanze e cane'); assert.equal(point('in riunione parliamo della paghetta'), 'Paghetta'); assert.equal(point('riunione di famiglia: dove andare a Pasqua'), 'Dove andare a Pasqua'); assert.equal(point('alla riunione di famiglia decidere dove andare in vacanza'), 'Dove andare in vacanza'); assert.equal(point('parliamo delle vacanze alla riunione di famiglia'), 'Vacanze'); assert.equal(point('in riunione: chiamare il nonno e pagare la gita'), 'Chiamare il nonno e pagare la gita');
  for (const text of ['riunione di famiglia sabato alle 18', 'in riunione dalle 9 alle 11', 'riunione di condominio giovedì alle 21', 'alla riunione del condominio portare i documenti']) assert.notEqual(one(text)[0], 'point', text);
});
test('una spesa di un gruppo aperto: chi ha pagato, quando, che cosa', () => {
  const share = text => { const [type, h] = one(text); assert.equal(type, 'share', text); return [h.title, h.paid_by, h.date]; };
  assert.deepEqual(share('Marco ha pagato 80 euro di spesa in Sardegna'), ['Spesa', 'p3', today]); assert.deepEqual(share('ho pagato 45 euro di benzina per la Sardegna ieri'), ['Benzina', 'p1', '2027-01-10']); assert.deepEqual(share('Sardegna: cena al porto 120 € pagata da Giulia'), ['Cena al porto', 'p4', today]); assert.deepEqual(share('traghetto Sardegna 400 euro'), ['Traghetto', 'p1', today]);
  for (const text of ['bolletta luce 45 euro il 10', 'Sardegna sabato', 'cena da Marco 20 euro']) assert.notEqual(one(text)[0], 'share', text); assert.equal(one('traghetto Sardegna 400 euro', 'it', { groups: [] })[0], 'bill'); assert.equal(one('traghetto Sardegna 400 euro', 'it', { groups: [...groups, { ...groups[0], id: 'h' }] })[0], 'bill', 'due gruppi con lo stesso nome: nel dubbio no');
});
test('più cose insieme', () => {
  assert.deepEqual(say('ho messo i passaporti in cantina e dentista martedì alle 9').map(x => x[0]), ['thing', 'event']); assert.deepEqual(say('dentista martedì alle 9 e ho messo i passaporti in cantina').map(x => x[0]), ['event', 'thing']); assert.deepEqual(say('in riunione: paghetta, dentista martedì alle 9').map(x => x[0]), ['point', 'event']); assert.deepEqual(say('latte e pane, Marco ha pagato 80 euro di spesa in Sardegna').map(x => x[0]), ['shopping', 'share']);
});
test('nelle altre lingue, e gli esempi si capiscono', () => {
  const all = { en: [['I put the passports in the cellar', 'thing', 'Passports'], ['at the family meeting: pocket money', 'point', 'Pocket money'], ["let's talk about holidays at the family meeting", 'point', 'Holidays'], ['Marco paid 80 euros for groceries in Sardegna', 'share', 'Groceries']], es: [['he puesto los pasaportes en el cajón del despacho', 'thing', 'Pasaportes'], ['en la reunión de familia: la paga', 'point', 'La paga'], ['Marco ha pagado 80 euros de compra en Sardegna', 'share', 'Compra']], fr: [["j'ai mis les passeports dans le tiroir du bureau", 'thing', 'Passeports'], ['à la réunion de famille : les vacances', 'point', 'Les vacances'], ['Marco a payé 80 euros de courses en Sardegna', 'share', 'Courses']], de: [['ich habe die Pässe in den Keller gelegt', 'thing', 'Pässe'], ['im Familienrat: Taschengeld', 'point', 'Taschengeld'], ['Marco hat 80 Euro für Einkauf Sardegna bezahlt', 'share', 'Einkauf']], pt: [['guardei os passaportes na gaveta do escritório', 'thing', 'Passaportes'], ['na reunião de família: a semanada', 'point', 'A semanada'], ['Marco pagou 80 euros de compras na Sardegna', 'share', 'Compras']] };
  for (const [language, list] of Object.entries(all)) for (const [text, type, what] of list) { const [got, h] = one(text, language); assert.deepEqual([got, h.things || h.point || h.title], [type, what], text); } assert.equal(Object.keys(all).length, LANGUAGES.length - 1);
  for (const lang of LANGUAGES) { assert.equal(one(translate(lang, 'quick.example.thing'), lang)[0], 'thing', lang); for (const type of [...HOME_TYPES, 'homework']) for (const key of ['type', 'save', 'done']) assert.notEqual(translate(lang, `quick.${key}.${type}`), `quick.${key}.${type}`); }
});
