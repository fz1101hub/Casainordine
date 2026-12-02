// Fascicolo per il CAF o il commercialista (scelta dell'utente del 1 dicembre 2026): le spese
// detraibili di un anno divise per tipo, con i totali, quelle da controllare, i documenti pronti per il
// 730 (lib/tax-calendar.mjs) e un file Excel con due fogli (riepilogo e voci).
import { itemWarnings, yearSummary } from './taxes.mjs';
import { taxChecklist } from './tax-calendar.mjs';
import { buildXlsx } from './xlsx-lite.mjs';

const byDate = (a, b) => String(a.paid_on || '').localeCompare(String(b.paid_on || '')) || String(a.description || '').localeCompare(String(b.description || ''));

export function cafDossier(items = [], year, settings = {}) {
  const mine = items.filter(i => Number(i.tax_year) === Number(year));
  const categories = yearSummary(mine, year).map(row => ({ ...row, items: mine.filter(i => i.category === row.category).sort(byDate) }));
  const toCheck = categories.flatMap(c => c.items).map(item => ({ item, warnings: itemWarnings(item) })).filter(x => x.warnings.length);
  return {
    year: Number(year), filingYear: Number(year) + 1, categories, toCheck,
    count: mine.length, total_cents: mine.reduce((s, i) => s + (Number(i.amount_cents) || 0), 0),
    docs: taxChecklist(settings, items, Number(year)),
  };
}

// t: traduzioni della sezione taxes; docName: id del documento → nome del file allegato.
export function cafWorkbookSheets(dossier, t, docName = () => '') {
  const euros = cents => Math.round(Number(cents) || 0) / 100;
  const h = key => ({ v: t(`taxes.caf.col.${key}`), s: 'bold' });
  const summary = [
    [{ v: t('taxes.caf.title', { filing: dossier.filingYear, year: dossier.year }), s: 'bold' }],
    [],
    [h('type'), h('count'), h('total'), h('check')],
    ...dossier.categories.map(c => [t(`taxes.category.${c.category}`), c.count, { v: euros(c.total_cents), s: 'money' }, c.warnings || null]),
    [{ v: t('taxes.total'), s: 'bold' }, { v: dossier.count, s: 'bold' }, { v: euros(dossier.total_cents), s: 'moneyBold' }, dossier.toCheck.length || null],
    [],
    [h('document'), h('ready'), h('recorded')],
    ...dossier.docs.map(d => [t(`taxes.cal.doc.${d.key}`), t(d.ready ? 'taxes.caf.yes' : 'taxes.caf.no'), d.counted ? d.count : null]),
  ];
  const itemsRows = [
    ['date', 'type', 'description', 'amount', 'payment', 'supplier', 'taxCode', 'document', 'check', 'notes'].map(h),
    ...dossier.categories.flatMap(c => c.items.map(i => [
      i.paid_on || '', t(`taxes.category.${i.category}`), i.description || '', { v: euros(i.amount_cents), s: 'money' },
      i.payment_method ? t(`taxes.payment.${i.payment_method}`) : '', i.supplier || '', i.supplier_tax_code || '',
      docName(i) || '', itemWarnings(i).map(w => t(`taxes.warning.${w}`)).join(' '), i.notes || '',
    ])),
  ];
  return [
    { name: t('taxes.caf.sheetSummary'), rows: summary, widths: [46, 10, 14, 16], freeze: false },
    { name: t('taxes.caf.sheetItems'), rows: itemsRows, widths: [12, 26, 40, 13, 22, 26, 20, 26, 40, 30] },
  ];
}

export const cafWorkbook = (dossier, t, docName) => buildXlsx(cafWorkbookSheets(dossier, t, docName));
