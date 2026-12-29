import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MANY_LIMITS, parseMany } from '../lib/quick-many.mjs';
import { speechProblem, joinHeard } from '../lib/speech.mjs';

const many = (text, language = 'it', more = {}) => parseMany(text, { today: '2027-01-05', language, home: true, ...more })
  .map(p => `${p.type} ${p.type === 'shopping' ? p.items.map(i => (i.quantity === '1' ? '' : i.quantity + ' ') + i.title).join('+') : p.type === 'note' ? p.body : p.title}${p.date ? ' ' + p.date.slice(5) : ''}${p.time ? ' ' + p.time : ''}${p.amount ? ' €' + p.amount : ''}`);

test('più cose in una frase, nelle sei lingue: spesa, visita e bolletta', () => {
  for (const [language, text, doctor, bill] of [
    ['it', 'latte e pane, dentista martedì alle 9, bolletta della luce 45 euro il 10', 'Dentista', 'Bolletta della luce'], ['en', 'milk and bread, dentist Tuesday at 9, electricity bill 45 euros on the 10th', 'Dentist', 'Electricity bill'],
    ['es', 'leche y pan, dentista el martes a las 9, factura de la luz 45 euros el 10', 'Dentista', 'Factura de la luz'], ['fr', 'lait et pain, dentiste mardi à 9h, facture électricité 45 euros le 10', 'Dentiste', 'Facture électricité'],
    ['de', 'Milch und Brot, Zahnarzt Dienstag um 9 Uhr, Stromrechnung 45 Euro am 10.', 'Zahnarzt', 'Stromrechnung'], ['pt', 'leite e pão, dentista terça às 9h, fatura da luz 45 euros no dia 10', 'Dentista', 'Fatura da luz']]) {
    const [shop, visit, pay, ...more] = many(text, language);
    assert.match(shop, /^shopping \S+\+\S+$/, language); assert.equal(visit, `event ${doctor} 01-12 09:00`); assert.equal(pay, `bill ${bill} 01-10 €45`); assert.equal(more.length, 0);
  }
});

test('nel dubbio non si divide', () => {
  assert.deepEqual(many('cena con Marco e Lucia sabato alle 20'), ['event Cena con Marco e Lucia 01-09 20:00']);
  assert.deepEqual(many('cena con Anna, Marco e Lucia sabato alle 20'), ['event Cena con Anna, Marco e Lucia 01-09 20:00']);
  assert.deepEqual(many('dinner with Anna and Mark on Saturday at 8pm', 'en'), ['event Dinner with Anna and Mark 01-09 20:00']);
  assert.deepEqual(many('comprare pane e latte domani'), ['shopping Pane+Latte 01-06']);
  assert.deepEqual(many('bacheca: domani niente acqua, fate scorta'), ['note Domani niente acqua, fate scorta']);
  assert.equal(many('pagare 1.200,50 euro al dott. Rossi il 15.04').length, 1);
});

test('«poi», le pause e la spesa detta a pezzi', () => {
  assert.deepEqual(many('chiamare la nonna e poi dentista martedì alle 9'), ['task Chiamare la nonna', 'event Dentista 01-12 09:00']);
  assert.deepEqual(many('latte\npane\n2 chili di mele\ndentista\nmartedì alle 9'), ['shopping Latte+Pane+2 chili Mele', 'event Dentista 01-12 09:00']);
  assert.deepEqual(many('bolletta del gas\n97 euro e 80\nil 15'), ['bill Bolletta del gas 01-15 €97.8']);
  assert.deepEqual(many('uova, chiamare il tecnico domani, pane'), ['shopping Uova+Pane', 'task Chiamare il tecnico 01-06']);
  assert.deepEqual(many('latte\nlatte'), ['shopping Latte']);
});

test('una cosa sola resta una; vuoto niente; al massimo venti', () => {
  assert.deepEqual(many('latte'), ['shopping Latte']); assert.deepEqual(many(''), []); assert.deepEqual(many(' . , '), []);
  assert.equal(many(Array.from({ length: 40 }, (_, i) => `chiamare la persona ${String.fromCharCode(97 + i % 26)}${i}`).join('\n')).length, MANY_LIMITS.entries);
  assert.deepEqual(many('latte e pane, dentista martedì alle 9', 'it', { home: false }).length, 2);
});

test('la voce: ogni pausa va a capo; gli errori del browser diventano parole; permesso solo per l\'app', () => {
  assert.equal(joinHeard('', ' latte e pane '), 'latte e pane'); assert.equal(joinHeard('latte', 'dentista martedì'), 'latte\ndentista martedì'); assert.equal(joinHeard('latte', '  '), 'latte');
  assert.equal(joinHeard('x'.repeat(1195), 'dentista').length <= MANY_LIMITS.text, true);
  assert.equal(speechProblem('not-allowed'), 'quick.voice.denied'); assert.equal(speechProblem('service-not-allowed'), 'quick.voice.denied'); assert.equal(speechProblem('network'), 'quick.voice.network'); assert.equal(speechProblem('audio-capture'), 'quick.voice.noMic'); assert.equal(speechProblem('no-speech'), null); assert.equal(speechProblem('aborted'), null); assert.equal(speechProblem('boh'), 'quick.voice.failed');
  assert.match(readFileSync(new URL('../next.config.mjs', import.meta.url), 'utf8'), /microphone=\(self\)/);
});
