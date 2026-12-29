'use client';
// «Chiedi alla casa» (scelta dell'utente del 29 dicembre 2026, giro 25): sta nella finestra della ricerca. Legge la domanda
// (lib/ask.mjs), prende i dati che servono e risponde in una riga. Tutto dal dispositivo alla casa: nessun servizio esterno.
import { useEffect, useMemo, useState } from 'react';
import { Info, MessageCircleQuestionMark, Phone } from 'lucide-react';
import { useLanguage, useSection, withSection } from './LanguageProvider';
import { todayRome, addDaysISO } from '../lib/dates.mjs';
import { selectAll, selectIn } from '../lib/select-all.mjs';
import { loadAgenda } from '../lib/agenda-sources.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { agendaExtra, agendaTitle } from '../lib/agenda-text.mjs';
import { loadSpending } from '../lib/spending-sources.mjs';
import { spendingEntries } from '../lib/year-report.mjs';
import { ASK_AHEAD, askAge, askBest, askContact, askMatch, askNext, askSpending, readQuestion } from '../lib/ask.mjs';
import { findThings } from '../lib/places.mjs';
import { sinceRows, agoKey } from '../lib/since.mjs';
import { kidsSheet } from '../lib/fridge.mjs';
import { weekStart } from '../lib/meals.mjs';

const TABS = { meal: 'shopping', phone: 'contacts', age: 'occasions', who: 'school', since: 'since', where: 'places', spend: 'budget', day: 'agenda', next: 'agenda' };
// La sezione che contiene una voce dell'agenda.
const ITEM_TAB = { bill: 'bills', policy: 'contracts', subscription: 'contracts', contract: 'contracts', document: 'iddocs', task: 'tasks', event: 'board', school: 'school', occasion: 'occasions', waste: 'waste', trip: 'trips', health: 'health', fine: 'vehicles', installment: 'installments', tax: 'taxes' };

function AskPanel({ client, userId, homeId, bills = [], question, onOpen }) {
  const { t: tr, date, money } = useLanguage(), today = todayRome(), ready = { tax: useSection('taxes'), doc: useSection('iddocs'), waste: useSection('waste') }, [answer, setAnswer] = useState(null), { intent, topic } = question, key = JSON.stringify(question);
  const textOf = useMemo(() => i => [agendaTitle(i, tr, ready), agendaExtra(i, tr), i.detail, tr(`agenda.kind.${i.kind}`)].filter(Boolean).join(' '), [tr, ready.tax, ready.doc, ready.waste]); // eslint-disable-line react-hooks/exhaustive-deps
  const long = iso => date(iso, { weekday: 'long', day: 'numeric', month: 'long', ...(iso.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) }), when = iso => { const n = Math.round((Date.parse(iso) - Date.parse(today)) / 864e5); return n === 0 ? tr('ask.today') : n === 1 ? tr('ask.tomorrow') : `${long(iso)} (${tr('ask.in', { count: n })})`; }, dayName = iso => (iso === today ? tr('ask.today') : iso === addDaysISO(today, 1) ? tr('ask.tomorrow') : long(iso)), cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  useEffect(() => { let on = true; setAnswer(null); const q = JSON.parse(key), scope = x => (homeId ? x.eq('home_id', homeId) : x.eq('user_id', userId).is('home_id', null)), own = async (table, columns, refine = x => x) => { const { data, error } = await selectAll(count => refine(scope(client.from(table).select(columns, count ? { count: 'exact' } : undefined))).order('id')); if (error) throw error; return data || []; }, line = i => ({ text: [i.time, agendaTitle(i, tr, ready)].filter(Boolean).join(' '), sub: agendaExtra(i, tr) || i.detail || '' });
    async function find() {
      if (q.intent === 'spend') { const back = `${Number(q.period.from.slice(0, 4)) - 1}${q.period.from.slice(4)}`, { sources, error } = await loadSpending(client, { scope, homeId, from: back, to: q.period.to }); if (error) throw error; const got = askSpending(spendingEntries({ ...sources, bills }, { from: back, to: q.period.to }), q, e => [e.area === 'bills' ? tr(`billCategory.${e.group}`) : e.group, e.label, tr(`year.area.${e.area}`)].join(' ')), span = q.period.kind === 'month' ? date(q.period.from, { month: 'long', year: 'numeric' }) : tr('ask.year', { year: q.period.from.slice(0, 4) });
        return got.count || got.before ? { title: money(got.cents / 100), lines: [{ text: [q.topic ? cap(q.topic) : tr('ask.all'), span].join(', '), sub: [tr('ask.items', { count: got.count }), got.before !== null && tr('ask.before', { amount: money(got.before / 100) })].filter(Boolean).join(' · ') }], tab: 'budget' } : null; }
      if (q.intent === 'where') { const [places, things] = await Promise.all([own('home_places', 'id,parent_id,kind,name,code,notes'), own('home_things', 'id,name,notes,place_id')]), found = findThings(q.topic, { things, places }).filter(r => r.where || r.type === 'place').slice(0, 4); return found.length ? { title: found[0].where || found[0].name, lines: found.map(r => ({ text: r.name, sub: found.length > 1 ? r.where : '' })), tab: 'places' } : null; }
      if (q.intent === 'since') { const items = await own('home_since', 'id,title,who,usual_days'), hits = askBest(items, q.topic, i => i.title); if (!hits.length) return null; const { data, error } = await selectIn((part, count) => client.from('home_since_log').select('id,since_id,done_on', count ? { count: 'exact' } : undefined).in('since_id', part).order('id'), hits.map(i => i.id)); if (error) throw error; const [row] = sinceRows(hits, data || [], today); if (!row.last) return { title: tr('ask.never'), lines: [{ text: row.item.title, sub: '' }], tab: 'since' }; const { key: unit, count } = agoKey(row.days); return { title: cap(tr(`ask.ago.${unit}`, { count })), lines: [{ text: row.item.title, sub: long(row.last.done_on) }], tab: 'since' }; }
      if (q.intent === 'phone') { const hits = askContact(await own('home_contacts', 'id,name,role,phone,phone2'), q.topic); return hits.length ? { title: hits[0].name, phones: hits.map(c => ({ name: c.name, phone: c.phone || c.phone2, role: c.role })), lines: [], tab: 'contacts' } : null; }
      if (q.intent === 'age') { const got = askAge(await own('home_occasions', 'id,kind,name,month,day,since_year'), q.topic, today); return got && got.age >= 0 ? { title: tr('ask.years', { count: got.age }), lines: [{ text: got.name, sub: tr('ask.birthday', { date: when(got.next) }) }], tab: 'occasions' } : null; }
      if (q.intent === 'meal') { const meals = await own('home_meals', 'id,on_date,slot,title', x => x.eq('on_date', q.date)), order = ['breakfast', 'lunch', 'snack', 'dinner']; return meals.length ? { title: cap(dayName(q.date)), lines: meals.sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot)).map(m => ({ text: m.title, sub: tr(`ask.slot.${m.slot}`) })), tab: 'shopping' } : { title: tr('ask.noMeal', { day: dayName(q.date) }), lines: [], tab: 'shopping' }; }
      if (q.intent === 'who') { const monday = weekStart(q.date), sources = await loadAgenda(client, { homeId, userId }, { from: q.date, to: q.date, today }), index = Math.round((Date.parse(q.date) - Date.parse(monday)) / 864e5), rides = kidsSheet(sources, monday).rides.filter(r => r.cells[index] && (!q.topic || askMatch(q.topic, r.name))), text = c => [c.takes && tr('ask.takes', { who: c.takes.who, time: c.takes.time }), c.collects && tr('ask.collects', { who: c.collects.who, time: c.collects.time })].filter(Boolean).join(' · '); return rides.length ? { title: cap(dayName(q.date)), lines: rides.map(r => ({ text: r.name, sub: text(r.cells[index]) })), tab: 'school' } : null; }
      const from = q.intent === 'day' ? q.date : today, to = q.intent === 'day' ? q.date : addDaysISO(today, ASK_AHEAD), items = agendaItems(await loadAgenda(client, { homeId, userId }, { from, to, today, mealsFrom: from }), { from, to, today });
      if (q.intent === 'day') { const list = items.filter(i => i.date === q.date); return { title: cap(list.length ? dayName(q.date) : tr('ask.free', { day: dayName(q.date) })), lines: list.slice(0, 8).map(line), more: Math.max(0, list.length - 8), tab: 'agenda' }; }
      const { first, more } = askNext(items, q.topic, textOf, today); return first ? { title: cap(when(first.date)), lines: [line(first), ...more.map(i => ({ ...line(i), sub: long(i.date) }))], tab: ITEM_TAB[first.kind] || 'agenda' } : null;
    }
    find().then(found => { if (on) setAnswer(found || { none: true }); }, error => { console.error('[chiedi]', error?.message); if (on) setAnswer({ failed: true }); }); return () => { on = false; };
  }, [key, client, userId, homeId, bills, textOf]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!answer) return <p className="muted ask-wait">{tr('ask.thinking')}</p>;
  if (answer.failed) return <p className="muted">{tr('general.readFailed')}</p>;
  if (answer.none) return <div className="ask-answer ask-none"><p><Info size={16} aria-hidden="true" /> {tr(`ask.none.${intent}`, { topic })}</p><button type="button" className="text-link" onClick={() => onOpen(TABS[intent])}>{tr('ask.open', { name: tr(`nav.${TABS[intent]}`) })}</button></div>;
  return <div className="ask-answer"><p className="ask-title hand">{answer.title}</p>{answer.phones && <ul>{answer.phones.map(c => <li key={c.name + c.phone}><a className="btn btn-soft" href={`tel:${String(c.phone).replace(/[^+\d]/g, '')}`}><Phone size={15} aria-hidden="true" /> {c.phone}</a> <small>{[c.name, c.role].filter(Boolean).join(' · ')}</small></li>)}</ul>}{answer.lines.length > 0 && <ul>{answer.lines.map((l, i) => <li key={i}><b>{l.text}</b>{l.sub && <small>{l.sub}</small>}</li>)}</ul>}{answer.more > 0 && <small>{tr('ask.more', { count: answer.more })}</small>}<button type="button" className="text-link" onClick={() => onOpen(answer.tab)}>{tr('ask.open', { name: tr(`nav.${answer.tab}`) })}</button></div>;
}

// Sotto il campo della ricerca: la risposta quando c'è una domanda, altrimenti gli esempi da toccare.
function AskSection({ client, userId, homeId, bills, text, onText, onOpen, onQuestion }) {
  const { t: tr, language } = useLanguage(), question = useMemo(() => readQuestion(text, { language, today: todayRome() }), [text, language]), [settled, setSettled] = useState(null);
  // Si risponde quando si smette di scrivere.
  useEffect(() => { const timer = setTimeout(() => setSettled(question), question ? 350 : 0); return () => clearTimeout(timer); }, [question]);
  // La ricerca sa se c'è una domanda: allora non dice «Nessun risultato» e non propone di aggiungerla.
  useEffect(() => { onQuestion(Boolean(question)); }, [question, onQuestion]);
  if (!text.trim()) return <div className="ask-examples"><h3><MessageCircleQuestionMark size={17} aria-hidden="true" /> {tr('ask.title')}</h3><p className="muted">{tr('ask.help')}</p><div className="extra-buttons">{['spend', 'next', 'where', 'who', 'day'].map(k => <button key={k} type="button" className="btn btn-soft" onClick={() => onText(tr(`ask.example.${k}`))}>{tr(`ask.example.${k}`)}</button>)}</div></div>;
  return settled && question ? <section aria-label={tr('ask.title')}><h3><MessageCircleQuestionMark size={17} aria-hidden="true" /> {tr('ask.title')}</h3><AskPanel client={client} userId={userId} homeId={homeId} bills={bills} question={settled} onOpen={onOpen} /></section> : null;
}
// I testi arrivano quando si apre la ricerca (lib/i18n-dicts/<lingua>.ask.json).
export default withSection('ask', AskSection, { loading: () => null, failed: () => null });
