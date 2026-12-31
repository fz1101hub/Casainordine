// Lettere pronte (scelta dell'utente del 31 dicembre 2026, giro 36; migrate_v136): disdette, reclami e richieste già scritte con i dati della
// casa. Il testo della lettera è sempre in italiano, perché la legge e chi la riceve sono italiani; l'app intorno è nella lingua di chi legge.
// Regole controllate il 31 dicembre 2026:
// - acquisti a distanza: 14 giorni per il recesso e 14 per il rimborso (Codice del consumo, artt. 52-57);
// - garanzia legale: difetti che si vedono entro due anni, da far valere entro 26 mesi, verso il venditore (artt. 128 e seguenti);
// - luce e gas: risposta scritta ai reclami entro 30 giorni (TIQV di ARERA, dal 1° gennaio 2026); telefono e internet: entro 45 giorni, e
//   preavviso di disdetta non oltre 30 giorni (decreto-legge 7/2007, art. 1, comma 3);
// - affitto: l'inquilino recede per gravi motivi con sei mesi di preavviso (legge 431/1998, art. 3, comma 6);
// - voli: regolamento (CE) 261/2004; il nuovo regolamento (UE) 2026/2202 vale per i voli dal 23 ottobre 2027, con nove mesi per chiedere;
// - documenti: legge 241/1990 per gli uffici pubblici, artt. 1129 e 1130-bis del codice civile per il condominio.
import { addDaysISO, addMonthsISO } from './dates.mjs';
import { dateFormat, numberFormat } from './formats.mjs';
export const LETTER_LIMITS = Object.freeze({ rows: 1000, recipient: 160, address: 300, reference: 120, subject: 200, body: 8000, notes: 500, what: 160, detail: 2000 });
export const LETTER_WAYS = Object.freeze(['pec', 'registered', 'email', 'form', 'hand', 'other']);
// Per ogni lettera: che cosa si chiede di scrivere (il nome del campo cambia), entro quando aspettarsi una risposta e a chi rivolgersi dopo.
const K = (group, fields, days, next, extra = {}) => Object.freeze({ group, fields: Object.freeze(fields), days, next, ...extra });
export const LETTERS = Object.freeze({
  phone: K('cancel', { reference: 'contract', what: 'service', date: 'from' }, 30, 'agcom', { source: 'contracts' }),
  subscription: K('cancel', { reference: 'contract', what: 'subscription', date: 'end' }, 15, null, { source: 'subscriptions' }),
  insurance: K('cancel', { reference: 'policy', what: 'insurance', date: 'end' }, 15, null, { source: 'policies' }),
  energy: K('cancel', { reference: 'supply', what: 'supply', date: 'from', place: 'place' }, 30, 'arera', { source: 'contracts' }),
  rent: K('cancel', { reference: 'lease', what: 'home', date: 'leave', detail: 'reason' }, 15, null, { wants: ['end', 'early'] }),
  bill: K('complain', { reference: 'bill', what: 'supply', date: 'bill', amount: 'amount', detail: 'wrong' }, 30, 'arera', { source: 'bills' }),
  service: K('complain', { reference: 'contract', what: 'service', date: 'since', detail: 'problem' }, 45, 'agcom', { source: 'contracts' }),
  warranty: K('complain', { reference: 'order', what: 'product', date: 'received', amount: 'amount', detail: 'defect' }, 15, 'adr', { source: 'purchases', wants: ['repair', 'replace'] }),
  withdraw: K('money', { reference: 'order', what: 'product', date: 'received', amount: 'amount' }, 14, 'adr', { source: 'purchases' }),
  refund: K('money', { reference: 'order', what: 'product', date: 'paid', amount: 'amount', detail: 'happened' }, 14, 'adr', { source: 'purchases' }),
  flight: K('money', { reference: 'booking', what: 'flight', date: 'flight', detail: 'happened' }, 30, 'art', { wants: ['delay', 'cancelled', 'denied'] }),
  condo: K('ask', { what: 'building', detail: 'papers' }, 15, 'mediation', { source: 'condos' }),
  access: K('ask', { what: 'why', detail: 'papers' }, 30, 'access'),
  free: K('ask', {}, null, null),
});
export const LETTER_KINDS = Object.freeze(Object.keys(LETTERS));
export const LETTER_GROUPS = Object.freeze(['cancel', 'complain', 'money', 'ask']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max), long = (value, max) => String(value ?? '').replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max), valid = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));
export const italianDate = iso => (valid(iso) ? dateFormat('it-IT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`)) : '');
const euroOf = value => { const n = Number(String(value ?? '').trim().replace(',', '.')); return String(value ?? '').trim() && Number.isFinite(n) && n > 0 ? numberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(n) : ''; };
const list = items => items.filter(Boolean).map(i => `- ${i};`).join('\n').replace(/;$/, '.');
const dot = text => (text && !/[.!?]$/.test(text) ? `${text}.` : text);
// Il testo pronto: { subject, body }. form: reference, what, date, amount, detail, place, want; sender: name, address, contact.
export function composeLetter(kind, form = {}, sender = {}) {
  const ref = clean(form.reference, LETTER_LIMITS.reference), what = clean(form.what, LETTER_LIMITS.what), place = clean(form.place, LETTER_LIMITS.address), detail = dot(long(form.detail, LETTER_LIMITS.detail)), on = italianDate(form.date), amount = euroOf(form.amount), n = ref ? ` n. ${ref}` : '', name = clean(sender.name, 120), address = clean(sender.address, 300), contact = clean(sender.contact, 160);
  const me = `Io sottoscritto/a ${name || '[nome e cognome]'}${address ? `, residente in ${address}` : ''}`, end = `\n\n${contact ? `Per ogni comunicazione potete scrivermi o chiamarmi qui: ${contact}.\n\n` : ''}Distinti saluti\n${name || '[nome e cognome]'}`, thing = what || '[che cosa]';
  const make = (subject, text) => ({ subject: clean(subject, LETTER_LIMITS.subject), body: `${text}${end}`.slice(0, LETTER_LIMITS.body) });
  switch (kind) {
    case 'phone': return make(`Disdetta del contratto${n}${what ? `: ${what}` : ''}`, `${me}, titolare del contratto${n} per ${what || 'il servizio di telefonia e internet'}, comunico la disdetta del contratto, con effetto ${on ? `dal ${on}` : 'dalla prima data possibile'} e comunque non oltre 30 giorni dal ricevimento di questa comunicazione, come prevede l'articolo 1, comma 3, del decreto-legge 7/2007.\n\nVi chiedo:\n${list(['la conferma scritta della data di cessazione', 'l\'elenco degli eventuali costi di disattivazione, con la loro giustificazione', 'le istruzioni per restituire gli apparecchi in comodato', 'di non addebitare importi per il periodo successivo alla cessazione'])}`);
    case 'subscription': return make(`Disdetta dell'abbonamento${n}${what ? `: ${what}` : ''}`, `${me}, titolare dell'abbonamento${n} a ${thing}, comunico che non intendo rinnovarlo ${on ? `alla scadenza del ${on}` : 'alla prima scadenza utile'}.\n\nVi chiedo la conferma scritta della disdetta e di non addebitare altri importi. Per i periodi successivi alla scadenza ritiro anche l'autorizzazione all'addebito automatico.`);
    case 'insurance': return make(`Disdetta della polizza${n}`, `${me}, contraente della polizza${n}${what ? ` (${what})` : ''}, comunico la disdetta della polizza ${on ? `alla scadenza del ${on}` : 'alla prima scadenza utile'}. Chiedo quindi che non venga rinnovata tacitamente.\n\nVi chiedo una conferma scritta.`);
    case 'energy': return make(`Richiesta di chiusura della fornitura${n}`, `${me}, titolare della fornitura di ${what || 'energia elettrica e gas'}${ref ? ` (${ref})` : ''}${place ? ` in ${place}` : ''}, chiedo la cessazione della fornitura ${on ? `dal ${on}` : 'dalla prima data possibile'}.\n\nVi chiedo:\n${list(['la conferma scritta della data di chiusura', 'le istruzioni per comunicare la lettura finale del contatore', 'la fattura di chiusura', 'la restituzione del deposito cauzionale, se versato'])}`);
    case 'rent': return form.want === 'early'
      ? make('Recesso anticipato dal contratto di locazione', `${me}, conduttore dell'immobile in ${thing}${ref ? ` (contratto ${ref})` : ''}, comunico il recesso dal contratto per gravi motivi, ai sensi dell'articolo 3, comma 6, della legge 431/1998.\n\nI motivi sono questi: ${detail || '[spiega i motivi]'}\n\nIl recesso ha effetto sei mesi dopo il ricevimento di questa comunicazione${on ? `, e cioè dal ${on}` : ''}.\n\nVi chiedo di concordare il giorno della riconsegna delle chiavi, con un verbale sullo stato dell'immobile, e la restituzione del deposito cauzionale.`)
      : make('Disdetta del contratto di locazione', `${me}, conduttore dell'immobile in ${thing}${ref ? ` (contratto ${ref})` : ''}, comunico che non intendo rinnovare il contratto alla scadenza${on ? ` del ${on}` : ''}.\n\nVi chiedo di concordare il giorno della riconsegna delle chiavi, con un verbale sullo stato dell'immobile, e la restituzione del deposito cauzionale.`);
    case 'bill': return make(`Reclamo per la fattura${n}`, `${me}, contesto la fattura${n}${on ? ` del ${on}` : ''}${amount ? ` di ${amount}` : ''}${what ? `, relativa a ${what}` : ''}, per questo motivo:\n\n${detail || '[spiega che cosa non torna]'}\n\nVi chiedo:\n${list(['di verificare la fattura e correggerla', 'di rimborsare o stornare quello che non è dovuto', 'di non avviare solleciti o sospensioni sulla parte contestata finché non mi avete risposto', 'una risposta scritta e motivata entro i termini previsti'])}`);
    case 'service': return make(`Reclamo per un disservizio${n ? `, contratto${n}` : ''}`, `${me}, titolare del contratto${n}${what ? ` per ${what}` : ''}, segnalo un disservizio${on ? ` che dura dal ${on}` : ''}:\n\n${detail || '[spiega che cosa non funziona]'}\n\nVi chiedo:\n${list(['di ripristinare il servizio', 'una risposta scritta entro i termini previsti dalla carta dei servizi', 'gli indennizzi che mi spettano per il periodo del disservizio'])}`);
    case 'warranty': return make(`Garanzia legale: ${thing}`, `${me}, ho acquistato da voi ${thing}${ref ? ` (scontrino o ordine${n})` : ''}${amount ? `, al prezzo di ${amount}` : ''}${on ? `, ricevuto il ${on}` : ''}. Il prodotto ha questo difetto:\n\n${detail || '[descrivi il difetto]'}\n\nAi sensi degli articoli 128 e seguenti del Codice del consumo vi chiedo ${form.want === 'replace' ? 'la sostituzione' : 'la riparazione'} senza spese, in un tempo ragionevole. Se non fosse possibile, chiedo una riduzione del prezzo o lo scioglimento del contratto con il rimborso.\n\nVi chiedo di indicarmi per iscritto come e dove consegnare il prodotto.`);
    case 'withdraw': return make(`Recesso dall'acquisto${ref ? `, ordine${n}` : ''}`, `${me}, comunico il recesso dal contratto di vendita di questo bene: ${thing}${ref ? `, ordine${n}` : ''}${on ? `, ricevuto il ${on}` : ''}, ai sensi degli articoli 52 e seguenti del Codice del consumo.\n\nVi chiedo di rimborsare quanto ho pagato${amount ? ` (${amount})` : ''}, comprese le spese di consegna standard, entro 14 giorni e con lo stesso mezzo di pagamento che ho usato per l'acquisto.\n\nRestituirò il bene entro 14 giorni da questa comunicazione: vi chiedo le istruzioni per la spedizione.`);
    case 'refund': return make(`Richiesta di rimborso${ref ? `, ordine${n}` : ''}`, `${me}, ${on ? `il ${on} ` : ''}ho pagato ${amount || '[importo]'} per ${thing}${ref ? ` (ordine${n})` : ''}.\n\n${detail || '[spiega che cosa è successo]'}\n\nVi chiedo di rimborsare l'intera somma entro 14 giorni dal ricevimento di questa lettera, con lo stesso mezzo di pagamento. In mancanza dovrò tutelare i miei diritti nelle sedi previste.`);
    case 'flight': return make(`Richiesta di compensazione, volo ${what || '[numero]'}${on ? ` del ${on}` : ''}`, `${me}, ero in viaggio con il volo ${what || '[numero]'}${on ? ` del ${on}` : ''}${ref ? `, prenotazione ${ref}` : ''}. ${form.want === 'cancelled' ? 'Il volo è stato cancellato.' : form.want === 'denied' ? 'Mi è stato negato l\'imbarco contro la mia volontà.' : 'Sono arrivato/a a destinazione con più di tre ore di ritardo.'}${detail ? `\n\n${detail}` : ''}\n\nAi sensi del regolamento (CE) n. 261/2004 vi chiedo, per ogni passeggero della prenotazione:\n${list(['la compensazione prevista per la distanza di questo volo', 'il rimborso delle spese per pasti, albergo e trasporti sostenute durante l\'attesa', form.want === 'cancelled' && 'il rimborso del biglietto, se non è stato usato un volo alternativo'])}\n\nVi chiedo una risposta scritta entro 30 giorni.`);
    case 'condo': return make(`Richiesta di documenti del condominio${what ? ` ${what}` : ''}`, `${me}, in qualità di condomino${what ? ` di ${what}` : ''}, vi chiedo di vedere e di avere copia di questi documenti, come prevedono gli articoli 1129 e 1130-bis del codice civile:\n\n${detail || '[elenca i documenti]'}\n\nRimborserò le spese per le copie. Vi chiedo di indicarmi un giorno e un'ora, o di mandarmi i documenti per posta elettronica.`);
    case 'access': return make('Richiesta di accesso ai documenti', `${me}, chiedo ai sensi degli articoli 22 e seguenti della legge 241/1990 di vedere e di avere copia di questi documenti:\n\n${detail || '[elenca i documenti]'}\n\nIl mio interesse è questo: ${dot(what) || '[spiega perché ti servono]'}\n\nAllego la copia di un documento d'identità.`);
    default: return make('', `${me}, `);
  }
}
export function normalizeLetter(form = {}) {
  const value = { kind: LETTER_KINDS.includes(form.kind) ? form.kind : 'free', recipient: clean(form.recipient, LETTER_LIMITS.recipient), address: clean(form.address, LETTER_LIMITS.address), reference: clean(form.reference, LETTER_LIMITS.reference), subject: clean(form.subject, LETTER_LIMITS.subject), body: long(form.body, LETTER_LIMITS.body), notes: clean(form.notes, LETTER_LIMITS.notes) };
  if (!value.recipient) return { error: 'letters.error.recipient' }; if (!value.subject) return { error: 'letters.error.subject' }; if (!value.body) return { error: 'letters.error.body' }; return { value };
}
export const placeholders = body => [...String(body || '').matchAll(/\[[^\]\n]{2,60}\]/g)].map(m => m[0]);
export const replyBy = (kind, sent_on) => { const days = LETTERS[kind]?.days; return days && valid(sent_on) ? addDaysISO(sent_on, days) : null; };
// Un termine già passato si dice prima di scrivere: { on, late }.
export function letterDeadline(kind, date, today) { if (!valid(date)) return null; const on = kind === 'withdraw' ? addDaysISO(date, 14) : kind === 'warranty' ? addMonthsISO(date, 26) : null; return on ? { on, late: on < today } : null; }
export const letterState = (letter, today) => (letter.closed_on ? 'closed' : !letter.sent_on ? 'draft' : letter.reply_by && letter.reply_by < today ? 'late' : 'waiting');
export function letterLists(rows = [], today) { const by = s => rows.filter(r => s.includes(letterState(r, today))); return { open: by(['late', 'waiting']).sort((a, b) => String(a.reply_by || '9').localeCompare(String(b.reply_by || '9'))), drafts: by(['draft']).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))), closed: by(['closed']).sort((a, b) => b.closed_on.localeCompare(a.closed_on)) }; }
export const letterEvents = (letters = [], to) => letters.filter(l => l.sent_on && !l.closed_on && l.reply_by && l.reply_by <= to).map(l => ({ id: l.id, date: l.reply_by, title: l.recipient, detail: l.subject }));
// Da quello che c'è già nell'app: { id, label, patch }.
export function letterSources(kind, data = {}) {
  const src = LETTERS[kind]?.source, one = (id, label, patch) => ({ id, label, patch }), some = parts => parts.filter(Boolean).join(' · ');
  if (src === 'contracts') return (data.contracts || []).map(c => one(c.id, some([c.supplier, c.service]), { recipient: c.supplier, what: c.service }));
  if (src === 'subscriptions') return (data.subscriptions || []).map(s => one(s.id, s.name, { recipient: s.name, what: s.name, date: s.renews_on || '' }));
  if (src === 'policies') return (data.policies || []).map(p => one(p.id, some([p.company, p.name]), { recipient: p.company || p.name, what: p.name, reference: p.number || '', date: p.expires_on || '' }));
  if (src === 'bills') return (data.bills || []).map(b => one(b.id, some([b.supplier, b.due_date, b.amount && euroOf(b.amount)]), { recipient: b.supplier, what: b.title && b.title !== b.supplier ? b.title : '', amount: b.amount ? String(b.amount) : '' }));
  if (src === 'purchases') return (data.purchases || []).map(p => one(p.id, some([p.title, p.shop]), { recipient: p.shop || '', what: p.title, amount: p.amount_cents ? String(p.amount_cents / 100) : '', date: kind === 'refund' ? p.bought_on : p.arrived_on || (p.online ? '' : p.bought_on) || '' }));
  if (src === 'condos') return (data.condos || []).map(c => one(c.id, some([c.name, c.admin_name]), { recipient: c.admin_name || c.name, what: c.address || c.name, email: c.admin_pec || c.admin_email || '' }));
  return [];
}
