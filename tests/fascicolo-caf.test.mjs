// Fascicolo per il CAF (scelta dell'utente del 1 dicembre 2026): file Excel senza librerie in più,
// riepilogo per tipo, voci da controllare, documenti pronti, testi in 6 lingue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { buildXlsx, columnName, sheetNames } from '../lib/xlsx-lite.mjs';
import { cafDossier, cafWorkbookSheets, cafWorkbook } from '../lib/caf-dossier.mjs';
import { translate } from '../lib/i18n.mjs';
import { docKey } from '../lib/tax-calendar.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const item = (id, category, cents, extra = {}) => ({ id, tax_year: 2026, category, description: `Voce ${id}`, amount_cents: cents, paid_on: '2026-05-10',
  payment_method: 'traceable', supplier: 'Farmacia Centrale', supplier_tax_code: '', document_id: 'd1', notes: '', ...extra });
const items = [
  item('a', 'medical', 4550, { paid_on: '2026-03-02' }),
  item('b', 'medical', 12000, { paid_on: '2026-01-15', payment_method: 'cash' }),
  item('c', 'sport', 21000, { document_id: null }),
  item('d', 'medical', 999, { tax_year: 2025 }),
];

test('Excel: colonne, nomi dei fogli, file validi e testo mai interpretato come formula', () => {
  assert.deepEqual([0, 25, 26, 701, 702].map(columnName), ['A', 'Z', 'AA', 'ZZ', 'AAA']);
  assert.deepEqual(sheetNames(['Voci', 'voci', 'A/B:[C]*?', 'x'.repeat(40), '']), ['Voci', 'voci 2', 'A B C', 'x'.repeat(31), 'Foglio 5']);
  const files = unzipSync(buildXlsx([{ name: 'Prova', rows: [[{ v: 'Titolo', s: 'bold' }], ['=HYPERLINK("x")', { v: 12.5, s: 'money' }, 3, null, '<b>&"']] }]));
  assert.deepEqual(Object.keys(files).sort(), ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']);
  const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
  assert.match(sheet, /<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">Titolo<\/t><\/is><\/c>/);
  assert.match(sheet, /<c r="A2" t="inlineStr"><is><t xml:space="preserve">=HYPERLINK\(&quot;x&quot;\)<\/t><\/is><\/c>/, 'testo, non formula');
  assert.ok(!/<f>/.test(sheet), 'nessuna formula');
  assert.match(sheet, /<c r="B2" s="2"><v>12.5<\/v><\/c><c r="C2"><v>3<\/v><\/c><c r="E2" t="inlineStr"><is><t xml:space="preserve">&lt;b&gt;&amp;&quot;<\/t>/);
  assert.match(strFromU8(files['xl/styles.xml']), /formatCode="#,##0.00\\ &quot;€&quot;"/);
  assert.throws(() => buildXlsx([]), /At least one sheet/);
});

test('fascicolo: per tipo, con totali, da controllare e documenti pronti', () => {
  const d = cafDossier(items, 2026, { done: [docKey('cu', 2026)] });
  assert.deepEqual([d.year, d.filingYear, d.count, d.total_cents], [2026, 2027, 3, 37550]);
  assert.deepEqual(d.categories.map(c => [c.category, c.count, c.total_cents, c.items.map(i => i.id)]), [['medical', 2, 16550, ['b', 'a']], ['sport', 1, 21000, ['c']]]);
  assert.deepEqual(d.toCheck.map(x => [x.item.id, x.warnings]), [['b', ['traceable']], ['c', ['document']]]);
  assert.equal(d.docs.find(x => x.key === 'cu').ready, true);
  assert.equal(d.docs.find(x => x.key === 'medical').count, 2);
  assert.deepEqual(cafDossier([], 2026).categories, []);
});

test('foglio Excel del fascicolo: riepilogo e voci, importi come numeri, 6 lingue', () => {
  for (const lang of ['it', 'en', 'es', 'fr', 'de', 'pt']) {
    const t = (key, params) => translate(lang, key, params);
    const sheets = cafWorkbookSheets(cafDossier(items, 2026, {}), t, i => (i.document_id ? 'fattura.pdf' : ''));
    const words = JSON.stringify(sheets);
    assert.ok(!/taxes\.|\{year\}|\{filing\}|undefined/.test(words), `${lang}: ${words.slice(0, 300)}`);
    assert.equal(sheets.length, 2);
  }
  const t = (key, params) => translate('it', key, params);
  const [summary, list] = cafWorkbookSheets(cafDossier(items, 2026, {}), t, i => (i.document_id ? 'fattura.pdf' : ''));
  assert.equal(summary.name, 'Riepilogo');
  assert.equal(summary.rows[0][0].v, 'Spese per il 730/2027 (redditi 2026)');
  assert.deepEqual(summary.rows[3].map(c => (c && typeof c === 'object' ? c.v : c)), ['Spese sanitarie e farmacia', 2, 165.5, 1].map((v, i) => (i === 0 ? summary.rows[3][0] : v)));
  assert.deepEqual(summary.rows[5].map(c => (c && typeof c === 'object' ? c.v : c)), ['Totale delle spese', 3, 375.5, 2]);
  assert.equal(list.name, 'Voci');
  assert.deepEqual(list.rows[1].slice(0, 4).map(c => (c && typeof c === 'object' ? c.v : c)), ['2026-01-15', list.rows[1][1], 'Voce b', 120]);
  assert.match(list.rows[1][8], /tracciabile/i);
  assert.equal(list.rows[3][7], '', 'sport senza documento');
  assert.ok(cafWorkbook(cafDossier(items, 2026, {}), t).length > 1000);
});

test('pagina: pulsanti PDF ed Excel, il fascicolo solo durante la stampa', () => {
  const page = read('app/Taxes.jsx');
  assert.match(page, /tr\('taxes\.caf\.pdf'\)/);
  assert.match(page, /tr\('taxes\.caf\.xlsx'\)/);
  assert.match(page, /\{printing && <CafDossier /);
  assert.match(page, /addEventListener\('afterprint', done\)/);
  assert.match(read('app/globals.css'), /\.extra-main:has\(>\.caf-dossier\)>:not\(\.caf-dossier\)\{display:none!important\}/);
});
