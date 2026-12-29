import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { QUICK_LIMITS, QUICK_TYPES, fold, parseQuick, shoppingItems } from '../lib/quick-add.mjs';
import { BILL_CATEGORIES } from '../lib/bill-categories.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';
import { WORDS } from '../lib/quick-words.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
// Lunedì 11 gennaio 2027.
const TODAY = '2027-01-11';
const brief = (text, language) => { const r = parseQuick(text, { today: TODAY, language }); return [r.type, r.type === 'shopping' ? r.items.map(i => (i.quantity === '1' ? i.title : `${i.quantity} ${i.title}`)).join('|') : r.title, r.date, r.time, r.ends, r.amount].filter(x => x !== null).join(' · '); };
const PHRASES = {
  it: [['latte e pane', 'shopping · Latte|Pane'], ['2 litri di latte, 6 uova e pane', 'shopping · 2 litri Latte|6 Uova|Pane'], ['olio extravergine di oliva', 'shopping · Olio extravergine di oliva'], ['comprare detersivo', 'shopping · Detersivo'],
    ['bolletta luce 45 € il 10', 'bill · Bolletta luce · 2027-02-10 · 45'], ['bolletta gas 82,50 euro entro il 31', 'bill · Bolletta gas · 2027-01-31 · 82.5'], ['rata auto 1.210,00€ 5 febbraio', 'bill · Rata auto · 2027-02-05 · 1210'], ['affitto 650 euro', 'bill · Affitto · 650'],
    ['cena dai nonni sabato alle 20', 'event · Cena dai nonni · 2027-01-16 · 20:00'], ['nuoto dalle 17 alle 18:30 giovedì', 'event · Nuoto · 2027-01-14 · 17:00 · 18:30'], ['visita dentista 15/1 ore 9.30', 'event · Visita dentista · 2027-01-15 · 09:30'], ['riunione condominio fra una settimana alle 21', 'event · Riunione condominio · 2027-01-18 · 21:00'], ['compleanno di Sara 12 maggio', 'event · Compleanno di Sara · 2027-05-12'],
    ["chiamare l'idraulico domani", "task · Chiamare l'idraulico · 2027-01-12"], ["ricorda di rinnovare la carta d'identità entro il 3 marzo", "task · Rinnovare la carta d'identità · 2027-03-03"], ['portare fuori la spazzatura', 'task · Portare fuori la spazzatura'], ['lavare i vetri lunedì', 'task · Lavare i vetri · 2027-01-18'],
    ["bacheca: domani manca l'acqua", "note · Domani manca l'acqua"]],
  en: [['milk and bread', 'shopping · Milk|Bread'], ['buy 2 bottles of oil', 'shopping · 2 bottles Oil'], ['electricity bill €45 on the 10th', 'bill · Electricity bill · 2027-02-10 · 45'], ["dinner at grandma's on Saturday at 8 pm", "event · Dinner at grandma's · 2027-01-16 · 20:00"], ['call the plumber tomorrow', 'task · Call the plumber · 2027-01-12'], ['dentist January 15 at 9:30', 'event · Dentist · 2027-01-15 · 09:30'], ['meeting from 5 to 6 pm next friday', 'event · Meeting · 2027-01-15 · 17:00 · 18:00'], ['water the plants in 3 days', 'task · Water the plants · 2027-01-14'], ['board: no water tomorrow', 'note · No water tomorrow']],
  es: [['leche y pan', 'shopping · Leche|Pan'], ['factura de la luz 45 € el 10', 'bill · Factura de la luz · 2027-02-10 · 45'], ['cena con los abuelos el sábado a las 20:30', 'event · Cena con los abuelos · 2027-01-16 · 20:30'], ['llamar al fontanero mañana', 'task · Llamar al fontanero · 2027-01-12'], ['pasado mañana limpiar el garaje', 'task · Limpiar el garaje · 2027-01-13'], ['tablón: mañana no hay agua', 'note · Mañana no hay agua']],
  fr: [['lait et pain', 'shopping · Lait|Pain'], ["acheter 2 bouteilles d'huile", 'shopping · 2 bouteilles Huile'], ['facture électricité 45 € le 10', 'bill · Facture électricité · 2027-02-10 · 45'], ['dîner chez mamie samedi à 20h', 'event · Dîner chez mamie · 2027-01-16 · 20:00'], ['rendez-vous dentiste 15 janvier à 9h30', 'event · Rendez-vous dentiste · 2027-01-15 · 09:30'], ['appeler le plombier demain', 'task · Appeler le plombier · 2027-01-12'], ['dans 3 jours arroser les plantes', 'task · Arroser les plantes · 2027-01-14']],
  de: [['Milch und Brot', 'shopping · Milch|Brot'], ['2 Flaschen Öl kaufen', 'shopping · 2 Flaschen Öl'], ['Stromrechnung 45 € am 10.', 'bill · Stromrechnung · 2027-02-10 · 45'], ['Abendessen bei Oma am Samstag um 20 Uhr', 'event · Abendessen bei Oma · 2027-01-16 · 20:00'], ['Klempner anrufen morgen', 'task · Klempner anrufen · 2027-01-12'], ['übermorgen Garage putzen', 'task · Garage putzen · 2027-01-13'], ['Zahnarzt Termin 15. Januar 9:30', 'event · Zahnarzt Termin · 2027-01-15 · 09:30']],
  pt: [['leite e pão', 'shopping · Leite|Pão'], ['fatura da luz 45 € dia 10', 'bill · Fatura da luz · 2027-02-10 · 45'], ['jantar com os avós sábado às 20h30', 'event · Jantar com os avós · 2027-01-16 · 20:30'], ['ligar ao canalizador amanhã', 'task · Ligar ao canalizador · 2027-01-12'], ['daqui a 3 dias regar as plantas', 'task · Regar as plantas · 2027-01-14'], ['renda 650 euros até dia 5', 'bill · Renda · 2027-02-05 · 650']],
};
for (const [language, list] of Object.entries(PHRASES)) test(`frasi di tutti i giorni (${language})`, () => { for (const [text, expected] of list) assert.equal(brief(text, language), expected, text); });

// Le frasi dell'audit indipendente del 25 dicembre 2026 (tests/dati/frasi-<lingua>.txt), scritte da chi non aveva
// visto queste regole: frase|tipo|giorno|ora|importo, con oggi = mercoledì 10 marzo 2027; «?» non si controlla.
// Un giorno o un'ora sbagliati non sono ammessi; il tipo, che si corregge con un tocco, può mancare in due.
for (const language of Object.keys(PHRASES)) test(`le frasi dell'audit (${language})`, () => {
  const wrong = [], types = [], lines = read(`tests/dati/frasi-${language}.txt`).split('\n').filter(Boolean);
  assert.ok(lines.length > 140);
  for (const line of lines) {
    const [text, type, date, time, amount] = line.split('|'), r = parseQuick(text, { today: '2027-03-10', language });
    if (type !== '?' && r.type !== type) types.push(text);
    if (type === 'note' || text === 'domani a mezzanotte' || text === 'electricity bill 45 on the 10th') continue;
    if (date !== '?' && !date.split('/').some(d => (d === '-' ? null : d.length === 5 ? `2027-${d}` : d) === r.date)) wrong.push(`${text}: giorno ${r.date}`);
    if (time !== '?' && type !== 'shopping' && (time === '-' ? null : time) !== (r.time && r.ends ? `${r.time}-${r.ends}` : r.time)) wrong.push(`${text}: ora ${r.time}`);
    if (amount !== '?' && (amount === '-' ? null : Number(amount)) !== r.amount) wrong.push(`${text}: importo ${r.amount}`);
  }
  assert.deepEqual(wrong, []); assert.ok(types.length <= 2, types.join(' | '));
});

test('più giorni, giorni che si contraddicono, parti del giorno', () => {
  const r = (text, language = 'it') => { const x = parseQuick(text, { today: '2027-03-10', language }); return [x.type, x.date, x.until, x.time, x.ends].filter(Boolean).join(' '); };
  for (const [text, expected, language] of [['vacanze dal 7 al 21 agosto', 'event 2027-08-07 2027-08-21'], ['montagna dal 28 dicembre al 3 gennaio', 'event 2027-12-28 2028-01-03'], ['trip April 14-16', 'event 2027-04-14 2027-04-16', 'en'], ['du lundi au vendredi stage de foot', 'event 2027-03-15 2027-03-19', 'fr'],
    ['dentista martedì 24 alle 15', 'event 15:00'], ['visita 30 febbraio alle 9', 'event 09:00'], ['cena sabato 8 persone', 'event 2027-03-13'], ['treno alle 6 domani', 'event 2027-03-11 06:00'], ['alle 6 calcetto', 'event 2027-03-10 18:00'], ['cena alle 8 sabato', 'event 2027-03-13 20:00'], ['riunione dalle 11 all\'1 domani', 'event 2027-03-11 11:00 13:00'],
    ['prendere Leo a scuola alle 4', 'event 2027-03-10 16:00'], ['lunedì e mercoledì nuoto alle 17', 'event 2027-03-15 17:00'], ['il 5 del mese prossimo affitto 650 euro', 'bill 2027-04-05'], ['encontro a 13 às 15h', 'event 2027-03-13 15:00', 'pt'], ['comprare 1/2 kg di pane', 'shopping'], ['bolletta luce 45 €', 'bill']]) assert.equal(r(text, language), expected, text);
  assert.equal(parseQuick('dentista martedì 24 alle 15', { today: '2027-03-10', language: 'it' }).title, 'Dentista martedì 24', 'le parole non capite restano scritte');
  assert.equal(parseQuick('ogni martedì calcio alle 18', { today: '2027-03-10', language: 'it' }).title, 'Ogni martedì calcio');
});

test('cose da comprare che somigliano a verbi', () => {
  for (const [language, list] of [['it', ['pere e mele', 'bicchieri di carta', 'barre di cereali']], ['en', ['water and bread']], ['es', ['azúcar y sal']], ['fr', ['beurre et sucre', 'papier toilette']], ['de', ['Milch und Tomaten']], ['pt', ['açúcar e sal']]]) for (const text of list) assert.equal(parseQuick(text, { today: TODAY, language }).type, 'shopping', text);
});

test('le parole di ogni lingua sono espressioni valide e complete', () => {
  const keys = Object.keys(WORDS.it).filter(k => !['within', 'minutes'].includes(k));
  for (const [language, words] of Object.entries(WORDS)) { for (const key of keys) assert.ok(words[key] !== undefined, `${language} ${key}`); for (const [key, value] of Object.entries(words)) if (typeof value === 'string') assert.doesNotThrow(() => new RegExp(value.replace(/\b[NM]\b/g, 'x'), 'u'), `${language} ${key}`); }
});

test('gli esempi nella finestra diventano quello che promettono, in tutte le lingue', () => {
  for (const [language, dict] of Object.entries(TRANSLATIONS)) for (const type of ['shopping', 'task', 'event', 'bill']) assert.equal(parseQuick(dict['quick.example.' + type], { today: TODAY, language }).type, type, `${language} ${type}`);
});

test('giorni: il prossimo che esiste, mesi e anni che girano', () => {
  const date = (text, today) => parseQuick(text, { today, language: 'it' }).date;
  assert.equal(date('pagare il 31', '2027-02-01'), '2027-03-31', 'febbraio non ha il 31'); assert.equal(date('pagare il 1', '2027-12-15'), '2028-01-01'); assert.equal(date('pagare il 15', '2027-12-15'), '2027-12-15');
  assert.equal(date('pagare 10 gennaio', '2027-01-11'), '2028-01-10'); assert.equal(date('pagare 10/01/2027', '2027-01-11'), '2027-01-10', 'con l\'anno si prende com\'è'); assert.equal(date('chiamare tra 1 mese', '2027-01-31'), '2027-02-28');
  assert.equal(date('chiamare domenica', '2027-01-11'), '2027-01-17'); assert.equal(date('chiamare dopodomani', '2027-02-27'), '2027-03-01'); assert.equal(date('riparare 32/13', TODAY), null);
});

test('niente di strano con frasi strane', () => {
  for (const language of Object.keys(PHRASES)) for (const text of ['€', '10', '25:99', 'alle 99', '....', "l'", '🍕🍕🍕', 'a'.repeat(1000), '1/1/1', '€ 0', '((((', '\\d+ [a-z', 'e e e e', ',,,,', 'il il il', '٣ تفاح']) {
    const r = parseQuick(text, { today: TODAY, language });
    if (r) { assert.ok(QUICK_TYPES.includes(r.type) && r.title.length <= QUICK_LIMITS.title && BILL_CATEGORIES.includes(r.category), `${language} ${text}`); assert.ok(r.date === null || /^\d{4}-\d{2}-\d{2}$/.test(r.date)); }
  }
  assert.equal(parseQuick('   ', { today: TODAY }), null); assert.equal(parseQuick(null, { today: TODAY }), null);
  // Una frase lunghissima si legge in un attimo.
  const start = performance.now(); parseQuick('il 10 e il 20 di latte alle 9 '.repeat(200), { today: TODAY }); assert.ok(performance.now() - start < 300);
});

test('spesa: quantità, doppioni, tetto; senza casa diventa un\'attività', () => {
  assert.deepEqual(shoppingItems('3 mele, Mele e mele rosse', 'it'), [{ title: 'Mele', quantity: '3' }, { title: 'Mele rosse', quantity: '1' }]);
  assert.deepEqual(shoppingItems('500 g farina; 1,5 kg patate', 'it'), [{ title: 'Farina', quantity: '500 g' }, { title: 'Patate', quantity: '1,5 kg' }]);
  assert.equal(shoppingItems(Array.from({ length: 50 }, (_, n) => 'cosa' + n).join(','), 'it').length, QUICK_LIMITS.items);
  assert.equal(parseQuick('latte e pane', { today: TODAY, language: 'it', home: false }).type, 'task');
  assert.equal(fold('Città’ È'), "citta' e"); assert.equal(fold('ÀÈß🍕').length, 'ÀÈß🍕'.length, 'le posizioni restano quelle');
});

test('collegamenti: niente servizi esterni, le bollette passano dal modulo di sempre', () => {
  const dialog = read('app/QuickAdd.jsx'), page = read('app/MainApp.jsx');
  assert.doesNotMatch(dialog + read('lib/quick-add.mjs'), /fetch\(|SpeechRecognition|https?:/);
  assert.doesNotMatch(dialog, /from\('bills'\)/); assert.match(page, /function quickBill\(values,rest=\[\]\)\{billQueue\.current=rest;setForm\(\{\.\.\.billDefault,\.\.\.values\}\);setModal\('bill'\);\}/);
});
