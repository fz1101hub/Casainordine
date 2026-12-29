'use client';
// Figli con due case (scelta dell'utente del 28 dicembre 2026, giro 19; migrate_v119; pagina propria dal giro 20): dove dormono
// notte per notte, feste e vacanze un anno per uno, le cose da portare, le spese da dividere e l'anno in numeri. Qui ci sono i
// dati e l'ordine della pagina; le parti sono in CustodyMonth.jsx, CustodyParts.jsx e CustodyMoney.jsx, i conti in lib/custody.mjs.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BriefcaseBusiness, GraduationCap, Info, Pencil, Plus, Trash2 } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { newId, useSpaceRows } from './use-space-rows';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import CustodyMonth from './CustodyMonth';
import CustodyShifts from './CustodyShifts';
import { Costs, Support } from './CustodyMoney';
import { Log, Requests } from './CustodyDeals';
import CustodyLinks from './CustodyLinks';
import Covers from './Covers';
import { DossierForm, DossierPrint } from './CustodyDossier';
import { useCovers } from './use-covers';
import { Bag, CalendarForm, Periods, Year } from './CustodyParts';
import { friendlyError } from '../lib/friendly-error.mjs';
import { addDaysISO, todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { dealEvents } from '../lib/custody-deals.mjs';
import { monthEnd } from '../lib/roster.mjs';
import { CUSTODY_LIMITS as L, nightOf, patternOf, withPeriods } from '../lib/custody.mjs';

const TABLES = Object.freeze({ days: 'home_custody_days', costs: 'home_custody_costs', periods: 'home_custody_periods', items: 'home_custody_items', requests: 'home_custody_requests', log: 'home_custody_log', support: 'home_custody_support', payments: 'home_custody_payments' }), EMPTY = Object.freeze(Object.fromEntries(Object.keys(TABLES).map(k => [k, []])));
const VIEWS = Object.freeze(['when', 'money', 'log', 'share', 'more']);
const NO_WORK = Object.freeze({ shifts: [], days: [] });
const SCHOOL = Object.freeze({ students: [], studentSlots: [], studentEvents: [] });

function CustodyPage({ client, demo, user, homeId, canWrite, onNavigate = () => {}, onNotify = () => {} }) {
  const { t: tr } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_custody' });
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest(), today = todayRome(), ids = rows.map(r => r.id).sort().join();
  const [found, setFound] = useState(EMPTY), [school, setSchool] = useState(SCHOOL), [chosen, setChosen] = useState(''), [month, setMonth] = useState(today.slice(0, 7)), [form, setForm] = useState(''), [view, setView] = useState('when');
  useEffect(() => { setFound(EMPTY); setForm(''); setChosen(''); setView('when'); setWork(NO_WORK); setDraft(null); setMonth(todayRome().slice(0, 7)); }, [homeId, user?.id]);
  const loadRest = useCallback(async () => {
    const fresh = begin(); if (demo || !client || !ids) return;
    const keys = Object.keys(TABLES), read = await Promise.all(keys.map(key => selectIn((part, count) => client.from(TABLES[key]).select('*', count ? { count: 'exact' } : undefined).in('custody_id', part).order('id'), ids.split(','))));
    if (!fresh()) return; const error = read.find(r => r.error)?.error; if (error) notifyNow(friendlyError(error, trNow), { error: true }); setFound(Object.fromEntries(keys.map((key, i) => [key, read[i].data || []])));
  }, [client, demo, ids, begin, notifyNow, trNow]);
  useEffect(() => { loadRest(); }, [loadRest]);
  // La scuola dei figli: i nomi da proporre e l'ora di uscita nei giorni del cambio. Se non si legge la pagina va avanti senza.
  useEffect(() => {
    let live = true; setSchool(SCHOOL); if (demo || !client || !user?.id) return undefined;
    (async () => {
      const q = client.from('home_students').select('id,name,school,term_start,term_end').order('name').limit(12), { data: students } = await (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)); if (!live || !students?.length) return;
      const list = students.map(s => s.id), [slots, events] = await Promise.all([client.from('home_student_slots').select('id,student_id,kind,weekday,title,starts,ends,place,from_on,until_on').eq('kind', 'school').in('student_id', list).limit(200), client.from('home_student_events').select('id,student_id,kind,title,on_date,until_on,stops_activities').in('kind', ['closed', 'trip']).in('student_id', list).limit(500)]);
      if (live) setSchool({ students, studentSlots: slots.data || [], studentEvents: events.data || [] });
    })().catch(() => {});
    return () => { live = false; };
  }, [client, demo, homeId, user?.id]);

  // I turni dei genitori, per le notti del mese che si guarda e delle prossime settimane. Senza, la pagina va avanti.
  const [work, setWork] = useState(NO_WORK), [draft, setDraft] = useState(null), span = [`${month}-01`, today].sort();
  const workFrom = addDaysISO(span[0], -16), workTo = addDaysISO(monthEnd(month) > addDaysISO(today, 30) ? monthEnd(month) : addDaysISO(today, 30), 16);
  useEffect(() => {
    let live = true; if (demo || !client || !user?.id) return undefined;
    (async () => {
      const q = client.from('home_shifts').select('id,who,starts_on,ends_on,slots,margin_minutes,roster,sleep_until'), { data: shifts } = await (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)).limit(20); if (!live) return; if (!shifts?.length) { setWork(NO_WORK); return; }
      const { data: days } = await selectIn((part, count) => client.from('home_shift_days').select('id,shift_id,on_date,slot,kind', count ? { count: 'exact' } : undefined).in('shift_id', part).gte('on_date', workFrom).lte('on_date', workTo).order('id'), shifts.map(s => s.id)); if (live) setWork({ shifts, days: days || [] });
    })().catch(() => {});
    return () => { live = false; };
  }, [client, demo, homeId, user?.id, workFrom, workTo]);
  const plans = useMemo(() => withPeriods([...rows].sort((a, b) => a.children.localeCompare(b.children)), found.periods).map(p => ({ ...p, pattern: patternOf(p.nights) })), [rows, found.periods]), plan = plans.find(p => p.id === chosen) || plans[0] || null;
  // Chi sta con i figli nelle notti scoperte (giro 21): lo stesso elenco della pagina dei turni.
  const covers = useCovers({ client, demo, user, homeId, canWrite, onNotify, tr }), [cover, setCover] = useState(null), openCover = value => { setCover(value); setTimeout(() => document.getElementById('covers')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60); };
  // Scrivere, correggere ed eliminare le righe del calendario: ogni parte della pagina usa queste.
  const put = (key, list, gone = []) => setFound(f => ({ ...f, [key]: [...f[key].filter(x => !gone.includes(x.id) && !list.some(y => y.id === x.id)), ...list] }));
  const insert = async (key, list) => {
    if (demo) { const made = list.map(value => ({ id: newId(), created_at: new Date().toISOString(), ...(key === 'costs' ? { settled_on: null, agreed: '', asked_on: null, sent_on: null, answer: '' } : key === 'requests' ? { state: 'open', answer: '', answered_on: null } : {}), ...value, custody_id: plan.id })); put(key, made); return made; }
    const { data, error } = await client.from(TABLES[key]).insert(list.map(value => ({ ...value, custody_id: plan.id }))).select('*'); if (failed(error)) { loadRest(); return null; } put(key, data); return data;
  };
  const update = async (key, list, value) => {
    if (demo) { const made = found[key].filter(x => list.includes(x.id)).map(x => ({ ...x, ...value })); put(key, made); return made; }
    const { data, error } = await client.from(TABLES[key]).update(value).in('id', list).select('*'); if (failed(error)) { loadRest(); return null; } put(key, data); return data;
  };
  const erase = async (key, list) => { if (!demo && failed((await client.from(TABLES[key]).delete().in('id', list)).error)) return false; put(key, [], list); return true; };
  const drop = (key, row, title) => saving(async () => {
    const before = found; if (!(await erase(key, [row.id]))) return;
    await notifyDeleted({ client, demo, table: TABLES[key], id: row.id, title, message: tr('custody.deleted', { name: title }), tr, onNotify, reload: loadRest, restore: () => setFound(before) });
  });
  // Notti diverse dal solito: quelle già cambiate si correggono, le altre si aggiungono, quelle che tornano come al solito si tolgono.
  // tidy: una notte che torna come al solito si toglie anche se c'è una nota.
  const writeNights = async (c, dates, place, note, tidy = false) => {
    const known = found.days.filter(d => d.custody_id === c.id && dates.includes(d.on_date)), usual = iso => nightOf(c, [], iso)?.place === place && (!note || tidy), gone = known.filter(d => usual(d.on_date)).map(d => d.id), fix = known.filter(d => !usual(d.on_date)).map(d => d.id), fresh = dates.filter(iso => nightOf(c, [], iso) && !usual(iso) && !known.some(d => d.on_date === iso)).map(on_date => ({ on_date, place, note }));
    return !((gone.length && !(await erase('days', gone))) || (fix.length && !(await update('days', fix, { place, note }))) || (fresh.length && !(await insert('days', fresh))));
  };
  const savePlan = (id, value) => saving(async () => {
    if (!id && rows.length >= L.perSpace) { onNotify(tr('custody.error.limit'), { error: true }); return; }
    const row = await save(id, value); if (row) { setForm(''); setChosen(row.id); onNotify(tr('custody.saved', { name: row.children })); }
  });
  const share = async (title, lines) => { const text = [title, ...lines].join('\n'); try { if (navigator.share) { await navigator.share({ text }); return true; } await navigator.clipboard.writeText(text); onNotify(tr('custody.copied')); return true; } catch (error) { if (error?.name !== 'AbortError') onNotify(tr('custody.notCopied'), { error: true }); return false; } };
  const removePlan = () => remove(plan, { title: plan.children, question: tr('custody.deleteConfirm', { name: plan.children }), message: tr('custody.deleted', { name: plan.children }), confirmLabel: tr('custody.delete') });

  // Quante cose aspettano, da scrivere accanto al nome di ogni parte.
  // Il fascicolo da stampare: appare solo per la stampa, poi la pagina torna com'era.
  const [dossier, setDossier] = useState(null);
  useEffect(() => { if (!dossier) return undefined; const done = () => setDossier(null), timer = setTimeout(() => window.print(), 120); window.addEventListener('afterprint', done); return () => { clearTimeout(timer); window.removeEventListener('afterprint', done); }; }, [dossier]);
  const events = plan ? dealEvents({ custody: [plan], custodyDays: found.days, custodyRequests: found.requests, custodyCosts: found.costs, custodySupports: found.support, custodyPayments: found.payments }, today, today, today) : [], waiting = v => events.filter(e => (v === 'when' ? e.sub === 'request' : v === 'money' && ['pay', 'refund', 'costReply'].includes(e.sub))).length;
  const common = { plan, found, school, today, month, onMonth: setMonth, writable, working, saving, insert, update, erase, drop, share, writeNights, work, covers, onCover: openCover, draft, onDraft: value => { setDraft(value); if (value) setTimeout(() => document.getElementById('custody-requests')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60); }, onNavigate, onNotify }, names = school.students.map(s => s.name);
  return <div className="extra-main custody">
    {dossier && plan && <DossierPrint plan={plan} dossier={dossier} today={today} />}
    <div className="page-heading"><div><div className="eyebrow">{tr('custody.eyebrow')}</div><h1>{tr('nav.custody')}</h1><p>{tr('custody.help')}</p></div></div>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('custody.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {plans.length > 0 && <div className="roster-people" role="group" aria-label={tr('custody.children')}>{plans.map(p => <button key={p.id} type="button" className={`btn ${p.id === plan.id ? 'btn-primary' : 'btn-soft'}`} aria-pressed={p.id === plan.id} onClick={() => { setChosen(p.id); setForm(''); setDraft(null); }}>{p.children}</button>)}{writable && form !== 'new' && <button type="button" className="btn btn-soft" onClick={() => setForm('new')}><Plus size={15} /> {tr('custody.add')}</button>}</div>}
      {form === 'new' && <section className="panel extra-panel"><CalendarForm names={plans.length ? [] : names} today={today} working={working} onSave={savePlan} onCancel={() => setForm('')} onNotify={onNotify} /></section>}
      {!plans.length && form !== 'new' && <section className="panel extra-panel"><p>{tr(writable ? 'custody.empty' : 'custody.nothing')}</p>{writable && <button type="button" className="btn btn-primary" onClick={() => setForm('new')}><Plus size={16} /> {tr('custody.add')}</button>}</section>}
      {plan && <div className="roster-people custody-views" role="group" aria-label={tr('custody.views')}>{VIEWS.map(v => <button key={v} type="button" className={`btn ${v === view ? 'btn-primary' : 'btn-soft'}`} aria-pressed={v === view} onClick={() => setView(v)}>{tr('custody.view.' + v)}{waiting(v) > 0 && <> <span className="custody-count">{waiting(v)}</span></>}</button>)}</div>}
      {plan && <div key={plan.id} className="custody-one">
        {view === 'when' && <><CustodyMonth {...common} /><CustodyShifts key={month} {...common} />{covers.missing !== true && (work.shifts.length > 0 || covers.rows.length > 0 || covers.workers.length > 0) && <Covers client={client} demo={demo} user={user} covers={covers} today={today} kids={plan.children} draft={cover} onDraft={setCover} onNotify={onNotify} />}<Requests {...common} /><div className="extra-layout"><Periods {...common} /><Bag {...common} /></div></>}
        {view === 'money' && <><Costs {...common} /><Support {...common} /></>}
        {view === 'log' && <Log {...common} />}
        {view === 'share' && <CustodyLinks client={client} demo={demo} {...common} />}
        {view === 'more' && <div className="extra-layout"><Year {...common} /><DossierForm plan={plan} found={found} today={today} onPrint={setDossier} onNotify={onNotify} />
          <section className="panel extra-panel" aria-labelledby="custody-setup"><h2 id="custody-setup"><Pencil size={18} aria-hidden="true" /> {tr('custody.setup')}</h2>
            <p>{tr('custody.setupShown', { a: plan.home_a, b: plan.home_b, pattern: tr('custody.pattern.' + plan.pattern) })}</p>
            {form === plan.id ? <CalendarForm plan={plan} today={today} working={working} onSave={savePlan} onCancel={() => setForm('')} onNotify={onNotify} />
              : writable && <div className="extra-buttons"><button type="button" className="btn btn-soft" aria-label={tr('custody.editNamed', { name: plan.children })} onClick={() => setForm(plan.id)}><Pencil size={15} /> {tr('custody.edit')}</button><button type="button" className="btn btn-soft" aria-label={tr('custody.deleteNamed', { name: plan.children })} onClick={removePlan}><Trash2 size={15} /> {tr('custody.delete')}</button></div>}
            <p className="muted">{tr('custody.lawNote')}</p></section></div>}</div>}
      <div className="extra-buttons"><button type="button" className="btn btn-soft" onClick={() => onNavigate('school')}><GraduationCap size={16} /> {tr('custody.toSchool')}</button><button type="button" className="btn btn-soft" onClick={() => onNavigate('shifts')}><BriefcaseBusiness size={16} /> {tr('custody.toShifts')}</button></div></>)}
  </div>;
}

// I testi arrivano quando si apre la pagina (lib/i18n-dicts/<lingua>.custody.json).
export default withSection('custody', withSection('covers', CustodyPage));
