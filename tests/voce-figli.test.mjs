// Aggiunta rapida e a voce per i figli (giro 23): lib/quick-kids.mjs. Oggi è lunedì 11 gennaio 2027; Luca e Sara.
import test from 'node:test';
import assert from 'node:assert/strict';
import { kidsEntry, weekdaysIn } from '../lib/quick-kids.mjs';
import { parseMany } from '../lib/quick-many.mjs';
import { LANGUAGES } from '../lib/i18n.mjs';

const KIDS = [{ id: 'l', name: 'Luca' }, { id: 's', name: 'Sara' }], today = '2027-01-11';
const say = (language, text, students = KIDS) => parseMany(text, { today, language, home: true }).map(p => ({ p, k: kidsEntry(p, { students, language }) }));
const one = (language, text, students) => { const [{ p, k }, ...more] = say(language, text, students); assert.equal(more.length, 0, text); return k && [k.type, k.kids.kind || k.kids.subject || k.kids.who, k.type === 'school' ? k.kids.title : k.type === 'lesson' ? k.kids.weekdays.join() : k.kids.camp, k.kids.student_id, p.date]; };

test('italiano: verifiche, esami, compiti, gite, colloqui, scuola chiusa', () => {
  assert.deepEqual(one('it', 'verifica di matematica di Luca martedì'), ['school', 'test', 'Matematica', 'l', '2027-01-12']); assert.deepEqual(one('it', 'consegnare la tesina di storia venerdì').slice(0, 2), ['school', 'deadline']);
  assert.deepEqual(one('it', 'gita di Luca al museo il 20 gennaio'), ['school', 'trip', 'Al museo', 'l', '2027-01-20']); assert.deepEqual(one('it', 'scuola chiusa lunedì'), ['school', 'closed', 'Scuola chiusa', '', '2027-01-18']); assert.deepEqual(one('it', 'colloquio con le maestre mercoledì alle 16:30').slice(0, 2), ['school', 'meeting']);
  const [{ p, k }] = say('it', 'esame di biochimica il 10 febbraio alle 9 in aula magna'); assert.deepEqual([k.kids.kind, k.kids.title, k.kids.place, p.date, p.time], ['exam', 'Biochimica', 'Aula magna', '2027-02-10', '09:00']);
  assert.equal(one('it', 'verifica di storia martedì', [KIDS[0]])[3], 'l', 'con un figlio solo è lui');
});
test('una lezione: ogni settimana, con la fine e l\'aula', () => {
  const [{ k }] = say('it', 'lezione di fisica ogni lunedì e giovedì dalle 9 alle 11 in aula 3'); assert.deepEqual(k, { type: 'lesson', kids: { subject: 'Fisica', room: 'Aula 3', weekdays: [1, 4], student_id: '', time: '09:00', ends: '11:00' } });
  assert.equal(one('it', 'lezione di piano martedì alle 17'), null, 'una volta sola è un impegno'); assert.deepEqual(weekdaysIn('tous les lundis et jeudis', 'fr'), [1, 4]);
});
test('chi sta con loro: una persona, un centro estivo, dai nonni', () => {
  assert.deepEqual(one('it', 'la nonna sta con i bambini dal 8 al 10 febbraio'), ['break', 'La nonna', false, '', '2027-02-08']); assert.deepEqual(one('it', 'centro estivo dal 14 al 25 giugno'), ['break', 'Centro estivo', true, '', '2027-06-14']); assert.deepEqual(one('it', 'i bambini dai nonni dal 3 al 5 marzo'), ['break', 'Nonni', false, '', '2027-03-03']); assert.deepEqual(one('it', 'zia Pina tiene Luca venerdì dalle 14 alle 18'), ['break', 'Zia Pina', false, 'l', '2027-01-15']);
});
test('quello che non è dei figli resta com\'è, e più cose insieme si dividono', () => {
  for (const text of ['latte e pane', 'cena con Sara sabato', 'esame del sangue giovedì alle 8', 'bolletta della luce 45 euro il 10', 'bacheca: verifica martedì', 'chiamare il dentista']) assert.equal(one('it', text), null, text); assert.equal(one('it', 'verifica di storia martedì', []), null, 'senza figli non c\'è');
  assert.deepEqual(say('it', 'verifica di storia martedì e dentista giovedì alle 17').map(x => x.k?.kids.kind || x.p.title), ['test', 'Dentista']);
});
test('nelle altre lingue', () => {
  const all = { en: [["maths test on Tuesday for Luca", 'test', 'l'], ['physics lecture every Monday from 9 to 11 in room 3', 'Physics', ''], ['grandma looks after the kids from 8 to 10 February', 'Grandma', ''], ['school closed on Monday', 'closed', '']], es: [['examen de matemáticas de Luca el martes', 'test', 'l'], ['clase de física todos los lunes de 9 a 11 en el aula 3', 'Física', ''], ['la abuela se queda con los niños del 8 al 10 de febrero', 'La abuela', ''], ['colegio cerrado el lunes', 'closed', '']],
    fr: [['contrôle de maths de Luca mardi', 'test', 'l'], ['cours de physique tous les lundis de 9h à 11h salle 3', 'Physique', ''], ['mamie garde les enfants du 8 au 10 février', 'Mamie', ''], ['école fermée lundi', 'closed', '']], de: [['Klassenarbeit Mathe am Dienstag', 'test', ''], ['Vorlesung Physik jeden Montag von 9 bis 11 Uhr Raum 3', 'Physik', ''], ['Oma passt auf die Kinder auf vom 8. bis 10. Februar', 'Oma', ''], ['Schule zu am Montag', 'closed', '']], pt: [['teste de matemática do Luca na terça', 'test', 'l'], ['aula de física todas as segundas das 9 às 11 na sala 3', 'Física', ''], ['a avó fica com as crianças de 8 a 10 de fevereiro', 'A avó', ''], ['escola fechada na segunda', 'closed', '']] };
  for (const [language, list] of Object.entries(all)) for (const [text, what, who] of list) { const got = one(language, text); assert.deepEqual([got?.[1], got?.[3]], [what, who], `${language}: ${text}`); } assert.equal(Object.keys(all).length, LANGUAGES.length - 1);
});
test('i compiti vanno nella loro lista, con la materia (giro 24)', () => {
  const work = (language, text) => { const [{ p, k }, ...more] = say(language, text); assert.equal(more.length, 0, text); assert.equal(k?.type, 'homework', text); return [k.kids.subject, k.kids.title, k.kids.student_id, p.date]; };
  assert.deepEqual(work('it', 'compiti di matematica di Sara per venerdì pagina 45 esercizi 3 e 4'), ['Matematica', 'Pagina 45 esercizi 3 e 4', 's', '2027-01-15']); assert.deepEqual(work('it', 'compiti per lunedì: leggere il capitolo 3 di storia'), ['Storia', 'Leggere il capitolo 3 di storia', '', '2027-01-18']); assert.deepEqual(work('it', 'Luca ha i compiti di inglese per domani'), ['Inglese', 'Compiti', 'l', '2027-01-12']);
  for (const [language, text, subject, title] of [['en', "Luca's maths homework for Friday page 45", 'Maths', 'Page 45'], ['es', 'deberes de lengua para el viernes página 12', 'Lengua', 'Página 12'], ['fr', 'devoirs de maths pour vendredi exercice 4', 'Maths', 'Exercice 4'], ['de', 'Hausaufgaben Mathe bis Freitag Seite 45', 'Mathematik', 'Seite 45'], ['pt', 'trabalhos de casa de matemática para sexta página 12', 'Matemática', 'Página 12']]) assert.deepEqual([...work(language, text).slice(0, 2), work(language, text)[3]], [subject, title, '2027-01-15'], text);
  assert.deepEqual(one('it', 'compito in classe di storia martedì').slice(0, 2), ['school', 'test'], 'un compito in classe è una verifica');
});
