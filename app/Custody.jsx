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
import CustodyMoney from './CustodyMoney';
import { Bag, CalendarForm, Periods, Year } from './CustodyParts';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { CUSTODY_LIMITS as L, patternOf, withPeriods } from '../lib/custody.mjs';

const TABLES = Object.freeze({ days: 'home_custody_days', costs: 'home_custody_costs', periods: 'home_custody_periods', items: 'home_custody_items' }), EMPTY = Object.freeze(Object.fromEntries(Object.keys(TABLES).map(k => [k, []])));
const SCHOOL = Object.freeze({ students: [], studentSlots: [], studentEvents: [] });

function CustodyPage({ client, demo, user, homeId, canWrite, onNavigate = () => {}, onNotify = () => {} }) {
  const { t: tr } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_custody' });
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest(), today = todayRome(), ids = rows.map(r => r.id).sort().join();
  const [found, setFound] = useState(EMPTY), [school, setSchool] = useState(SCHOOL), [chosen, setChosen] = useState(''), [month, setMonth] = useState(today.slice(0, 7)), [form, setForm] = useState('');
  useEffect(() => { setFound(EMPTY); setForm(''); setChosen(''); setMonth(todayRome().slice(0, 7)); }, [homeId, user?.id]);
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

  const plans = useMemo(() => withPeriods([...rows].sort((a, b) => a.children.localeCompare(b.children)), found.periods).map(p => ({ ...p, pattern: patternOf(p.nights) })), [rows, found.periods]), plan = plans.find(p => p.id === chosen) || plans[0] || null;
  // Scrivere, correggere ed eliminare le righe del calendario: ogni parte della pagina usa queste.
  const put = (key, list, gone = []) => setFound(f => ({ ...f, [key]: [...f[key].filter(x => !gone.includes(x.id) && !list.some(y => y.id === x.id)), ...list] }));
  const insert = async (key, list) => {
    if (demo) { const made = list.map(value => ({ id: newId(), created_at: new Date().toISOString(), settled_on: null, ...value, custody_id: plan.id })); put(key, made); return made; }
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
  const savePlan = (id, value) => saving(async () => {
    if (!id && rows.length >= L.perSpace) { onNotify(tr('custody.error.limit'), { error: true }); return; }
    const row = await save(id, value); if (row) { setForm(''); setChosen(row.id); onNotify(tr('custody.saved', { name: row.children })); }
  });
  const share = async (title, lines) => { const text = [title, ...lines].join('\n'); try { if (navigator.share) { await navigator.share({ text }); return; } await navigator.clipboard.writeText(text); onNotify(tr('custody.copied')); } catch (error) { if (error?.name !== 'AbortError') onNotify(tr('custody.notCopied'), { error: true }); } };
  const removePlan = () => remove(plan, { title: plan.children, question: tr('custody.deleteConfirm', { name: plan.children }), message: tr('custody.deleted', { name: plan.children }), confirmLabel: tr('custody.delete') });

  const common = { plan, found, school, today, month, onMonth: setMonth, writable, working, saving, insert, update, erase, drop, share, onNotify }, names = school.students.map(s => s.name);
  return <div className="extra-main custody">
    <div className="page-heading"><div><div className="eyebrow">{tr('custody.eyebrow')}</div><h1>{tr('nav.custody')}</h1><p>{tr('custody.help')}</p></div></div>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('custody.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {plans.length > 0 && <div className="roster-people" role="group" aria-label={tr('custody.children')}>{plans.map(p => <button key={p.id} type="button" className={`btn ${p.id === plan.id ? 'btn-primary' : 'btn-soft'}`} aria-pressed={p.id === plan.id} onClick={() => { setChosen(p.id); setForm(''); }}>{p.children}</button>)}{writable && form !== 'new' && <button type="button" className="btn btn-soft" onClick={() => setForm('new')}><Plus size={15} /> {tr('custody.add')}</button>}</div>}
      {form === 'new' && <section className="panel extra-panel"><CalendarForm names={plans.length ? [] : names} today={today} working={working} onSave={savePlan} onCancel={() => setForm('')} onNotify={onNotify} /></section>}
      {!plans.length && form !== 'new' && <section className="panel extra-panel"><p>{tr(writable ? 'custody.empty' : 'custody.nothing')}</p>{writable && <button type="button" className="btn btn-primary" onClick={() => setForm('new')}><Plus size={16} /> {tr('custody.add')}</button>}</section>}
      {plan && <div key={plan.id} className="custody-one">
        <CustodyMonth {...common} />
        <div className="extra-layout"><Periods {...common} /><Bag {...common} /></div>
        <CustodyMoney {...common} />
        <div className="extra-layout"><Year {...common} />
          <section className="panel extra-panel" aria-labelledby="custody-setup"><h2 id="custody-setup"><Pencil size={18} aria-hidden="true" /> {tr('custody.setup')}</h2>
            <p>{tr('custody.setupShown', { a: plan.home_a, b: plan.home_b, pattern: tr('custody.pattern.' + plan.pattern) })}</p>
            {form === plan.id ? <CalendarForm plan={plan} today={today} working={working} onSave={savePlan} onCancel={() => setForm('')} onNotify={onNotify} />
              : writable && <div className="extra-buttons"><button type="button" className="btn btn-soft" aria-label={tr('custody.editNamed', { name: plan.children })} onClick={() => setForm(plan.id)}><Pencil size={15} /> {tr('custody.edit')}</button><button type="button" className="btn btn-soft" aria-label={tr('custody.deleteNamed', { name: plan.children })} onClick={removePlan}><Trash2 size={15} /> {tr('custody.delete')}</button></div>}
            <p className="muted">{tr('custody.lawNote')}</p></section></div></div>}
      <div className="extra-buttons"><button type="button" className="btn btn-soft" onClick={() => onNavigate('school')}><GraduationCap size={16} /> {tr('custody.toSchool')}</button><button type="button" className="btn btn-soft" onClick={() => onNavigate('shifts')}><BriefcaseBusiness size={16} /> {tr('custody.toShifts')}</button></div></>)}
  </div>;
}

// I testi arrivano quando si apre la pagina (lib/i18n-dicts/<lingua>.custody.json).
export default withSection('custody', CustodyPage);
