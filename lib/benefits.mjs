// Bonus e agevolazioni (scelta dell'utente del 28 dicembre 2026, giro 21; migrate_v128): quali possono riguardare la famiglia, a
// che punto sono e quando scadono. Funzioni pure per app/Benefits.jsx, l'Agenda, la Home e l'avviso (lib/benefit-alerts.mjs).
// - L'elenco è scritto a mano, con le regole lette il 28 dicembre 2026 sui siti di INPS, ARERA e Agenzia delle Entrate. Cambiano
//   ogni anno: la pagina lo dice e rimanda alla fonte. L'app non calcola se spettano, dice che cosa vale la pena di controllare.
// - Il 30 dicembre 2026 (giro 33) le novità della legge di bilancio 2027. extra: il database non conosce ancora il tipo, si salva come
//   «altro» e si ritrova dall'indirizzo (aboutOf). bornFrom: solo per chi nasce da quel giorno.
// - Le risposte sulla famiglia restano sul dispositivo; nel database vanno solo i bonus che la persona segue.
// - isee: il valore massimo. La famiglia dice la fascia (ISEE_STEPS: fino a quanto); si toglie solo un bonus che in quella fascia
//   non può spettare. ISEE che non si sa: si propone e si dice che serve.
import { addDaysISO, addMonthsISO, alertDate, daysInMonth } from './dates.mjs';

export const BENEFITS_CHECKED = '2026-12-30';
const INPS = 'https://www.inps.it/it/it/dettaglio-scheda.it.schede-servizio-strumento.schede-servizi.', NEWS = 'https://www.inps.it/it/it/inps-comunica/notizie/dettaglio-news-page.news.';
// who: basta una di queste risposte. auto: arriva da solo, con l'ISEE in regola.
export const BENEFITS = Object.freeze([
  { key: 'child', who: ['under21', 'under3', 'born'], isee: null, wants: true, url: `${INPS}assegno-unico-e-universale-per-i-figli-a-carico-55984.assegno-unico-e-universale-per-i-figli-a-carico.html` },
  { key: 'newborn', who: ['born'], isee: 40000, url: `${NEWS}2026.04.bonus-nuovi-nati-2026-al-via-le-domande.html` },
  { key: 'maternity', who: ['born'], isee: 20668.26, url: '' },
  { key: 'nursery', who: ['under3', 'born'], isee: null, wants: true, url: `${NEWS}2026.03.bonus-asilo-nido-2026-attivo-il-servizio-per-la-domanda.html` },
  { key: 'mothers', who: ['mother'], isee: null, url: `${INPS}nuovo-bonus-mamme-2026.html` },
  { key: 'school', who: ['under21'], isee: null, wants: true, url: '' },
  { key: 'culture', who: ['grad'], isee: null, url: 'https://www.cultura.gov.it/' },
  { key: 'disability', who: ['disabled'], isee: null, url: 'https://www.inps.it/' },
  { key: 'tvfee', who: ['over75', 'noTv'], isee: null, url: 'https://www.agenziaentrate.gov.it/' },
  { key: 'bills', who: null, isee: 20000, auto: true, url: 'https://www.arera.it/comunicati-stampa/dettaglio/bonus-sociali-arera-alza-a-9796-euro-la-soglia-isee-per-laccesso-alle-agevolazioni-per-acqua-luce-gas-e-rifiuti' },
  { key: 'foodcard', who: null, isee: 15000, auto: true, url: `${NEWS}2026.09.carta-dedicata-a-te-modalit-operative-per-il-2026-2027.html` },
  { key: 'inclusion', who: ['under21', 'under3', 'born', 'disabled', 'over75'], isee: 10140, url: `${INPS}assegno-di-inclusione-adi.html` },
  { key: 'psychologist', who: null, isee: 50000, url: `${INPS}contributo-per-sostenere-le-spese-relative-a-sessioni-di-psicoterapia-bonus-psicologo.html` },
  { key: 'health75', who: ['over75'], isee: null, extra: true, url: 'https://www.inps.it/#contributo-salute-75' },
  { key: 'babyfund', who: ['born'], isee: null, auto: true, extra: true, bornFrom: '2027-01-01', url: 'https://www.inps.it/#fondo-nuovi-nati' },
  { key: 'sitter', who: ['selfemp'], isee: null, extra: true, url: 'https://www.inps.it/#voucher-autonomi' },
  { key: 'private', who: ['under21'], isee: 30000, extra: true, url: 'https://www.mim.gov.it/#buono-paritarie' },
  { key: 'cartax', who: ['car'], isee: null, auto: true, extra: true, url: 'https://www.agenziaentrate.gov.it/#bollo-auto' },
].map(b => Object.freeze({ auto: false, wants: false, extra: false, ...b })));
// Il bonus dell'elenco a cui corrisponde una riga salvata, se c'è.
export const aboutOf = row => BENEFITS.find(b => (b.extra ? row.kind === 'other' && row.url === b.url : b.key === row.kind)) || null;
export const BENEFIT_KINDS = Object.freeze([...BENEFITS.filter(b => !b.extra).map(b => b.key), 'other']), STATUSES = Object.freeze(['todo', 'asked', 'active', 'no']);
export const QUESTIONS = Object.freeze(['under3', 'under21', 'mother', 'grad', 'over75', 'disabled', 'selfemp', 'car', 'noTv']), ISEE_STEPS = Object.freeze([10000, 15000, 20000, 30000, 40000, 50000, 999999]);
export const BENEFIT_EVERY = Object.freeze([1, 2, 3, 6, 12, 0]), BENEFIT_LIMITS = Object.freeze({ perSpace: 200, title: 120, who: 60, reference: 80, url: 300, notes: 500, maxCents: 100000000, remindDays: 14, newbornDays: 120, maternityMonths: 6 });

const ISO = /^\d{4}-\d{2}-\d{2}$/, valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const daysTo = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);
// La prossima volta di un giorno dell'anno; 29 febbraio vuol dire l'ultimo di febbraio.
const next = (month, day, today) => { for (const y of [Number(today.slice(0, 4)), Number(today.slice(0, 4)) + 1]) { const on = `${y}-${String(month).padStart(2, '0')}-${String(Math.min(day, daysInMonth(y, month))).padStart(2, '0')}`; if (on >= today) return on; } return null; };

// Entro quando, se una data c'è: dalla nascita, oppure una fissa. null: la dice chi lo eroga.
export function dueOf(key, answers = {}, today) {
  if (key === 'newborn') return valid(answers.born) ? addDaysISO(answers.born, BENEFIT_LIMITS.newbornDays) : null;
  if (key === 'maternity') return valid(answers.born) ? addMonthsISO(answers.born, BENEFIT_LIMITS.maternityMonths) : null;
  if (key === 'child') return next(2, 29, today); if (key === 'tvfee') return next(1, 31, today);
  if (key === 'health75') return '2027-05-31';
  if (key === 'mothers') return today <= '2026-12-31' ? '2026-12-31' : null; return null;
}
// I bonus da controllare per questa famiglia: [{ ...bonus, due, needsIsee }]. Quelli con il termine passato non si propongono.
export function suggest(answers = {}, today) {
  const isee = ISEE_STEPS.includes(Number(answers.isee)) ? Number(answers.isee) : null, floor = isee ? ISEE_STEPS[ISEE_STEPS.indexOf(isee) - 1] || 0 : 0, said = key => (key === 'born' ? valid(answers.born) && answers.born <= today : Boolean(answers[key]));
  return BENEFITS.filter(b => (!b.who || b.who.some(said)) && (!b.bornFrom || answers.born >= b.bornFrom) && !(b.isee && isee && floor >= b.isee)).map(b => ({ ...b, due: dueOf(b.key, answers, today), needsIsee: Boolean(b.isee || b.wants) && !isee })).filter(b => !b.due || b.due >= today)
    // Prima quelli con una data, i più vicini; poi quelli della famiglia; in fondo quelli che dipendono solo dall'ISEE.
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || Number(!a.who) - Number(!b.who) || BENEFITS.findIndex(x => x.key === a.key) - BENEFITS.findIndex(x => x.key === b.key));
}
export const answered = (answers = {}) => QUESTIONS.some(q => answers[q]) || valid(answers.born) || ISEE_STEPS.includes(Number(answers.isee));

// ===== Quelli che si seguono =====
export function benefitGroups(rows = []) { const by = status => rows.filter(r => r.status === status).sort((a, b) => (a.next_on || '9999').localeCompare(b.next_on || '9999') || a.title.localeCompare(b.title)); return { todo: by('todo'), asked: by('asked'), active: by('active'), no: by('no') }; }
// Quanto arriva in un anno da quelli attivi: una volta sola conta una volta.
export const yearly = (rows = []) => rows.filter(r => r.status === 'active' && r.amount_cents).reduce((sum, r) => sum + Number(r.amount_cents) * (Number(r.every_months) ? 12 / Number(r.every_months) : 1), 0);
const dated = r => (r.status === 'todo' || r.status === 'active') && valid(r.next_on);
export const benefitEvents = (rows = [], from, to) => rows.filter(r => dated(r) && r.next_on >= from && r.next_on <= to).map(r => ({ id: r.id, date: r.next_on, title: r.title, who: r.who || '', sub: r.status === 'todo' ? 'ask' : 'renew' })).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
// Avvisi di oggi: due settimane prima e il giorno prima.
export function pendingBenefits(rows = [], today) { return rows.flatMap(r => { if (!r.remind || !dated(r)) return []; const on = alertDate(r.next_on, BENEFIT_LIMITS.remindDays, today); return on ? [{ benefit: r, what: r.status === 'todo' ? 'ask' : 'renew', event_date: on, days: daysTo(today, r.next_on) }] : []; }); }
// Fatto per quest'anno: la stessa data l'anno dopo (l'ultimo di febbraio resta l'ultimo di febbraio).
export function nextYear(iso) { const y = Number(iso.slice(0, 4)) + 1, m = Number(iso.slice(5, 7)), d = Number(iso.slice(8)), last = d === daysInMonth(y - 1, m); return `${y}-${iso.slice(5, 7)}-${String(last ? daysInMonth(y, m) : Math.min(d, daysInMonth(y, m))).padStart(2, '0')}`; }
// Fra le entrate della casa (home_incomes): solo se c'è l'importo.
export const asIncome = (row, today) => (row.amount_cents ? { name: clean(row.title, 80), kind: 'benefit', who: clean(row.who, 60), amount_cents: Number(row.amount_cents), every_months: Number(row.every_months ?? 1), starts_on: today, ends_on: row.ends_on || null, notes: '' } : null);

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeBenefit(form = {}) {
  const L = BENEFIT_LIMITS, title = clean(form.title, L.title), text = String(form.amount ?? '').trim().replace(',', '.'), cents = text ? Math.round(Number(text) * 100) : null, every = Number(form.every_months), dates = ['asked_on', 'next_on', 'ends_on'].map(k => form[k] || null), url = clean(form.url, L.url);
  if (!title) return { error: 'benefits.error.title' };
  if (cents !== null && !(cents >= 1 && cents <= L.maxCents)) return { error: 'benefits.error.amount' };
  if (dates.some(d => d && !valid(d))) return { error: 'benefits.error.date' };
  if (url && !/^https:\/\/[^\s/$.?#][^\s]*$/i.test(url)) return { error: 'benefits.error.url' };
  return { value: { kind: BENEFIT_KINDS.includes(form.kind) ? form.kind : 'other', title, who: clean(form.who, L.who), status: STATUSES.includes(form.status) ? form.status : 'todo', amount_cents: cents, every_months: BENEFIT_EVERY.includes(every) ? every : 1, asked_on: dates[0], next_on: dates[1], ends_on: dates[2], reference: clean(form.reference, L.reference), url, notes: clean(form.notes, L.notes), remind: form.remind !== false } };
}
