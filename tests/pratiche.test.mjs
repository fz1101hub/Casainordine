// Pratiche e documenti (26 dicembre 2026; migrate_v103).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PROCEDURE_KINDS, PROCEDURE_LIMITS, newDocs, nextDate, normalizeProcedure, parseDocs, pendingProcedures, procedureEvents, procedureGroups } from '../lib/procedures.mjs';
import { procedureAlertCopy } from '../lib/procedure-alerts.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { agendaExtra, agendaTitle } from '../lib/agenda-text.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { eveningCopy, eveningItems } from '../lib/evening.mjs';
import { TRANSLATIONS, translate } from '../lib/i18n.mjs';

const TODAY = '2027-02-01', tr = (key, params) => translate('it', key, params);
const p = extra => ({ id: 'p', kind: 'isee', title: 'ISEE', who: 'Famiglia', office: '', status: 'todo', due_on: '2027-02-08', appointment_on: null, appointment_time: null, done_on: null, remind: true, ...extra });

test('ordine: prima quello che scade o ha l\'appuntamento prima', () => {
  const visit = p({ id: 'v', title: 'Passaporto', due_on: '2027-03-01', appointment_on: '2027-02-03' }), old = p({ id: 'o', due_on: null, appointment_on: '2027-01-15' }), waiting = p({ id: 'w', status: 'waiting' }), done = p({ id: 'd', status: 'done', done_on: '2027-01-20' });
  assert.deepEqual([p(), visit, old, waiting, done].map(x => nextDate(x, TODAY)), ['2027-02-08', '2027-02-03', null, null, null], 'un appuntamento passato non conta, né la scadenza di una consegnata');
  const g = procedureGroups([old, p(), visit, waiting, done], TODAY); assert.deepEqual([g.todo.map(x => x.id), g.waiting.map(x => x.id), g.done.map(x => x.id)], [['v', 'p', 'o'], ['w'], ['d']]);
});

test('avvisi: una settimana e un giorno prima della scadenza, il giorno prima dell\'appuntamento', () => {
  const on = (x, today) => pendingProcedures([x], today).map(e => [e.what, e.event_date, e.days]);
  assert.deepEqual(['2027-01-31', TODAY, '2027-02-05', '2027-02-07', '2027-02-08', '2027-02-09'].map(d => on(p(), d)), [[], [['due', TODAY, 7]], [['due', TODAY, 3]], [['due', '2027-02-08', 1]], [['due', '2027-02-08', 0]], []]);
  const visit = p({ due_on: null, appointment_on: '2027-02-03', status: 'waiting' }); assert.deepEqual([on(visit, TODAY), on(visit, '2027-02-02'), on(visit, '2027-02-03')], [[], [['appointment', '2027-02-03', 1]], [['appointment', '2027-02-03', 0]]]);
  assert.deepEqual(on(p({ appointment_on: '2027-02-08' }), '2027-02-07'), [['appointment', '2027-02-08', 1]], 'stesso giorno: un avviso solo');
  assert.deepEqual([on(p({ remind: false }), TODAY), on(p({ status: 'done', done_on: TODAY }), TODAY), on(p({ status: 'waiting' }), TODAY)], [[], [], []]);
});

test('testi degli avvisi in tutte le lingue', () => {
  const copy = extra => procedureAlertCopy({ title: 'Passaporto', what: 'appointment', days: 1, date: '2027-02-03', time: '09:30', office: 'Questura', left: 1, total: 8, ...extra });
  assert.deepEqual(copy(), { title: 'Appuntamento domani: Passaporto', body: '09:30 Questura · Manca un documento' }); assert.equal(copy({ what: 'due', left: 0 }).body, 'I documenti ci sono tutti'); assert.equal(copy({ what: 'due', total: 0, left: 0 }).body, 'Apri la pratica per vedere che cosa serve');
  for (const lang of Object.keys(TRANSLATIONS)) for (const what of ['due', 'appointment']) for (const days of [0, 1, 7]) { const c = procedureAlertCopy({ title: 'X', what, days, date: TODAY, left: 3, total: 4 }, lang); assert.ok(c.title.includes('X') && c.body && !/server\.|\{/.test(c.title + c.body), lang + what); }
  assert.throws(() => procedureAlertCopy({ title: 'X', what: 'boh', days: 1 }), TypeError);
});

test('elenchi pronti: stessi documenti in ogni lingua, senza importi, che cambiano', () => {
  for (const kind of PROCEDURE_KINDS.filter(k => k !== 'other')) {
    const n = parseDocs(tr(`procedures.docs.${kind}`)).length; assert.ok(n >= 6 && n <= 12, kind);
    for (const lang of Object.keys(TRANSLATIONS)) { const docs = parseDocs(translate(lang, `procedures.docs.${kind}`)); assert.equal(docs.length, n, lang + kind); assert.ok(docs.every(d => d.length <= PROCEDURE_LIMITS.doc && !/€|euro/i.test(d)), lang + kind); assert.equal(newDocs(docs, []).length, n); assert.ok(translate(lang, `procedures.hint.${kind}`).length > 20); }
  }
  assert.deepEqual(newDocs(['Foto', 'foto', 'Ricevuta'], [{ title: 'RICEVUTA', position: 3 }]), [{ title: 'Foto', have: false, position: 4 }]);
  assert.equal(newDocs(['Uno', 'Due'], Array.from({ length: PROCEDURE_LIMITS.docs - 1 }, (_, i) => ({ title: `d${i}`, position: i }))).length, 1);
});

test('controlli prima di salvare', () => {
  const check = form => normalizeProcedure({ kind: 'isee', title: 'ISEE', ...form });
  assert.deepEqual([check({ title: 'I' }).error, check({ due_on: '2027-02-30' }).error, check({ appointment_time: '09:00' }).error, check({ appointment_on: '2027-02-03', appointment_time: '9' }).error], ['procedures.error.title', 'procedures.error.date', 'procedures.error.time', 'procedures.error.date']);
  assert.deepEqual([check({ kind: 'boh' }).value.kind, check({ appointment_on: '2027-02-03', appointment_time: '09:00:00' }).value.appointment_time], ['other', '09:00']);
});

test('Agenda, Home e avviso della sera', () => {
  const procedures = [p({ due_on: '2027-01-30' }), p({ id: 'v', title: 'Passaporto', who: 'Anna', office: 'Questura', due_on: null, appointment_on: '2027-02-02', appointment_time: '09:30:00' }), p({ id: 'd', status: 'done', done_on: TODAY })];
  assert.deepEqual(procedureEvents(procedures, '2027-01-01', '2027-02-28').map(e => [e.id, e.time]), [['p-due', null], ['v-appointment', '09:30']]);
  const items = agendaItems({ procedures }, { from: TODAY, to: '2027-02-28', today: TODAY });
  assert.deepEqual(items.map(i => [agendaTitle(i, tr), agendaExtra(i, tr), i.late, i.tab]), [['Scadenza: ISEE', 'Famiglia', true, 'procedures'], ['Appuntamento: Passaporto', 'Anna · Questura', false, 'procedures']]);
  assert.deepEqual(homeToday({ procedures }, TODAY).map(i => [i.group, i.sub]), [['late', 'due'], ['tomorrow', 'appointment']]); assert.match(eveningCopy(eveningItems({ procedures }, TODAY)).body, /09:30 Appuntamento: Passaporto/);
});

test('collegate a backup, cestino, ricerca, notifiche e lavoro giornaliero', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  for (const path of ['lib/backup-tables.mjs', 'lib/backup-restore.mjs', 'lib/undo.mjs', 'lib/history-filter.mjs']) for (const t of ['home_procedures', 'home_procedure_docs']) assert.match(read(path), new RegExp(`'${t}'`), path + t);
  assert.match(read('lib/backup-restore.mjs'), /procedure_id: 'home_procedures'/); assert.match(read('lib/push-preferences.mjs'), /procedure:'push_procedures'/); assert.match(read('app/HomeExtra.jsx'), /'push_procedures'/); assert.match(read('lib/daily-jobs.mjs'), /processProcedureAlerts\(admin,today/);
});
