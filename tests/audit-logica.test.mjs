// Audit indipendente del 1° dicembre 2026: i difetti di logica trovati, uno per prova. Ogni prova
// fallisce con il codice di prima.
import test from 'node:test';
import assert from 'node:assert/strict';
import { processTaxAlerts, taxAlertCopy } from '../lib/tax-alerts.mjs';
import { TAX_DEADLINES, deadlineDate } from '../lib/tax-calendar.mjs';
import { summaryHorizon, upcomingSummaryBills } from '../lib/summary-schedule.mjs';
import { billSummaryCopy } from '../lib/notification-summary.mjs';
import { normalizeDate, nextRecurringDue } from '../lib/dates.mjs';
import { firstRecurringFrom } from '../lib/reminder-window.mjs';
import { taxCandidates } from '../lib/taxes.mjs';
import { suggestedRenewal } from '../lib/family-documents.mjs';
import { receiptFields, purchaseFields } from '../lib/capture.mjs';
import { parseBankStatement, billPaymentsFromBank } from '../lib/bank-csv.mjs';
import { parseBillsCsv } from '../lib/csv.mjs';
import { serializeCsv } from '../lib/home-insights.mjs';

// Database finto minimo per il lavoro degli avvisi fiscali.
function memoryAdmin(tables) {
  return { from(name) {
    const f = [];
    const b = { select() { return b; }, order() { return b; }, is(c, v) { f.push(r => (r[c] ?? null) === v); return b; },
      gte(c, v) { f.push(r => r[c] >= v); return b; }, lte(c, v) { f.push(r => r[c] <= v); return b; }, in(c, vs) { f.push(r => vs.includes(r[c])); return b; },
      eq(c, v) { f.push(r => r[c] === v); return b; }, range(a, z) { return b.then(r => ({ data: r.data.slice(a, z + 1), error: null })); },
      upsert(rows) { const list = [].concat(rows); (tables[name] ||= []).push(...list); return { select: () => Promise.resolve({ data: list, error: null }) }; },
      then(ok, ko) { return Promise.resolve({ data: (tables[name] || []).filter(r => f.every(fn => fn(r))), error: null }).then(ok, ko); } };
    return b;
  } };
}

test('scadenze fiscali dello stesso giorno: un avviso con tutte e due, nessuna persa', async () => {
  const settings = { id: 't1', user_id: 'anna', home_id: null, groups: ['redditi', 'isee'], remind_days: 14, done: [] };
  const tables = { tax_calendar_settings: [settings], user_alerts: [], home_members: [], user_language_preferences: [] };
  const counts = { errors: [] };
  await processTaxAlerts(memoryAdmin(tables), '2026-06-20', counts);
  assert.deepEqual(counts.errors, []);
  assert.equal(tables.user_alerts.length, 1);
  const [alert] = tables.user_alerts;
  assert.equal(alert.event_date, '2026-06-30');
  assert.match(alert.title, /^2 scadenze fiscali: /);
  assert.match(alert.title, /ISEE/);
  assert.match(alert.title, /Redditi|redditi/);
  const single = taxAlertCopy({ key: 'isee', year: 2026, date: '2026-02-28', days: 3 }, 'en');
  assert.match(single.title, /^Tax deadline: /);
});

test('ISEE entro fine febbraio: il 29 negli anni bisestili', () => {
  const isee = TAX_DEADLINES.find(d => d.key === 'isee');
  assert.equal(deadlineDate(isee, 2028), '2028-02-29');
  assert.equal(deadlineDate(isee, 2027), '2027-02-28');
});

test('riepilogo: arriva fino al prossimo riepilogo, non solo a fine mese', () => {
  assert.equal(summaryHorizon({ summary_frequency: 'weekly' }, '2026-12-28'), '2027-01-03');
  assert.equal(summaryHorizon({ summary_frequency: 'weekly' }, '2026-12-07'), '2026-12-31', 'a inizio mese resta fine mese');
  assert.equal(summaryHorizon({ summary_frequency: 'biweekly' }, '2026-12-21'), '2027-01-03');
  assert.equal(summaryHorizon({ summary_frequency: 'monthly', summary_month_day: 15 }, '2026-12-15'), '2027-01-14');
  assert.equal(summaryHorizon({ summary_frequency: 'monthly', summary_month_day: 1 }, '2026-12-01'), '2026-12-31');
  assert.equal(summaryHorizon({ summary_frequency: 'daily' }, '2026-12-28'), '2026-12-31');
  const bills = [{ id: 'a', due_date: '2026-12-31', amount: 10 }, { id: 'b', due_date: '2027-01-02', amount: 20 }, { id: 'c', due_date: '2027-01-05', amount: 5 }];
  const until = summaryHorizon({ summary_frequency: 'weekly' }, '2026-12-28');
  assert.deepEqual(upcomingSummaryBills(bills, '2026-12-28', until).map(b => b.id), ['a', 'b']);
  assert.deepEqual(upcomingSummaryBills(bills, '2026-12-28').map(b => b.id), ['a'], 'senza orizzonte: fine mese come prima');
  assert.match(billSummaryCopy({ today: '2026-12-28', bills, until }).heading, /^Scadenze da oggi al 3 gen\S* 2027$/);
  assert.equal(billSummaryCopy({ today: '2026-12-07', bills, until: '2026-12-31' }).heading, 'Scadenze da oggi a fine mese');
});

test('utenza con un anno sbagliato (0026): nessuna stima nel passato', () => {
  assert.equal(normalizeDate('0026-12-05'), null, 'anno a due cifre nel campo data');
  assert.equal(normalizeDate('2026-12-05'), '2026-12-05');
  assert.equal(nextRecurringDue('0026-12-05', 'monthly', 5), '0027-01-05', 'non 1927');
  assert.equal(firstRecurringFrom('1926-11-05', '2026-12-01', 'monthly', 5), '2026-12-05');
  assert.equal(firstRecurringFrom('0026-12-05', '2026-12-01', 'monthly', 5), '2026-12-05');
  assert.equal(firstRecurringFrom('2026-01-01', '2026-12-01', 'monthly', null, 3), null, 'ancora nel passato: nessuna data');
});

test('spese detraibili: una bolletta pagata a mezzanotte e mezza del 1° gennaio è dell\'anno nuovo', () => {
  const bills = [{ id: 'b1', title: 'Luce', supplier: 'Enel', amount: 50, paid_at: '2025-12-31T23:30:00Z' }];
  assert.deepEqual(taxCandidates({ bills }, 2026).map(c => c.paid_on), ['2026-01-01']);
  assert.equal(taxCandidates({ bills }, 2025).length, 0);
});

test('certificato sportivo in scadenza il 29 febbraio: rinnovo il 28 febbraio dell\'anno dopo', () => {
  assert.equal(suggestedRenewal({ kind: 'sport_certificate', expires_on: '2028-02-29' }, '2027-06-01'), '2029-02-28');
  assert.equal(suggestedRenewal({ kind: 'sport_certificate', expires_on: '2027-05-10' }, '2027-01-01'), '2028-05-10');
});

test('scontrini e ricevute con l\'anno a due cifre', () => {
  assert.equal(receiptFields('Pagamento eseguito 15/03/26 importo 84,50 EUR').paid_on, '2026-03-15');
  const purchase = purchaseFields('Scontrino\nDocumento commerciale\nLavatrice X1\nTotale 399,00\n12.11.25');
  assert.equal(purchase.purchased_on, '2025-11-12');
  assert.equal(purchase.warranty_until, '2027-11-12');
});

test('estratto conto: due movimenti identici nello stesso giorno sono due', () => {
  const text = 'Data;Descrizione;Importo\n05/11/2026;Addebito SDD Enel Energia luce;-20,00\n05/11/2026;Addebito SDD Enel Energia luce;-20,00\n';
  const statement = parseBankStatement(text);
  assert.ok(statement, 'estratto riconosciuto');
  const plan = billPaymentsFromBank(statement, []);
  assert.equal(plan.added.length, 2);
  const [first, second] = plan.added.map(b => b.external_id);
  assert.match(first, /^bank:2026-11-05:[0-9a-f]{8}$/, 'il primo come prima');
  assert.equal(second, `${first}:2`);
  const again = billPaymentsFromBank(statement, plan.added);
  assert.equal(again.added.length, 0, 'lo stesso file di nuovo: niente doppioni');
});

test('CSV con righe vuote: l\'errore indica la riga vera del file', () => {
  const { errors } = parseBillsCsv('Titolo;Importo;Scadenza\n\nLuce;10;01/12/2026\n\nGas;abc;01/12/2026\n"Acqua\nnota";x;01/12/2026\n');
  assert.deepEqual(errors.map(e => e.params.row), [5, 6]);
});

test('CSV delle bollette: importi con la virgola, come il file delle spese detraibili', () => {
  const csv = serializeCsv([{ title: 'Luce', amount: 84.5, kwh: 120.25 }], [{ key: 'title', label: 'Voce' }, { key: 'amount', label: 'Importo', decimals: 2 }, { key: 'kwh', label: 'Consumo', decimals: null }]);
  assert.equal(csv.split('\r\n')[1], '"Luce";"84,50";"120,25"');
});
