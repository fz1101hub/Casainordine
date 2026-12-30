// Le ultime novità collegate a Home, Agenda, frigo, riunione e linea del tempo (30 dicembre 2026, giro 31; lib/together.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { challengeSheet, pactSheet, partySheet, skillSheet, togetherEvents, togetherNow, treeBirthdays } from '../lib/together.mjs';
import { AGENDA_GROUPS, AGENDA_KINDS, AGENDA_TABS, agendaItems } from '../lib/agenda.mjs';
import { agendaExtra, agendaTitle } from '../lib/agenda-text.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { hints } from '../lib/meeting.mjs';
import { timelineItems } from '../lib/timeline.mjs';
import { LANGUAGES, translate } from '../lib/i18n.mjs';

const TODAY = '2026-12-30', TO = '2027-01-06';
const S = {
  pacts: [{ id: 'p1', title: 'Rientro', body: 'Alle 23\n\nil sabato', review_on: '2027-01-02', ended_on: null }, { id: 'p2', title: 'Telefoni', review_on: '2026-12-20', ended_on: null }, { id: 'p3', title: 'Vecchio', review_on: '2026-12-31', ended_on: '2026-12-01' }],
  parties: [{ id: 'f1', title: 'Otto anni', on_date: '2027-01-05', at_time: '16:00:00', place: 'A casa', closed_on: null }], partyItems: [{ id: 'i1', party_id: 'f1', title: 'Gli inviti', due_on: '2026-12-28', done_on: null, who: 'Anna' }, { id: 'i2', party_id: 'f1', title: 'La torta', due_on: '2027-01-04', done_on: '2026-12-29' }, { id: 'i3', party_id: 'altra', title: 'X', due_on: TODAY, done_on: null }],
  challenges: [{ id: 'c1', title: 'Cene senza schermi', goal: 7, unit: 'cene', prize: 'Pizza', starts_on: '2026-12-28', ends_on: '2027-01-03', done_on: null }, { id: 'c2', title: 'Vinta', goal: 2, unit: '', prize: '', starts_on: '2026-12-01', ends_on: '2027-01-02', done_on: '2026-12-20' }], challengeLog: [{ challenge_id: 'c1', amount: 2, on_date: '2026-12-29' }],
  coupons: [{ id: 'b1', title: 'Colazione a letto', from_name: 'Luca', to_name: 'Anna', expires_on: '2026-12-31', used_on: null }, { id: 'b2', title: 'Senza data', from_name: 'A', to_name: 'B', expires_on: null, used_on: null }, { id: 'b3', title: 'Usato', from_name: 'A', to_name: 'B', expires_on: '2026-12-31', used_on: '2026-12-29' }],
  favors: [{ id: 'g1', who: 'I Bianchi', direction: 'received', kind: 'afternoon', minutes: 180, on_date: '2026-12-10', note: '' }, { id: 'g2', who: 'I Neri', direction: 'given', kind: 'ride', minutes: 30, on_date: '2027-01-02', note: 'Piscina' }, { id: 'g3', who: 'I Verdi', direction: 'received', kind: 'ride', minutes: 90, on_date: '2026-12-28', note: '' }],
  aways: [{ id: 'a1', who: 'Sara', place: 'Bologna', ends_on: '2027-04-04', notice_months: 3, deposit_cents: 80000, deposit_back_on: null, closed_on: null }, { id: 'a2', who: 'Leo', place: '', ends_on: '2026-12-15', notice_months: null, deposit_cents: 50000, deposit_back_on: null, closed_on: null }, { id: 'a3', who: 'Eva', place: '', ends_on: '2027-01-03', notice_months: null, deposit_cents: null, deposit_back_on: null, closed_on: null }],
  carePeople: [{ id: 'n1', name: 'Nonna Rita' }, { id: 'n2', name: 'Zio' }], careChecks: [{ id: 'k1', care_id: 'n1', on_date: '2026-11-30' }, { id: 'k2', care_id: 'n1', on_date: '2026-10-30' }],
  occasions: [{ id: 'o1', kind: 'birthday', name: 'Nonna Pina', month: 1, day: 3, since_year: null }], relatives: [{ id: 'r1', name: 'Nonna  pina', born: '1942-01-03', died: '' }, { id: 'r2', name: 'Pina Rossi', born: '1950-01-04', died: '' }, { id: 'r3', name: 'Bisnonno', born: '1900-01-02', died: '1980' }, { id: 'r4', name: 'Solo anno', born: '1970', died: '' }],
  skills: [{ id: 's1', child: 'Luca', title: 'Lo zaino', done_on: null, steps: [{ id: 'x', text: 'Guardare l’orario', done_on: '2026-12-20' }, { id: 'y', text: 'Mettere i libri', done_on: '' }] }, { id: 's2', child: 'Luca', title: 'Le scarpe', done_on: null, steps: [{ id: 'z', text: 'Il nodo', done_on: '' }] }, { id: 's3', child: 'Bea', title: 'Finito', done_on: '2026-12-01', steps: [] }],
};

test('Agenda: le voci nuove, con la loro sezione', () => {
  const items = agendaItems(S, { from: TODAY, to: TO, today: TODAY }), of = (kind, tab) => items.filter(i => i.kind === kind && (!tab || i.tab === tab)).map(i => [i.sub, i.title, i.date, i.late]);
  assert.deepEqual(of('pact'), [['', 'Telefoni', '2026-12-20', true], ['', 'Rientro', '2027-01-02', false]]); assert.deepEqual(of('party'), [['todo', 'Gli inviti', '2026-12-28', true], ['day', 'Otto anni', '2027-01-05', false]]); assert.deepEqual(of('challenge'), [['', 'Cene senza schermi', '2027-01-03', false]]);
  assert.deepEqual(of('voucher', 'coupons'), [['coupon', 'Colazione a letto', '2026-12-31', false]]); assert.deepEqual(of('favor'), [['given', 'I Neri', '2027-01-02', false]]); assert.deepEqual(of('away'), [['deposit', 'Leo', '2026-12-15', true], ['end', 'Eva', '2027-01-03', false], ['notice', 'Sara', '2027-01-04', false]]);
  assert.deepEqual(of('care').filter(x => x[0] === 'check'), [['check', 'Nonna Rita', TODAY, false]], 'solo per chi ha già risposto una volta'); assert.deepEqual(of('occasion', 'tree').map(x => x[1]), ['Pina Rossi'], 'chi è già tra le ricorrenze e chi non c’è più no'); assert.equal(items.find(i => i.tab === 'tree').years, 77); assert.equal(new Set(items.map(i => i.id)).size, items.length);
  for (const k of ['pact', 'party', 'challenge', 'favor', 'away']) { assert.ok(AGENDA_KINDS.includes(k) && AGENDA_TABS[k]); assert.equal(Object.values(AGENDA_GROUPS).filter(g => g.includes(k)).length, 1, k); }
});
test('i testi, nelle sei lingue', () => {
  const items = [...togetherEvents(S, TODAY, TO, TODAY), ...togetherEvents({ favors: ['ride', 'afternoon', 'evening', 'night', 'errand', 'other'].map((kind, i) => ({ id: i, who: 'X', direction: i % 2 ? 'given' : 'received', kind, minutes: 30, on_date: TODAY })) }, TODAY, TO, TODAY)]; for (const lang of LANGUAGES) for (const i of items) { const tr = (k, p) => translate(lang, k, p), text = `${agendaTitle(i, tr)} ${agendaExtra(i, tr)}`; assert.ok(!/agenda\.|\{|undefined/.test(text), `${lang}: ${text}`); }
  const tr = (k, p) => translate('it', k, p), one = kind => items.find(i => i.kind === kind); assert.equal(agendaTitle(one('favor'), tr), 'Un passaggio per I Neri'); assert.equal(agendaExtra(one('challenge'), tr), 'ne mancano 5 cene'); assert.equal(agendaExtra(one('voucher'), tr), 'da Luca a Anna'); assert.equal(agendaTitle(one('pact'), tr), 'Riparlare del patto «Rientro»');
});
test('Home: con una data in cima, senza una data sotto', () => {
  const items = homeToday(S, TODAY); assert.deepEqual(items.filter(i => i.group === 'late').map(i => i.kind).sort(), ['away', 'party']); assert.deepEqual(items.filter(i => i.group === 'today').map(i => [i.kind, i.title]), [['care', 'Nonna Rita'], ['pact', 'Telefoni']], 'un patto non è mai in ritardo'); assert.ok(!items.some(i => i.kind === 'challenge')); assert.ok(items.some(i => i.kind === 'voucher' && i.group === 'tomorrow'));
  const now = togetherNow(S, TODAY); assert.deepEqual(now.map(i => i.kind), ['challenge', 'skill', 'favor', 'coupon']); assert.deepEqual([now[0].total, now[0].goal, now[0].days, now[0].won], [2, 7, 5, false]); assert.deepEqual([now[1].child, now[1].step, now[1].done, now[1].of], ['Luca', 'Mettere i libri', 1, 2]); assert.deepEqual([now[2].title, now[2].minutes], ['I Bianchi', 180], 'i Verdi solo dopo una settimana'); assert.deepEqual([now[3].count, now[3].title], [1, 'Senza data'], 'quello che scade domani è già sopra');
  assert.deepEqual(togetherNow({ favors: [...S.favors.slice(0, 1), { who: 'i bianchi', direction: 'given', minutes: 120, on_date: '2027-01-09' }] }, TODAY), [], 'se il favore è già in programma non lo ricorda'); assert.deepEqual(togetherNow({}, TODAY), []); assert.deepEqual(togetherEvents({}, TODAY, TO, TODAY), []);
});
test('frigo: sfide, passi, patti e festa', () => {
  assert.deepEqual(challengeSheet(S.challenges, S.challengeLog, TODAY).map(c => [c.title, c.total, c.boxes, c.prize]), [['Cene senza schermi', 2, 7, 'Pizza']]); assert.equal(challengeSheet([{ ...S.challenges[0], goal: 100 }], [], TODAY)[0].boxes, 0); assert.deepEqual(skillSheet(S.skills).map(c => [c.child, c.list.map(s => s.steps.filter(x => x.done).length)]), [['Luca', [1, 0]]]); assert.deepEqual(pactSheet(S.pacts).list.map(p => [p.title, p.body]), [['Rientro', 'Alle 23 · il sabato'], ['Telefoni', '']]); assert.ok(pactSheet([{ id: 'a', title: 'T', body: 'x'.repeat(900) }]).list[0].body.length <= 281);
  const party = partySheet(S.parties, S.partyItems, TODAY); assert.deepEqual([party.title, party.time, party.list.map(i => i.title)], ['Otto anni', '16:00', ['Gli inviti']]); assert.equal(partySheet([{ ...S.parties[0], on_date: '2027-05-01' }], [], TODAY), null, 'troppo lontana');
});
test('riunione e linea del tempo', () => {
  const items = agendaItems(S, { from: '2026-12-01', to: TO, today: TODAY }); assert.deepEqual(hints({ items }, TODAY).filter(h => h.key === 'pact').map(h => h.title).sort(), ['Rientro', 'Telefoni']); assert.deepEqual(timelineItems({ parties: [{ id: 1, title: 'Nozze d’oro', on_date: '2026-06-01', place: '' }, { id: 2, title: 'Futura', on_date: '2027-06-01' }], aways: [{ id: 3, who: 'Sara', place: 'Bologna', starts_on: '2026-09-01' }, { id: 4, who: 'Leo', starts_on: null }] }, TODAY).map(i => [i.type, i.title]), [['away', 'Sara'], ['party', 'Nozze d’oro']]); assert.deepEqual(treeBirthdays([], [], TODAY, TO), []);
});
