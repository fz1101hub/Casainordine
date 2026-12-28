// Le uscite che l'app conosce già da «Mutuo e prestiti», «Abbonamenti» e «Assicurazioni» (27 dicembre 2026, giro 18): le stesse per la
// previsione, il riquadro della Home, il resoconto dell'anno, il budget e il bilancio del mese.
// Nessuna uscita si conta due volte: se per lo stesso mutuo o abbonamento c'è già una bolletta, una rata o una spesa
// (nome che coincide e importo vicino) vale quella.
import { addDaysISO, daysInMonth, todayRome } from './dates.mjs';
import { schedule } from './mortgage.mjs';
import { policyCharges } from './policies.mjs';
import { fineCharges } from './fines.mjs';
import { renewalFrom } from './subscriptions.mjs';
import { selectIn } from './select-all.mjs';

const DAY = /^\d{4}-\d{2}-\d{2}/;
const LOAN_WORD = /\b(mutuo|prestito|finanziamento|mortgage|loan|hipoteca|prestamo|pret|kredit|darlehen|emprestimo)\b/;
const INSURANCE_WORD = /\b(assicurazione|assicurazioni|polizza|rca|insurance|seguro|assurance|versicherung)\b/;
const norm = value => String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const createdDay = row => (row.created_at && Number.isFinite(Date.parse(row.created_at)) ? todayRome(new Date(row.created_at)) : null);
const apart = (a, b) => Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 864e5;

// Lo stesso nome: uguale, oppure uno contenuto nell'altro a parole intere («Netflix» e «Abbonamento Netflix»).
export function sameName(a, b) {
  const [short, long] = [norm(a), norm(b)].sort((x, y) => x.length - y.length);
  return short.length >= 3 && ` ${long} `.includes(` ${short} `);
}
// C'è già una voce per questa uscita? Stesso mese (o a non più di dieci giorni), nome che coincide, importo entro un quarto.
export function alreadyListed({ date, cents, names = [], loan = false, insurance = false }, items = []) {
  return items.some(item => item.cents > 0 && Math.abs(item.cents - cents) <= cents / 4
    && (!item.date || item.date.slice(0, 7) === date.slice(0, 7) || apart(item.date, date) <= 10)
    && (names.some(name => sameName(name, item.label)) || (loan && LOAN_WORD.test(norm(item.label))) || (insurance && INSURANCE_WORD.test(norm(item.label)))));
}

// Rate del mutuo e dei prestiti dal giorno from al giorno to, dal piano calcolato (con versamenti e cambi di tasso).
export function mortgageDues(mortgages = [], extras = [], from, to) {
  return mortgages.flatMap(loan => schedule(loan, extras.filter(e => e.mortgage_id === loan.id)).filter(x => x.type === 'due' && x.date >= from && x.date <= to && x.total > 0)
    .map(x => ({ id: loan.id, label: loan.name, names: [loan.name, loan.bank].filter(Boolean), loan: true, date: x.date, cents: x.total })));
}

// Pagamenti degli abbonamenti dal giorno from al giorno to. Prima di quando l'abbonamento è stato segnato non si sa niente,
// quindi non si inventa; durante la prova gratuita non si paga; dal giorno della disdetta nemmeno; prima di un aumento
// vale il prezzo di prima.
export function subscriptionCharges(subscriptions = [], from, to) {
  const out = [];
  for (const s of subscriptions) {
    if (!DAY.test(s.renews_on || '')) continue;
    const known = [createdDay(s), s.renews_on].filter(Boolean).sort()[0], trial = s.trial_until || null, start = [from, known, trial].filter(Boolean).sort().at(-1);
    const add = date => {
      if (date < from || date > to || (s.cancelled_on && date >= s.cancelled_on)) return;
      const cents = Number(s.price_changed_on && date < s.price_changed_on && s.old_price_cents !== null ? s.old_price_cents : s.price_cents);
      if (cents > 0) out.push({ id: s.id, label: s.name, names: [s.name], date, cents });
    };
    let date = renewalFrom(s, start);
    // Finita la prova si comincia a pagare quel giorno, se il primo rinnovo non è subito dopo.
    if (trial && start === trial && date && apart(date, trial) > 7) add(trial);
    for (let n = 0; date && date <= to && n < 400; n++, date = renewalFrom(s, addDaysISO(date, 1))) add(date);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
}

// Abbonamenti e premi delle polizze insieme: la stessa parte nella previsione e nel resoconto.
export const recurringCharges = ({ subscriptions = [], policies = [] }, from, to) => [...subscriptionCharges(subscriptions, from, to), ...policyCharges(policies, from, to)].sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));

// Le multe: pagate nel giorno del pagamento, da pagare nel giorno in cui conviene farlo. Una bolletta con lo stesso nome vale lei.
export const finesFrom = (fines = [], from, to, today) => fineCharges(fines, today).filter(x => x.date >= from && x.date <= to);

// Nel budget del mese (app/HouseholdHub.jsx): quanto è già uscito, fino a oggi, per mutuo, abbonamenti e riscaldamento.
export function budgetPlanned({ mortgages = [], mortgageExtras = [], subscriptions = [], policies = [], fines = [], heatingMoves = [], heatingStocks = [] } = {}, expenses = [], month, today) {
  const from = `${month}-01`, to = [`${month}-${String(daysInMonth(...month.split('-').map(Number))).padStart(2, '0')}`, today].sort()[0], listed = expenses.map(e => ({ label: e.title, date: e.incurred_on, cents: Math.round(Number(e.amount) * 100) })), stock = new Map(heatingStocks.map(s => [s.id, s]));
  const sum = list => list.filter(p => !alreadyListed(p, listed)).reduce((s, p) => s + p.cents, 0) / 100;
  return {
    mortgages: sum(mortgageDues(mortgages, mortgageExtras, from, to)), subscriptions: sum(subscriptionCharges(subscriptions, from, to)), policies: sum(policyCharges(policies, from, to)), fines: sum(finesFrom(fines, from, to, today).filter(x => x.paid)),
    heating: sum(heatingMoves.filter(m => m.kind === 'delivery' && Number(m.total_cents) > 0 && m.on_date >= from && m.on_date <= to).map(m => ({ date: m.on_date, cents: Number(m.total_cents), names: [stock.get(m.stock_id)?.name, stock.get(m.stock_id)?.supplier].filter(Boolean) }))),
  };
}

// Lettura dal browser: scope(query) sceglie lo spazio. Una tabella che manca (database da aggiornare) resta vuota.
export async function loadPlanned(client, scope) {
  const [mortgages, subscriptions, policies, fines] = await Promise.all([
    scope(client.from('home_mortgages').select('id,name,bank,principal_cents,annual_rate,months,first_on')).limit(100),
    scope(client.from('home_subscriptions').select('id,name,price_cents,every_months,renews_on,trial_until,cancelled_on,old_price_cents,price_changed_on,created_at')).limit(1000),
    scope(client.from('home_policies').select('id,name,company,premium_cents,pay_months,expires_on,ended_on,old_premium_cents,premium_changed_on,created_at')).limit(200),
    scope(client.from('home_fines').select('id,authority,number,happened_on,received_on,full_cents,reduced_cents,reduced_by,pay_by,driver_by,driver_sent_on,appeal,appeal_result,paid_on,paid_cents')).limit(300),
  ]);
  const ids = (mortgages.data || []).map(m => m.id);
  const extras = ids.length ? await selectIn((part, count) => client.from('home_mortgage_extras').select('id,mortgage_id,kind,on_date,amount_cents,effect,rate,created_at', count ? { count: 'exact' } : undefined).in('mortgage_id', part).order('id'), ids) : { data: [] };
  return { mortgages: mortgages.data || [], subscriptions: subscriptions.data || [], policies: policies.data || [], fines: fines.data || [], mortgageExtras: extras.data || [], error: [mortgages, subscriptions, policies, fines, extras].find(r => r.error)?.error || null };
}
