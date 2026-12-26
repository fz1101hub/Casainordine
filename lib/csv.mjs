import { normalizeDate, parseMoney, todayRome } from './dates.mjs';
import { appError } from './friendly-error.mjs';

// Ogni riga ricorda la riga del file da cui viene (row.line, da 1): con righe vuote in mezzo l'errore
// indicava la riga sbagliata.
function parseRows(text, delimiter) {
  const rows = []; let row = [], field = '', quoted = false, line = 1, start = 1;
  const close = () => { row.push(field); if (row.some(v => v.trim())) { row.line = start; rows.push(row); } row = []; field = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (c === delimiter && !quoted) {
      row.push(field); field = '';
    } else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      close(); line++; start = line;
    } else { if (c === '\n') line++; field += c; }
  }
  if (quoted) throw appError('csv.unclosedQuote');
  close();
  return rows;
}

// Nomi delle colonne riconosciuti nelle 6 lingue dell'app (il modello scaricabile usa quelli della lingua scelta).
const alias = {
  title: ['titolo', 'descrizione', 'voce', 'title', 'description', 'descripción', 'título', 'concepto', 'titre', 'libellé', 'beschreibung', 'titel', 'bezeichnung', 'descrição'],
  supplier: ['fornitore', 'gestore', 'supplier', 'proveedor', 'fournisseur', 'anbieter', 'lieferant', 'fornecedor'],
  amount: ['importo', 'totale', 'amount', 'euro', 'importe', 'total', 'montant', 'betrag', 'valor', 'montante'],
  due_date: ['scadenza', 'data scadenza', 'data_scadenza', 'due_date', 'vencimiento', 'fecha de vencimiento', 'échéance', 'date d’échéance', "date d'échéance", 'fälligkeit', 'fällig am', 'fälligkeitsdatum', 'vencimento', 'data de vencimento'],
  category: ['categoria', 'tipo', 'category', 'categoría', 'catégorie', 'kategorie'],
  paid_on: ['pagata il', 'pagato il', 'data pagamento', 'data di pagamento', 'paid on', 'payment date', 'paid at', 'pagada el', 'fecha de pago', 'payée le', 'date de paiement', 'bezahlt am', 'zahlungsdatum', 'paga em', 'data de pagamento'],
  status: ['stato', 'pagato', 'status', 'estado', 'statut']
};
const PAID = ['sì', 'si', 'true', '1', 'pagato', 'pagata', 'paid', 'yes', 'pagado', 'pagada', 'payé', 'payée', 'oui', 'bezahlt', 'ja', 'pago', 'paga', 'sim'];
function norm(x) { return x.toLowerCase().trim().replace(/^\uFEFF/, '').replace(/[_-]+/g,' ').replace(/\s+/g,' '); }
// errors: {key, params} del dizionario; title vuoto se manca (lo propone chi importa, nella sua lingua).
export function parseBillsCsv(text) {
  const first = text.split(/\r?\n/, 1)[0] || '';
  const delimiter = (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length ? ';' : ',';
  const rows = parseRows(text, delimiter);
  if (rows.length < 2) throw appError('csv.empty');
  const headers = rows.shift().map(norm);
  // Aliases go through the same normalization as headers: "due_date" and "Due-Date" both become "due date".
  const idx = Object.fromEntries(Object.entries(alias).map(([key, options]) => [key, headers.findIndex(h => options.map(norm).includes(h))]));
  if (idx.amount < 0 || idx.due_date < 0) throw appError('csv.columnsRequired');
  const bills = [], errors = [];
  rows.forEach((row, i) => {
    const get = key => idx[key] < 0 ? '' : String(row[idx[key]] || '').trim();
    const amount = parseMoney(get('amount')), due_date = normalizeDate(get('due_date'));
    if (!Number.isFinite(amount) || amount <= 0 || !due_date) { errors.push({ key: 'csv.rowInvalid', params: { row: row.line || i + 2 } }); return; }
    // La data del pagamento, se c'è la colonna; altrimenti per una bolletta già pagata vale la scadenza. Prima
    // valeva il momento dell'importazione: anni di storico finivano tutti nell'anno in corso, anche per il 730.
    const status = norm(get('status')), today = todayRome(), said = normalizeDate(get('paid_on')), paidOn = said && said <= today ? said : PAID.includes(status) ? (due_date <= today ? due_date : today) : null;
    bills.push({ title: get('title'),
      supplier: get('supplier'), category: get('category') || 'Altro',
      amount, due_date, paid_at: paidOn ? `${paidOn}T12:00:00.000Z` : null,
      is_estimate: false, source: 'csv' });
  });
  return { bills, errors };
}
