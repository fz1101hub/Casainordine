// Compiti dal registro o dal diario (scelta dell'utente del 29 dicembre 2026, giro 24): lib/homework-sheet.mjs e lib/homework.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dayInLine, homeworkFromText } from '../lib/homework-sheet.mjs';
import { homeworkDays, homeworkEvents, nextLesson, normalizeHomework, sameHomework } from '../lib/homework.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { agendaTitle } from '../lib/agenda-text.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { eveningItems } from '../lib/evening.mjs';
import { LANGUAGES, translate } from '../lib/i18n.mjs';

// Il 12 gennaio 2027 è un martedì.
const TODAY = '2027-01-12', read = (text, known = []) => homeworkFromText(text, { today: TODAY, known }).map(i => [i.due_on, i.kind === 'test' ? 'V' : 'C', i.subject, i.title]);

test('registro: il giorno sopra, la materia, l\'insegnante, le righe', () => {
  assert.deepEqual(read('mercoledì 13 gennaio 2027\nMATEMATICA\nROSSI MARIA\nEs. pag. 45 n. 1, 2, 3\nStudiare il teorema di Pitagora\nITALIANO\nBIANCHI LUCA\nleggere il capitolo 3 e rispondere\nalle domande a pag. 12\ngiovedì 14 gennaio 2027\nSTORIA\nverifica sui Longobardi'), [
    ['2027-01-13', 'C', 'Matematica', 'Es. pag. 45 n. 1, 2, 3\nStudiare il teorema di Pitagora'], ['2027-01-13', 'C', 'Italiano', 'Leggere il capitolo 3 e rispondere alle domande a pag. 12'], ['2027-01-14', 'V', 'Storia', 'Verifica sui Longobardi']]);
  assert.deepEqual(read('Compiti per il 15/01/2027\nMatematica (ROSSI MARIO) Es 34 pag 12\nInglese: Unit 5 ex. 3/4 page 60\nAssegnati il 12/01/2027\nCompiti per il 18/01\nScienze motorie - portare le scarpe'), [['2027-01-15', 'C', 'Matematica', 'Es 34 pag 12'], ['2027-01-15', 'C', 'Inglese', 'Unit 5 ex. 3/4 page 60'], ['2027-01-18', 'C', 'Scienze motorie', 'Portare le scarpe']]);
  assert.deepEqual(read('Data lezione: 12/01/2027\nMateria: Fisica\nArgomento: il moto rettilineo\nCompiti: esercizi 1-5 pag. 88 per il 19 gennaio\nDocente: Verdi Anna'), [['2027-01-19', 'C', 'Fisica', 'Esercizi 1-5 pag. 88']]);
});
test('diario: abbreviazioni, «per lunedì», «domani», la materia in fondo', () => {
  assert.deepEqual(read('venerdì\nmate es 4 e 5 pag 30\nstoria pag 40-42\nper lunedì ricerca di geografia\ndomani interrogazione di scienze'), [['2027-01-15', 'C', 'Matematica', 'Es 4 e 5 pag 30'], ['2027-01-15', 'C', 'Storia', 'Pag 40-42'], ['2027-01-18', 'C', 'Geografia', 'Ricerca di geografia'], ['2027-01-13', 'V', 'Scienze', 'Interrogazione di scienze']]);
  assert.deepEqual(read('es. 3/4 e 5/8 pag. 30\nportare il compasso'), [['', 'C', '', 'Es. 3/4 e 5/8 pag. 30'], ['', 'C', '', 'Portare il compasso']], 'una frazione non è un giorno; senza giorno resta vuoto'); assert.deepEqual(read('Laboratorio teatrale: portare la maschera', ['Laboratorio teatrale'])[0].slice(2), ['Laboratorio teatrale', 'Portare la maschera'], 'le materie dell\'orario'); assert.deepEqual(read('Registro elettronico\n09:00 - 10:00\n\nNessun compito'), []);
});
test('nelle altre lingue', () => {
  assert.deepEqual(read('Due Friday 15 January\nMaths: exercises 3 and 4 page 20\nRead chapter 2 of history\nEnglish - essay (300 words) for 20 January').map(r => [r[0], r[2]]), [['2027-01-15', 'Maths'], ['2027-01-15', 'History'], ['2027-01-20', 'English']]);
  assert.deepEqual(read('Bis Freitag\nMathematik: S. 45 Nr. 3a, b\nEnglisch: Vokabeln Unit 4 bis 20.01.\nKlassenarbeit Deutsch am 22.01.2027').map(r => r.slice(0, 3)), [['2027-01-15', 'C', 'Mathematik'], ['2027-01-20', 'C', 'Englisch'], ['2027-01-22', 'V', 'Deutsch']]);
  assert.deepEqual(read('Pour le 15 janvier\nMathématiques : ex 12 p 34\nContrôle d\'histoire vendredi 22 janvier').map(r => r.slice(0, 3)), [['2027-01-15', 'C', 'Mathématiques'], ['2027-01-22', 'V', 'Histoire']]); assert.deepEqual(read('Para el viernes 15 de enero\nLengua: pág. 34 ejercicio 2\nMatemáticas para el lunes: fracciones 3/4 y 5/6').map(r => [r[0], r[2]]), [['2027-01-15', 'Lengua'], ['2027-01-18', 'Matemáticas']]); assert.deepEqual(read('Para sexta-feira\nPortuguês: ler o capítulo 2\nMatemática: exercícios 3 e 4, pág. 20 para 18/01').map(r => [r[0], r[2]]), [['2027-01-15', 'Português'], ['2027-01-18', 'Matemática']]);
});
test('i giorni in una riga: l\'anno più vicino, dato o da consegnare', () => {
  assert.equal(dayInLine('per il 20 dicembre', TODAY).iso, '2026-12-20'); assert.equal(dayInLine('2027-02-03', TODAY).iso, '2027-02-03'); assert.equal(dayInLine('31/02/2027', TODAY), null); assert.equal(dayInLine('assegnato il 12/01', TODAY).given, true); assert.equal(dayInLine('pag. 12 e 13', TODAY), null); assert.equal(dayInLine('leggere la domenica del villaggio', TODAY), null); assert.equal(dayInLine('mercoledì 20', TODAY).iso, '2027-01-20');
});
test('la pagina: da recuperare, i prossimi giorni, i fatti; la prossima lezione', () => {
  const h = (id, due_on, done_on = null) => ({ id, student_id: 's', due_on, done_on, subject: 'Storia', title: id }), { late, days, done } = homeworkDays([h('a', '2027-01-10'), h('b', '2027-01-13'), h('c', '2027-01-13', '2027-01-12'), h('d', '2027-01-08', '2027-01-08'), h('e', '2026-11-01')], TODAY);
  assert.deepEqual([late.map(x => x.id), days.map(d => [d.iso, d.list.length]), done.map(x => x.id)], [['a'], [['2027-01-13', 2]], ['d']]); const kid = { id: 's', name: 'Luca', term_start: '2026-09-14', term_end: '2027-06-08', week_a_on: null }, lessons = [{ student_id: 's', weekday: 4, subject: 'Storia', starts_at: '08:00', ends_at: '09:00', weeks: 'all' }];
  assert.equal(nextLesson(kid, lessons, [], 'storia', TODAY), '2027-01-14'); assert.equal(nextLesson(kid, lessons, [{ student_id: 's', kind: 'closed', on_date: '2027-01-14' }], 'Storia', TODAY), '2027-01-21', 'a scuola chiusa si salta'); assert.equal(nextLesson(kid, lessons, [], 'Arte', TODAY), '');
  assert.equal(normalizeHomework({ title: ' ', due_on: TODAY }).error, 'homework.error.title'); assert.equal(normalizeHomework({ title: 'x', due_on: '' }).error, 'homework.error.date'); assert.deepEqual(normalizeHomework({ title: ' a  b \n\n c ', due_on: TODAY, subject: ' Storia ' }).value, { title: 'a b\nc', due_on: TODAY, subject: 'Storia' }); assert.ok(sameHomework({ due_on: TODAY, subject: 'STORIA', title: 'Pag  3' }, { due_on: TODAY, subject: 'storia', title: 'pag 3' }));
});
test('Agenda, Home e avviso della sera: una voce per figlio e per giorno', () => {
  const sources = { students: [{ id: 's', name: 'Luca' }], homework: [['a', '2027-01-13', 'Storia'], ['b', '2027-01-13', 'Arte'], ['c', '2027-01-20', 'Storia']].map(([id, due_on, subject]) => ({ id, student_id: 's', due_on, subject, title: 'x', done_on: null })) }, tr = (key, params) => translate('it', key, params);
  assert.deepEqual(homeworkEvents(sources.students, sources.homework, TODAY, '2027-01-14').map(e => [e.count, e.subjects.join()]), [[2, 'Arte,Storia']]); const items = agendaItems(sources, { from: '2027-01-11', to: '2027-01-17', today: TODAY }); assert.deepEqual(items.map(i => [i.kind, i.sub, i.date, i.tab]), [['school', 'homework', '2027-01-13', 'school']]); assert.equal(agendaTitle(items[0], tr), 'Compiti: Arte, Storia');
  assert.deepEqual(homeToday(sources, TODAY).filter(i => i.sub === 'homework').map(i => [i.group, i.title]), [['tomorrow', 'Arte, Storia']]); assert.equal(eveningItems(sources, TODAY).filter(i => i.sub === 'homework').length, 1); for (const lang of LANGUAGES) assert.ok(!agendaTitle(items[0], (key, params) => translate(lang, key, params)).startsWith('agenda.'));
});
