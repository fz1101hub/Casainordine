'use client';
// Turni di lavoro (scelta dell'utente del 28 dicembre 2026, giro 20; migrate_v122): la pagina di chi lavora a turni. Prima
// stavano dentro «Scuola e attività dei figli». Una persona alla volta: il mese da compilare a tocchi, le ore, le ferie, i
// cambi con i colleghi; poi la settimana di tutti e quando si è liberi insieme. I conti sono in lib/shifts.mjs e
// lib/roster.mjs; le parti in ShiftMonth.jsx e ShiftParts.jsx. Chi accompagna i figli resta nella pagina della scuola.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Baby, BriefcaseBusiness, ChevronLeft, ChevronRight, GraduationCap, House, Info, Pencil, Plus, Trash2, UsersRound } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { newId, useSpaceRows } from './use-space-rows';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import Covers from './Covers';
import { useCovers } from './use-covers';
import Payslip from './Payslip';
import ShiftMonth from './ShiftMonth';
import { Hours, Leaves, PersonForm, Swaps, Types, firstTypes } from './ShiftParts';
import { friendlyError } from '../lib/friendly-error.mjs';
import { addDaysISO, todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { mondayOf } from '../lib/school.mjs';
import { withPeriods } from '../lib/custody.mjs';
import { coverFor, hm, kidsAway, nobodyHome } from '../lib/covers.mjs';
import { kidNights } from '../lib/family-shifts.mjs';
import { SHIFT_LIMITS, isWeekly, shiftWeek, works } from '../lib/shifts.mjs';
import { PAYSLIP_LIMITS } from '../lib/payslip.mjs';
import { addMonth, dayInfo, nextTogether, typesOf } from '../lib/roster.mjs';

const NO_KIDS = Object.freeze({ custody: [], days: [] }), NO_SCHOOL = Object.freeze({ students: [], hours: undefined });
const TABLES = Object.freeze({ days: 'home_shift_days', types: 'home_shift_types', leaves: 'home_shift_leaves', swaps: 'home_shift_swaps', payslips: 'home_payslips' }), EMPTY = Object.freeze({ days: [], types: [], leaves: [], swaps: [], payslips: [] });

function ShiftsSection({ client, demo, user, homeId, canWrite, onNavigate = () => {}, onNotify = () => {} }) {
  const { t: tr, date } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_shifts' });
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest(), today = todayRome(), ids = rows.map(r => r.id).sort().join();
  const [found, setFound] = useState(EMPTY), [chosen, setChosen] = useState(''), [month, setMonth] = useState(today.slice(0, 7)), [form, setForm] = useState(null), [week, setWeek] = useState(mondayOf(today));
  useEffect(() => { setFound(EMPTY); setChosen(''); setForm(null); setMonth(todayRome().slice(0, 7)); setWeek(mondayOf(todayRome())); }, [homeId, user?.id]);
  // I giorni dell'anno che si guarda (per ferie e ore), e comunque le prossime settimane.
  const year = month.slice(0, 4), span = [`${year}-01-01`, `${addMonth(today.slice(0, 7), -PAYSLIP_LIMITS.back)}-01`, today, week].sort()[0], until = [`${year}-12-31`, addDaysISO(today, 35), addDaysISO(week, 7)].sort().at(-1), from = addDaysISO(span, -9), to = addDaysISO(until, 9);
  const loadRest = useCallback(async () => {
    const fresh = begin(); if (demo || !client || !ids) return;
    const read = (table, refine = q => q) => selectIn((part, count) => refine(client.from(table).select('*', count ? { count: 'exact' } : undefined).in('shift_id', part)).order('id'), ids.split(','));
    const [days, types, leaves, swaps, payslips] = await Promise.all([read(TABLES.days, q => q.gte('on_date', from).lte('on_date', to)), read(TABLES.types), read(TABLES.leaves), read(TABLES.swaps), read(TABLES.payslips)]);
    if (!fresh()) return; const error = days.error || types.error || leaves.error || swaps.error || payslips.error; if (error) notifyNow(friendlyError(error, trNow), { error: true });
    setFound({ days: days.data || [], types: types.data || [], leaves: leaves.data || [], swaps: swaps.data || [], payslips: payslips.data || [] });
  }, [client, demo, ids, from, to, begin, notifyNow, trNow]);
  useEffect(() => { loadRest(); }, [loadRest]);

  // Le notti con i figli di chi ha due case, da vedere mentre si scrivono i turni.
  const [kids, setKids] = useState(NO_KIDS);
  useEffect(() => {
    let live = true; setKids(NO_KIDS); if (demo || !client || !user?.id) return undefined;
    (async () => {
      const q = client.from('home_custody').select('id,children,starts_on,ends_on,nights,here,parent_a,parent_b'), { data: plans } = await (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)).limit(6); if (!live || !plans?.length) return;
      const list = plans.map(p => p.id), [periods, changed] = await Promise.all([client.from('home_custody_periods').select('*').in('custody_id', list).limit(400), selectIn((part, count) => client.from('home_custody_days').select('id,custody_id,on_date,place', count ? { count: 'exact' } : undefined).in('custody_id', part).gte('on_date', from).lte('on_date', to).order('id'), list)]);
      if (live) setKids({ custody: withPeriods(plans, periods.data || []), days: changed.data || [] });
    })().catch(() => {});
    return () => { live = false; };
  }, [client, demo, homeId, user?.id, from, to]);
  // I figli della scuola e quando escono: per dire quando a casa non c'è nessuno di voi.
  const [school, setSchool] = useState(NO_SCHOOL), covers = useCovers({ client, demo, user, homeId, canWrite, onNotify, tr }), [cover, setCover] = useState(null), openCover = value => { setCover(value); setTimeout(() => document.getElementById('covers')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60); };
  useEffect(() => {
    let live = true; setSchool(NO_SCHOOL); setCover(null); if (demo || !client || !user?.id) return undefined;
    (async () => {
      const q = client.from('home_students').select('id,name').order('name').limit(12), { data: students } = await (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)); if (!live || !students?.length) return;
      const { data: slots } = await client.from('home_student_slots').select('starts,ends').eq('kind', 'school').in('student_id', students.map(s => s.id)).limit(200), at = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)), starts = (slots || []).map(s => s.starts).filter(Boolean), ends = (slots || []).map(s => s.ends).filter(Boolean);
      if (live) setSchool({ students, hours: starts.length && ends.length ? [Math.max(...starts.map(at)), Math.min(...ends.map(at))] : undefined });
    })().catch(() => {});
    return () => { live = false; };
  }, [client, demo, homeId, user?.id]);
  const people = useMemo(() => [...rows].sort((a, b) => a.who.localeCompare(b.who) || a.starts_on.localeCompare(b.starts_on)), [rows]), shift = people.find(p => p.id === chosen) || people[0] || null, types = shift ? typesOf(found.types, shift.id) : [];
  const full = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' }), long = iso => date(iso, { weekday: 'long', day: 'numeric', month: 'long' }), personName = p => (p.label ? `${p.who} (${p.label})` : p.who);

  // Scrivere, correggere ed eliminare una riga collegata: sigle, ferie, cambi.
  const put = (key, list) => setFound(f => ({ ...f, [key]: [...f[key].filter(x => !list.some(y => y.id === x.id)), ...list] }));
  const saveChild = async (key, id, value) => {
    if (demo) { const row = { created_at: new Date().toISOString(), ...(key === 'swaps' ? { closed_on: null } : key === 'payslips' ? { asked_on: null, settled_on: null } : {}), ...(id ? found[key].find(x => x.id === id) : { id: newId(), shift_id: shift.id }), ...value }; put(key, [row]); return row; }
    const { data, error } = id ? await client.from(TABLES[key]).update(value).eq('id', id).select('*').single() : await client.from(TABLES[key]).insert({ ...value, shift_id: shift.id }).select('*').single(); if (failed(error)) return null; put(key, [data]); return data;
  };
  const dropChild = (key, row, title) => saving(async () => {
    if (!demo && failed((await client.from(TABLES[key]).delete().eq('id', row.id)).error)) return;
    const before = found; setFound(f => ({ ...f, [key]: f[key].filter(x => x.id !== row.id) }));
    await notifyDeleted({ client, demo, table: TABLES[key], id: row.id, title, message: tr('roster.deleted', { name: title }), tr, onNotify, reload: loadRest, restore: () => setFound(before) });
  });
  // Giorni scritti tutti insieme. list: [{ on_date, slot, kind, code, note, extra_minutes }], oppure solo on_date per tornare al
  // solito. Restituisce true se è andata.
  const writeDays = async list => {
    const mine = new Map(found.days.filter(d => d.shift_id === shift.id).map(d => [d.on_date, d])), gone = list.filter(d => d.slot === undefined && mine.has(d.on_date)).map(d => mine.get(d.on_date).id), wanted = list.filter(d => d.slot !== undefined), fresh = wanted.filter(d => !mine.has(d.on_date)).map(d => ({ ...d, shift_id: shift.id })), groups = new Map(); let saved = [];
    for (const { on_date, ...value } of wanted.filter(d => mine.has(d.on_date))) { const key = JSON.stringify(value); groups.set(key, [...(groups.get(key) || []), mine.get(on_date)]); }
    if (demo) saved = [...fresh.map(d => ({ id: newId(), note: '', extra_minutes: 0, ...d })), ...[...groups].flatMap(([key, olds]) => olds.map(o => ({ ...o, ...JSON.parse(key) })))];
    else {
      const bad = error => { if (!failed(error)) return false; loadRest(); return true; };
      if (gone.length && bad((await client.from(TABLES.days).delete().in('id', gone)).error)) return false;
      for (const [key, olds] of groups) { const { data, error } = await client.from(TABLES.days).update(JSON.parse(key)).in('id', olds.map(o => o.id)).select('*'); if (bad(error)) return false; saved.push(...data); }
      if (fresh.length) { const { data, error } = await client.from(TABLES.days).insert(fresh).select('*'); if (bad(error)) return false; saved.push(...data); }
    }
    setFound(f => ({ ...f, days: [...f.days.filter(d => !gone.includes(d.id) && !saved.some(s => s.id === d.id)), ...saved] })); return true;
  };
  // Una persona nuova comincia con le sigle più comuni, agli orari del suo giro.
  const savePerson = (id, value) => saving(async () => {
    if (!id && rows.length >= SHIFT_LIMITS.people) { onNotify(tr('shifts.error.limit'), { error: true }); return; }
    const row = await save(id, value); if (!row) return;
    if (!id) {
      const list = firstTypes(tr, value.slots).map(type => ({ ...type, shift_id: row.id }));
      if (demo) put('types', list.map(type => ({ ...type, id: newId() }))); else { const { data, error } = await client.from(TABLES.types).insert(list).select('*'); if (!failed(error)) put('types', data); }
      setChosen(row.id);
    }
    setForm(null); onNotify(tr('shifts.saved', { name: row.who }));
  });
  const drop = p => remove(p, { title: p.who, question: tr('shifts.deleteConfirm', { name: p.who }), message: tr('shifts.deleted', { name: p.who }), confirmLabel: tr('shifts.delete') });

  const table = shiftWeek(rows, found.days, week), together = useMemo(() => nextTogether(rows, found.days, today), [rows, found.days, today]), several = new Set(rows.map(r => r.who.toLowerCase())).size > 1, hasKids = school.students.length > 0 || kids.custody.length > 0, kidNames = (school.students.length ? school.students.map(s => s.name) : kids.custody.map(c => c.children)).join(', ').slice(0, 80);
  // Quando i figli sono qui e chi ha i turni segnati è tutto al lavoro.
  const alone = useMemo(() => (hasKids && several ? nobodyHome(rows, found.days, today, { school: school.hours }).filter(w => !kidsAway(kids.custody, kids.days, school.students, w.on_date)) : []), [hasKids, several, rows, found.days, today, school, kids]);
  const cell = (row, d) => { const info = dayInfo(row, found.types, found.days, d.date); if (!info) return <span className="muted">—</span>; const { on } = info; return <span className={`shift-cell${works(on) ? ' shift-on' : ''}`}>{on.from ? `${on.from}–${on.to}` : on.kind === 'rest' ? tr('shifts.free') : tr('roster.kind.' + on.kind)}{on.kind === 'oncall' && <small>{tr('roster.kind.oncall')}</small>}{on.change?.note && <small>{on.change.note}</small>}</span>; };
  const nights = useMemo(() => (shift ? kidNights(kids.custody, kids.days, shift.who, `${month}-01`, `${month}-31`) : new Map()), [kids, shift, month]);
  const common = { shift, types, nights, found, month, today, writable, working, saving, onNotify, onMonth: setMonth };
  return <div className="extra-main roster">
    <div className="page-heading"><div><div className="eyebrow">{tr('roster.eyebrow')}</div><h1>{tr('nav.shifts')}</h1><p>{tr('roster.help')}</p></div></div>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('shifts.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {people.length > 0 && <div className="roster-people" role="group" aria-label={tr('roster.people')}>{people.map(p => <button key={p.id} type="button" className={`btn ${p.id === shift.id ? 'btn-primary' : 'btn-soft'}`} aria-pressed={p.id === shift.id} onClick={() => { setChosen(p.id); setForm(null); }}>{personName(p)}</button>)}{writable && !form && <button type="button" className="btn btn-soft" onClick={() => setForm({ id: null })}><Plus size={15} /> {tr('shifts.add')}</button>}</div>}
      {form && !form.id && <section className="panel extra-panel shifts"><PersonForm onSave={savePerson} onCancel={() => setForm(null)} today={today} working={working} onNotify={onNotify} /></section>}
      {!people.length && !form && <section className="panel extra-panel shifts"><h2><BriefcaseBusiness size={19} aria-hidden="true" /> {tr('roster.emptyTitle')}</h2><p>{tr(writable ? 'roster.empty' : 'shifts.none')}</p>{writable && <button type="button" className="btn btn-primary" onClick={() => setForm({ id: null })}><Plus size={16} /> {tr('shifts.add')}</button>}</section>}
      {shift && <div key={shift.id} className="roster-one">
        <ShiftMonth {...common} onWrite={writeDays} />
        <div className="extra-layout"><Hours {...common} />
          <Payslip key={month} {...common} onSave={(id, value) => saveChild('payslips', id, value)} onDrop={(row, title) => dropChild('payslips', row, title)} />
          <Leaves {...common} onSave={(id, value) => saveChild('leaves', id, value)} onDrop={(row, title) => dropChild('leaves', row, title)} />
          <Swaps {...common} onSave={(id, value) => saveChild('swaps', id, value)} onDrop={(row, title) => dropChild('swaps', row, title)} />
          <section className="panel extra-panel shifts" aria-labelledby="roster-setup"><h2 id="roster-setup"><Pencil size={18} aria-hidden="true" /> {tr('roster.setup')}</h2>
            <p>{[personName(shift), shift.roster ? tr('roster.everyMonth') : isWeekly(shift) ? tr('shifts.weeks', { count: shift.slots.length / 7 }) : tr('shifts.everyDays', { count: shift.slots.length }), tr('shifts.since', { date: full(shift.starts_on) }), shift.ends_on && tr('shifts.till', { date: full(shift.ends_on) })].filter(Boolean).join(' · ')}</p>
            {form?.id === shift.id ? <PersonForm shift={shift} onSave={savePerson} onCancel={() => setForm(null)} today={today} working={working} onNotify={onNotify} />
              : writable && <div className="extra-buttons"><button type="button" className="btn btn-soft" aria-label={tr('shifts.editNamed', { name: shift.who })} onClick={() => setForm({ id: shift.id })}><Pencil size={15} /> {tr('shifts.edit')}</button><button type="button" className="btn btn-soft" aria-label={tr('shifts.deleteNamed', { name: shift.who })} onClick={() => drop(shift)}><Trash2 size={15} /> {tr('shifts.delete')}</button></div>}
            <Types {...common} onSave={(id, value) => saveChild('types', id, value)} onDrop={(row, title) => dropChild('types', row, title)} /></section></div></div>}
      {several && <section className="panel extra-panel shifts" aria-labelledby="roster-all"><h2 id="roster-all"><UsersRound size={19} aria-hidden="true" /> {tr('roster.together')}</h2>
        {together.length ? <ul className="roster-together">{together.slice(0, 8).map(d => <li key={d.date}><b>{long(d.date)}</b><span>{d.whole ? tr('roster.wholeDay') : d.windows.filter(w => w.minutes >= 180).map(w => tr('roster.window', { from: w.from, to: w.to })).join(', ')}</span></li>)}</ul> : <p className="muted">{tr('roster.neverTogether')}</p>}
        {alone.length > 0 && <><h3 className="covers-alone">{tr('covers.aloneTitle')}</h3><p className="muted">{tr('covers.aloneHelp')}</p><ul className="covers-list">{alone.slice(0, 8).map(w => { const { yes, asked } = coverFor(covers.rows, w); return <li key={w.id}><span><b>{long(w.on_date)}</b> · {tr('covers.times', { from: w.starts_at, to: w.ends_at })}{(yes || asked) && <small className={yes ? 'covers-yes' : ''}>{yes ? tr('covers.there', { who: yes.who, from: hm(yes.starts_at), to: hm(yes.ends_at) }) : tr('covers.askedTo', { who: asked.who })}</small>}</span>{writable && !yes && !asked && covers.missing !== true && <button type="button" className="btn btn-soft" aria-label={`${tr('covers.askSomeone')}: ${long(w.on_date)}, ${w.starts_at}`} onClick={() => openCover({ on_date: w.on_date, starts_at: w.starts_at, ends_at: w.ends_at })}><Baby size={15} /> {tr('covers.askSomeone')}</button>}</li>; })}</ul></>}
        <div className="income-month"><button type="button" className="icon-button" aria-label={tr('shifts.previous')} title={tr('shifts.previous')} onClick={() => setWeek(w => addDaysISO(w, -7))}><ChevronLeft size={18} /></button><h3 aria-live="polite">{tr('shifts.weekFrom', { date: full(week) })}</h3><button type="button" className="icon-button" aria-label={tr('shifts.next')} title={tr('shifts.next')} onClick={() => setWeek(w => addDaysISO(w, 7))}><ChevronRight size={18} /></button></div>
        {table.length > 0 && <div className="table-scroll" tabIndex={0} role="region" aria-label={tr('shifts.week')}><table className="shift-table"><thead><tr><th scope="col">{tr('shifts.person')}</th>{table[0].days.map(d => <th key={d.date} scope="col">{date(d.date, { weekday: 'short', day: 'numeric' })}</th>)}</tr></thead><tbody>{table.map(({ shift: row, days }) => <tr key={row.id}><th scope="row">{row.who}{row.label && <small>{row.label}</small>}</th>{days.map(d => <td key={d.date} className={d.date === today ? 'shift-today' : ''}>{cell(row, d)}</td>)}</tr>)}</tbody></table></div>}</section>}
      {covers.missing !== true && (covers.rows.length > 0 || (rows.length > 0 && hasKids)) && <Covers client={client} demo={demo} user={user} covers={covers} today={today} kids={kidNames} draft={cover} onDraft={setCover} onNotify={onNotify} />}
      {rows.length > 0 && <div className="extra-buttons"><button type="button" className="btn btn-soft" onClick={() => onNavigate('school')}><GraduationCap size={16} /> {tr('roster.toSchool')}</button><button type="button" className="btn btn-soft" onClick={() => onNavigate('custody')}><House size={16} /> {tr('roster.toCustody')}</button></div>}</>)}
  </div>;
}

// I testi arrivano quando si apre la pagina: quelli dei turni servono anche alla scuola, gli altri solo qui.
export default withSection('shifts', withSection('roster', withSection('covers', withSection('payslip', ShiftsSection))));
