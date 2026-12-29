'use client';
// Scuola e attività dei figli (scelta dell'utente del 25 dicembre 2026, giro 13; migrate_v92): la settimana
// con chi accompagna e chi va a prendere (anche solo per un giorno), l'orario, sport e corsi, verifiche,
// gite e chiusure. I figli non hanno bisogno di un account. L'avviso lo manda lib/school-alerts.mjs.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { GraduationCap, CalendarDays, CalendarClock, Dumbbell, ChevronLeft, ChevronRight, Plus, Pencil, Trash2, Check, RotateCcw, Info, Backpack, Car, House } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { readFailed } from './read-state';
import { askConfirm } from './ConfirmDialog';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome, addDaysISO } from '../lib/dates.mjs';
import { selectAll, selectIn } from '../lib/select-all.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { lazyPart } from './lazy-part';
import { rideParents, withPeriods } from '../lib/custody.mjs';
import { STUDENT_LEVELS } from '../lib/lessons.mjs';
import { EVENT_KINDS, REMIND_DAYS, SCHOOL_LIMITS, WEEKDAYS, dayOf, eventGroups, hour, knownPeople, mondayOf, normalizeEvent, normalizeRide, normalizeSlot, normalizeStudent, subjectList } from '../lib/school.mjs';

// Chi va a prendere i figli quando qualcuno lavora (27 dicembre 2026), scaricato con la sezione. I turni e i figli con due case
// hanno la loro pagina dal 28 dicembre.
const ShiftProblems = lazyPart(() => import('./ShiftProblems'));
// Le lezioni ora per ora e gli esami (29 dicembre 2026, giro 22).
const Lessons = lazyPart(() => import('./Lessons'));
// I compiti (29 dicembre 2026, giro 24).
const Homework = lazyPart(() => import('./Homework'));
const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const blankStudent = () => ({ id: null, name: '', school: '', class_name: '', contact: '', term_start: '', term_end: '', level: 'school', course: '', notes: '' });
const EMPTY = { students: [], slots: [], rides: [], events: [] };
// 21 dicembre 2026 è un lunedì: da qui i nomi dei giorni nella lingua scelta.
const dayDate = weekday => addDaysISO('2026-12-21', weekday - 1);

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function SchoolSection({ client, demo, user, homeId, canWrite, members = [], former = [], onNavigate = () => {}, onNotify = () => {} }) {
  const { t: tr, date } = useLanguage();
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), beginLoad = useLatestRequest();
  const [data, setData] = useState(EMPTY), [loading, setLoading] = useState(!demo), [missing, setMissing] = useState(null), [working, setWorking] = useState(false);
  const [who, setWho] = useState(''), [form, setForm] = useState(null);
  const today = todayRome(), [week, setWeek] = useState(() => mondayOf(todayRome()));
  const writable = demo || canWrite;
  const day = iso => date(iso, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }), weekdayName = n => date(dayDate(n), { weekday: 'long' });

  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id) { setLoading(false); return; }
    setLoading(true);
    const scope = query => (homeId ? query.eq('home_id', homeId) : query.eq('user_id', user.id).is('home_id', null));
    const kids = await selectAll(count => scope(client.from('home_students').select('*', count ? { count: 'exact' } : undefined)).order('id'));
    const ids = (kids.data || []).map(s => s.id), read = (table, refine = q => q) => (ids.length ? selectIn((part, count) => refine(client.from(table).select('*', count ? { count: 'exact' } : undefined).in('student_id', part)).order('id'), ids) : { data: [] });
    const [slots, rides, events] = kids.error ? [{}, {}, {}] : await Promise.all([read('home_student_slots'), read('home_student_rides'), read('home_student_events')]);
    if (!fresh()) return;
    setLoading(false);
    const error = kids.error || slots.error || rides.error || events.error;
    if (error) { if (MISSING_TABLE.has(error.code)) setMissing(true); else { setMissing(readFailed); notifyNow(friendlyError(error, trNow), { error: true }); } return; }
    setMissing(false); setData({ students: kids.data || [], slots: slots.data || [], rides: rides.data || [], events: events.data || [] });
  }, [client, demo, homeId, user?.id, beginLoad, notifyNow, trNow]);
  useEffect(() => { setMissing(null); setData(EMPTY); setForm(null); setWho(''); load(); }, [load]);

  // Figli con due case: chi li ha quel giorno li accompagna (lib/custody.mjs), se nel calendario è scritto così. Senza, la pagina resta com'è.
  const [homes, setHomes] = useState({ custody: [], days: [] });
  useEffect(() => {
    let live = true; setHomes({ custody: [], days: [] }); if (demo || !client || !user?.id) return undefined;
    (async () => {
      const q = client.from('home_custody').select('id,children,starts_on,ends_on,nights,parent_a,parent_b,rides').eq('rides', true), { data: plans } = await (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)).limit(6); if (!live || !plans?.length) return;
      const ids = plans.map(p => p.id), [periods, changed] = await Promise.all([client.from('home_custody_periods').select('*').in('custody_id', ids).limit(400), client.from('home_custody_days').select('id,custody_id,on_date,place').in('custody_id', ids).gte('on_date', addDaysISO(week, -1)).lte('on_date', addDaysISO(week, 7)).limit(100)]);
      if (live) setHomes({ custody: withPeriods(plans, periods.data || []), days: changed.data || [] });
    })().catch(() => {});
    return () => { live = false; };
  }, [client, demo, homeId, user?.id, week]);
  const parentOf = useMemo(() => rideParents(homes.custody, homes.days), [homes]);
  const students = useMemo(() => [...data.students].sort((a, b) => a.name.localeCompare(b.name)), [data.students]);
  const shown = useMemo(() => (who ? students.filter(s => s.id === who) : students), [students, who]);
  const nameOf = id => students.find(s => s.id === id)?.name || '', people = useMemo(() => knownPeople(data.slots, data.rides), [data.slots, data.rides]);
  const days = useMemo(() => WEEKDAYS.map(n => { const iso = addDaysISO(week, n - 1); return { iso, items: dayOf(shown, { ...data, parentOf }, iso) }; }), [shown, data, parentOf, week]);
  const events = useMemo(() => eventGroups(data.events.filter(e => shown.some(s => s.id === e.student_id)), today), [data.events, shown, today]);
  const failed = error => { if (error) onNotify(friendlyError(error, tr), { error: true }); return Boolean(error); };
  const put = (key, rows) => setData(d => ({ ...d, [key]: [...d[key].filter(x => !rows.some(r => r.id === x.id)), ...rows] }));
  const set = patch => setForm(f => ({ ...f, ...patch }));
  const refuse = key => { onNotify(tr(key), { error: true }); };
  async function saving(work) { if (!writable || working) return; setWorking(true); try { await work(); } finally { setWorking(false); } }
  // Inserisce o aggiorna: nella prova resta tutto nella pagina.
  async function write(table, id, value, extra) {
    if (demo) return { data: (id ? [{ ...data[KEY[table]].find(r => r.id === id), ...value }] : (Array.isArray(extra) ? extra : [extra]).map(more => ({ ...value, ...more, id: uid() }))) };
    return id ? client.from(table).update(value).eq('id', id).select('*') : client.from(table).insert((Array.isArray(extra) ? extra : [extra]).map(more => ({ ...value, ...more }))).select('*');
  }

  const saveStudent = event => { event.preventDefault(); saving(async () => {
    const result = normalizeStudent(form, students);
    if (result.error) return refuse(result.error);
    if (!form.id && students.length >= SCHOOL_LIMITS.students) return refuse('school.error.limit');
    const { data: rows, error } = await write('home_students', form.id, result.value, { user_id: user?.id, home_id: homeId || null });
    if (failed(error)) return undefined;
    put('students', rows); setForm(null); onNotify(tr('school.saved', { title: result.value.name })); return undefined;
  }); };
  const saveSlot = event => { event.preventDefault(); saving(async () => {
    const taken = data.slots.filter(s => s.kind === 'school' && s.student_id === form.student_id && s.id !== form.id).map(s => s.weekday), result = normalizeSlot(form, taken);
    if (result.error) return refuse(result.error);
    if (!form.id && data.slots.filter(s => s.student_id === form.student_id).length + result.weekdays.length > SCHOOL_LIMITS.slots) return refuse('school.error.limit');
    const { data: rows, error } = form.id ? await write('home_student_slots', form.id, { ...result.value, weekday: result.weekdays[0] })
      : await write('home_student_slots', null, { ...result.value, kind: form.kind, student_id: form.student_id }, result.weekdays.map(weekday => ({ weekday })));
    if (failed(error)) return undefined;
    // Spostata a un altro giorno, i suoi cambi non valgono più (li toglie anche il database).
    if (form.id && form.weekday !== result.weekdays[0]) setData(d => ({ ...d, rides: d.rides.filter(r => r.slot_id !== form.id) }));
    put('slots', rows); setForm(null); onNotify(tr('school.saved', { title: result.value.title || tr('school.lessons') })); return undefined;
  }); };
  const saveEvent = event => { event.preventDefault(); saving(async () => {
    const result = normalizeEvent(form), targets = form.student_id ? [form.student_id] : students.map(s => s.id);
    if (result.error) return refuse(result.error);
    if (!form.id && targets.some(id => data.events.filter(e => e.student_id === id).length >= SCHOOL_LIMITS.events)) return refuse('school.error.limit');
    const { data: rows, error } = await write('home_student_events', form.id, result.value, targets.map(student_id => ({ student_id, done_on: null })));
    if (failed(error)) return undefined;
    put('events', rows); setForm(null); onNotify(tr('school.saved', { title: result.value.title })); return undefined;
  }); };
  // Le verifiche lette dal registro insieme ai compiti (HomeworkSheet.jsx).
  async function addTests(student_id, list) {
    // «Verifica: Scienze: sulle cellule», non due volte la parola «verifica».
    const label = tr('school.kind.test').toLowerCase(), short = text => { const [first, ...rest] = text.split(' '); return rest.length && first.toLowerCase().replace(/[:.]$/, '') === label ? rest.join(' ') : text; };
    const values = []; for (const t of list) { const result = normalizeEvent({ kind: 'test', title: [t.subject, short(t.title)].filter(Boolean).join(': ').slice(0, SCHOOL_LIMITS.eventTitle), on_date: t.due_on, remind_days: '1' }); if (result.error) { refuse(result.error); return false; } values.push(result.value); }
    if (data.events.filter(e => e.student_id === student_id).length + values.length > SCHOOL_LIMITS.events) { refuse('school.error.limit'); return false; }
    const { data: rows, error } = demo ? { data: values.map(v => ({ ...v, id: uid(), student_id, done_on: null })) } : await client.from('home_student_events').insert(values.map(v => ({ ...v, student_id, done_on: null }))).select('*'); if (failed(error)) return false;
    put('events', rows); return true;
  }
  // Il cambio di un giorno; uguale al solito, non serve più.
  async function setRide(item, value) {
    const usual = !value || (value.takes === (item.slot.takes || '') && value.collects === (item.slot.collects || ''));
    if (usual) {
      if (item.ride && !demo && failed((await client.from('home_student_rides').delete().eq('id', item.ride.id)).error)) return;
      if (item.ride) setData(d => ({ ...d, rides: d.rides.filter(r => r.id !== item.ride.id) }));
    } else {
      const row = { student_id: item.student.id, slot_id: item.slot.id, on_date: item.date, ...value };
      const { data: rows, error } = demo ? { data: [{ ...row, id: item.ride?.id || uid() }] } : await client.from('home_student_rides').upsert(row, { onConflict: 'slot_id,on_date' }).select('*');
      if (failed(error)) return;
      put('rides', rows);
    }
    setForm(null); onNotify(tr(usual ? 'school.rideUsual' : 'school.rideSaved', { date: day(item.date) }));
  }
  const saveRide = (event, item) => { event.preventDefault(); saving(() => setRide(item, normalizeRide(form))); };

  async function setDone(row, on, undoing = false) {
    if (!writable) return;
    if (!demo && failed((await client.from('home_student_events').update({ done_on: on }).eq('id', row.id)).error)) return;
    put('events', [{ ...row, done_on: on }]);
    if (!on) { onNotify(tr('school.reopened', { title: row.title })); return; }
    onNotify(tr('school.doneSaved', { title: row.title }), undoing ? undefined : { action: { text: tr('undo.action'), label: tr('undo.action'), run: () => setDone(row, null) } });
  }
  async function remove(table, row, title, question) {
    if (!writable || !(await askConfirm(question, { danger: true, confirmLabel: tr('school.delete') }))) return;
    if (!demo && failed((await client.from(table).delete().eq('id', row.id)).error)) return;
    const before = data, key = KEY[table], own = x => x.id === row.id || x.student_id === row.id || x.slot_id === row.id;
    setData(d => ({ students: d.students.filter(x => !own(x)), slots: d.slots.filter(x => !own(x)), rides: d.rides.filter(x => !own(x)), events: d.events.filter(x => !own(x)), [key]: d[key].filter(x => x.id !== row.id) }));
    setForm(null); if (who === row.id) setWho('');
    await notifyDeleted({ client, demo, table, id: row.id, title, message: tr('school.deleted', { title }), tr, onNotify, reload: load, restore: () => setData(before) });
  }

  const cancel = <button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('school.cancel')}</button>;
  const buttons = <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('school.save')}</button>{cancel}</div>;
  const text = (key, label, max, more = {}) => <Field label={tr(label)}><input maxLength={max} value={form[key]} onChange={e => set({ [key]: e.target.value })} {...more} /></Field>;
  const input = (key, label, type) => <Field label={tr(label)}><input type={type} value={form[key]} onChange={e => set({ [key]: e.target.value })} /></Field>;
  const rideFields = () => <div className="extra-row">{text('takes', 'school.takes', SCHOOL_LIMITS.person, { list: 'school-people', autoComplete: 'off' })}{text('collects', 'school.collects', SCHOOL_LIMITS.person, { list: 'school-people', autoComplete: 'off' })}</div>;
  const rides = item => [item.takes && tr('school.takesShown', { person: item.takes }), item.collects && tr('school.collectsShown', { person: item.collects })].filter(Boolean).join(' · ');
  const times = item => [hour(item.starts ?? item.time), hour(item.ends)].filter(Boolean).join('–');

  const studentForm = () => <form className="extra-form school-form" onSubmit={saveStudent}>
    <h3>{tr(form.id ? 'school.editStudent' : 'school.addStudent')}</h3>
    <div className="extra-row">{text('name', 'school.name', SCHOOL_LIMITS.name, { required: true })}<Field label={tr('school.level')}><select value={form.level} onChange={e => set({ level: e.target.value })}>{STUDENT_LEVELS.map(k => <option key={k} value={k}>{tr('school.level.' + k)}</option>)}</select></Field></div>
    <div className="extra-row">{text('school', form.level === 'university' ? 'school.university' : 'school.school', SCHOOL_LIMITS.school)}{form.level === 'university' && text('course', 'school.course', SCHOOL_LIMITS.course)}{text('class_name', form.level === 'university' ? 'school.year' : 'school.class', SCHOOL_LIMITS.className)}</div>
    {text('contact', 'school.contact', SCHOOL_LIMITS.contact)}
    <div className="extra-row">{input('term_start', 'school.termStart', 'date')}{input('term_end', 'school.termEnd', 'date')}</div>
    <small className="muted">{tr('school.termHelp')}</small>
    {text('notes', 'school.notes', SCHOOL_LIMITS.notes)}{buttons}</form>;
  const slotForm = () => <form className="extra-form school-form" onSubmit={saveSlot}>
    <h4>{tr(form.kind === 'school' ? (form.id ? 'school.editDay' : 'school.addDay') : form.id ? 'school.editActivity' : 'school.addActivity')}</h4>
    {form.kind === 'activity' && text('title', 'school.activity', SCHOOL_LIMITS.title, { required: true, minLength: 2, placeholder: tr('school.activityPlaceholder') })}
    {form.id ? <Field label={tr('school.weekday')}><select value={form.weekdays[0]} onChange={e => set({ weekdays: [Number(e.target.value)] })}>{WEEKDAYS.map(n => <option key={n} value={n}>{weekdayName(n)}</option>)}</select></Field>
      : <fieldset className="school-weekdays"><legend>{tr('school.weekdays')}</legend>{WEEKDAYS.map(n => <label key={n} className="extra-toggle"><input type="checkbox" checked={form.weekdays.includes(n)} onChange={e => set({ weekdays: e.target.checked ? [...form.weekdays, n] : form.weekdays.filter(x => x !== n) })} />{weekdayName(n)}</label>)}</fieldset>}
    <div className="extra-row">{input('starts', 'school.starts', 'time')}{input('ends', 'school.ends', 'time')}</div>
    {form.kind === 'school' ? text('subjects', 'school.subjects', SCHOOL_LIMITS.subjects, { placeholder: tr('school.subjectsPlaceholder') }) : text('place', 'school.place', SCHOOL_LIMITS.place)}
    {text('bring', 'school.bring', SCHOOL_LIMITS.bring, { placeholder: tr('school.bringPlaceholder') })}{rideFields()}
    {form.kind === 'activity' && <div className="extra-row">{input('from_on', 'school.from', 'date')}{input('until_on', 'school.until', 'date')}</div>}{buttons}</form>;
  const eventForm = () => <form className="extra-form school-form" onSubmit={saveEvent}>
    <h4>{tr(form.id ? 'school.editEvent' : 'school.addEvent')}</h4>
    <div className="extra-row">
      {students.length > 1 && !form.id && <Field label={tr('school.forWhom')}><select value={form.student_id} onChange={e => set({ student_id: e.target.value })}>{students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}<option value="">{tr('school.everyone')}</option></select></Field>}
      <Field label={tr('school.kind')}><select value={form.kind} onChange={e => set({ kind: e.target.value })}>{EVENT_KINDS.map(k => <option key={k} value={k}>{tr('school.kind.' + k)}</option>)}</select></Field>
    </div>
    {text('title', 'school.what', SCHOOL_LIMITS.eventTitle, { required: true, minLength: 2, placeholder: tr('school.whatPlaceholder.' + form.kind) })}
    <div className="extra-row"><Field label={tr('school.date')}><input type="date" required value={form.on_date} onChange={e => set({ on_date: e.target.value })} /></Field>
      {['trip', 'closed', 'other'].includes(form.kind) && input('until_on', 'school.untilDay', 'date')}{form.kind !== 'closed' && input('at_time', 'school.time', 'time')}</div>
    {form.kind !== 'closed' && text('place', 'school.place', SCHOOL_LIMITS.place)}
    {form.kind === 'exam' && <div className="extra-row"><Field label={tr('school.credits')}><input type="number" inputMode="numeric" min="1" max={SCHOOL_LIMITS.credits} value={form.credits} onChange={e => set({ credits: e.target.value })} /></Field>{text('grade', 'school.grade', SCHOOL_LIMITS.grade, { placeholder: tr('school.gradePlaceholder') })}</div>}
    {form.kind !== 'closed' && text('bring', 'school.bring', SCHOOL_LIMITS.eventBring)}
    {form.kind === 'closed' && <label className="extra-toggle"><input type="checkbox" checked={form.stops_activities} onChange={e => set({ stops_activities: e.target.checked })} />{tr('school.stopsActivities')}</label>}
    <Field label={tr('school.remind')}><select value={form.remind_days} onChange={e => set({ remind_days: e.target.value })}><option value="">{tr('school.remind.none')}</option>{REMIND_DAYS.map(n => <option key={n} value={String(n)}>{n === 0 ? tr('school.remind.same') : tr('school.remind.days', { count: n })}</option>)}</select></Field>
    {text('notes', 'school.notes', SCHOOL_LIMITS.notes)}{buttons}</form>;

  const lastSchool = id => data.slots.filter(s => s.student_id === id && s.kind === 'school').sort((a, b) => a.weekday - b.weekday).at(-1);
  function newSlot(student, kind) {
    const last = kind === 'school' ? lastSchool(student.id) : null, taken = data.slots.filter(s => s.student_id === student.id && s.kind === 'school').map(s => s.weekday);
    const first = kind === 'school' ? [1, 2, 3, 4, 5].filter(n => !taken.includes(n)) : [];
    setForm({ type: 'slot', id: null, student_id: student.id, kind, title: '', weekdays: last ? first.slice(0, 1) : first, starts: hour(last?.starts), ends: hour(last?.ends), subjects: '', place: '', bring: '', takes: last?.takes || '', collects: last?.collects || '', from_on: '', until_on: '' });
  }
  const editSlot = s => setForm({ type: 'slot', id: s.id, student_id: s.student_id, kind: s.kind, weekday: s.weekday, title: s.title, weekdays: [s.weekday], starts: hour(s.starts), ends: hour(s.ends), subjects: s.subjects || '', place: s.place || '', bring: s.bring || '', takes: s.takes || '', collects: s.collects || '', from_on: s.from_on || '', until_on: s.until_on || '' });
  const newEvent = (preset = {}) => setForm({ type: 'event', id: null, student_id: who || students[0].id, kind: 'test', title: '', on_date: '', until_on: '', at_time: '', place: '', credits: '', grade: '', bring: '', remind_days: '1', stops_activities: false, notes: '', ...preset });
  // Un appello si scrive nel modulo degli appuntamenti: ci si arriva dalle lezioni.
  const newExam = student => { newEvent({ student_id: student.id, kind: 'exam', remind_days: '7' }); setTimeout(() => document.getElementById('school-events')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60); };
  async function setGrade(row, value) { if (!writable || (!demo && failed((await client.from('home_student_events').update(value).eq('id', row.id)).error))) return false; put('events', [{ ...row, ...value }]); return true; }
  const editEvent = e => setForm({ type: 'event', id: e.id, student_id: e.student_id, kind: e.kind, title: e.title, on_date: e.on_date, until_on: e.until_on || '', at_time: hour(e.at_time), place: e.place || '', credits: e.credits ?? '', grade: e.grade || '', bring: e.bring || '', remind_days: e.remind_days === null ? '' : String(e.remind_days), stops_activities: Boolean(e.stops_activities), notes: e.notes || '' });
  const is = (type, id) => form?.type === type && form.id === id;

  const weekItem = item => {
    const title = item.type === 'event' ? `${tr('school.kind.' + item.sub)}: ${item.title}` : item.type === 'school' ? tr('school.lessons') : item.title, label = { title: students.length > 1 ? `${title}, ${item.student.name}` : title, date: day(item.date) };
    return <li key={item.id} className={`school-item school-${item.type}${item.done ? ' school-done' : ''}`}>
      <div className="school-line"><span className="school-time">{times(item) || tr('school.allDay')}</span><div>
        <b>{shown.length > 1 ? `${item.student.name} · ` : ''}{title}</b>
        {item.subjects?.length > 0 && <small>{item.subjects.join(', ')}</small>}{item.place && <small>{item.place}</small>}
        {item.bring && <small><Backpack size={13} aria-hidden="true" /> {tr('school.bringShown', { what: item.bring })}</small>}
        {item.type !== 'event' && (rides(item) || item.ride) && <small><Car size={13} aria-hidden="true" /> {rides(item) || tr('school.alone')}{item.ride && <> <span className="extra-pill">{tr('school.onlyToday')}</span></>}</small>}</div>
        {item.type !== 'event' && writable && !is('ride', item.id) && <button type="button" className="btn btn-soft" aria-label={tr('school.changeNamed', label)} onClick={() => setForm({ type: 'ride', id: item.id, takes: item.takes, collects: item.collects })}>{tr('school.change')}</button>}</div>
      {is('ride', item.id) && <form className="extra-form school-form" onSubmit={e => saveRide(e, item)}><h4>{tr('school.changeTitle', { date: day(item.date) })}</h4>{rideFields()}
        <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('school.save')}</button>{item.ride && <button type="button" className="btn btn-soft" disabled={working} onClick={() => saving(() => setRide(item, null))}><RotateCcw size={14} /> {tr('school.usual')}</button>}{cancel}</div></form>}
    </li>;
  };
  const eventRow = (e, past = false) => <li key={e.id} className="school-event">
    <div className="school-line"><div><b>{e.title}</b><small><span className="extra-pill">{tr('school.kind.' + e.kind)}</span> {[students.length > 1 ? nameOf(e.student_id) : '', e.until_on ? tr('school.range', { from: day(e.on_date), to: day(e.until_on) }) : day(e.on_date), hour(e.at_time), e.place, e.credits && tr('school.creditsShown', { count: e.credits }), e.grade && tr('school.gradeShown', { grade: e.grade })].filter(Boolean).join(' · ')}</small>
      {e.bring && <small><Backpack size={13} aria-hidden="true" /> {tr('school.bringShown', { what: e.bring })}</small>}{e.notes && <small>{e.notes}</small>}</div>
    {writable && <div className="extra-buttons">
      {e.done_on ? <button type="button" className="icon-button" aria-label={tr('school.reopenNamed', { title: e.title })} title={tr('school.reopen')} onClick={() => setDone(e, null)}><RotateCcw size={16} /></button>
        : e.kind !== 'closed' && !past && <button type="button" className="icon-button" aria-label={tr('school.doneNamed', { title: e.title })} title={tr('school.done')} onClick={() => setDone(e, today)}><Check size={16} /></button>}
      {(!past || e.kind === 'exam') && <button type="button" className="icon-button" aria-label={tr('school.editNamed', { title: e.title })} title={tr('school.edit')} onClick={() => editEvent(e)}><Pencil size={16} /></button>}
      <button type="button" className="icon-button danger" aria-label={tr('school.deleteNamed', { title: e.title })} title={tr('school.delete')} onClick={() => remove('home_student_events', e, e.title, tr('school.deleteConfirm', { title: e.title }))}><Trash2 size={16} /></button></div>}</div>
    {is('event', e.id) && eventForm()}</li>;
  const slotRow = s => {
    const title = s.kind === 'school' ? weekdayName(s.weekday) : `${s.title} · ${weekdayName(s.weekday)}`;
    return <li key={s.id} className="school-event"><div className="school-line"><div><b className="school-slot">{title}</b>
      <small>{[times(s), subjectList(s.subjects).join(', '), s.place, s.from_on || s.until_on ? [s.from_on && tr('school.fromShown', { date: day(s.from_on) }), s.until_on && tr('school.untilShown', { date: day(s.until_on) })].filter(Boolean).join(' ') : ''].filter(Boolean).join(' · ')}</small>
      {s.bring && <small>{tr('school.bringShown', { what: s.bring })}</small>}{rides(s) && <small>{rides(s)}</small>}</div>
      {writable && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('school.editNamed', { title })} title={tr('school.edit')} onClick={() => editSlot(s)}><Pencil size={16} /></button>
        <button type="button" className="icon-button danger" aria-label={tr('school.deleteNamed', { title })} title={tr('school.delete')} onClick={() => remove('home_student_slots', s, title, tr('school.deleteConfirm', { title }))}><Trash2 size={16} /></button></div>}</div>
      {is('slot', s.id) && slotForm()}</li>;
  };
  const studentPanel = student => {
    const mine = data.slots.filter(s => s.student_id === student.id).sort((a, b) => a.weekday - b.weekday || hour(a.starts).localeCompare(hour(b.starts)) || a.title.localeCompare(b.title));
    const lessons = mine.filter(s => s.kind === 'school'), activities = mine.filter(s => s.kind === 'activity'), adding = form?.type === 'slot' && !form.id && form.student_id === student.id;
    return <section key={student.id} className="panel extra-panel" aria-labelledby={`school-${student.id}`}>
      <div className="school-week-head"><h2 id={`school-${student.id}`}><GraduationCap size={19} /> {student.name}</h2>
        {writable && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('school.editNamed', { title: student.name })} title={tr('school.edit')} onClick={() => setForm({ type: 'student', ...Object.fromEntries(Object.keys(blankStudent()).map(k => [k, student[k] ?? ''])) })}><Pencil size={16} /></button>
          <button type="button" className="icon-button danger" aria-label={tr('school.deleteNamed', { title: student.name })} title={tr('school.delete')} onClick={() => remove('home_students', student, student.name, tr('school.deleteStudentConfirm', { name: student.name }))}><Trash2 size={16} /></button></div>}</div>
      {is('student', student.id) && studentForm()}
      <p className="muted">{[student.school, student.course, student.class_name].filter(Boolean).join(' · ') || tr('school.noSchool')}</p>
      {student.contact && <p>{student.contact}</p>}{student.notes && <p className="muted">{student.notes}</p>}
      {/* All'università i giorni di scuola non ci sono: l'orario è quello delle lezioni. */}
      {(student.level !== 'university' || lessons.length > 0) && <><h3>{tr('school.timetable')}</h3>{lessons.length ? <ul className="school-list">{lessons.map(slotRow)}</ul> : <p className="muted">{tr('school.noLessons')}</p>}</>}
      <h3><Dumbbell size={16} aria-hidden="true" /> {tr('school.activities')}</h3>{activities.length ? <ul className="school-list">{activities.map(slotRow)}</ul> : <p className="muted">{tr('school.noActivities')}</p>}
      {adding && slotForm()}
      {writable && !adding && <div className="extra-buttons school-actions">
        {lessons.length < 7 && student.level !== 'university' && <button type="button" className="btn btn-soft" aria-label={`${tr('school.addDay')}, ${student.name}`} onClick={() => newSlot(student, 'school')}><Plus size={15} /> {tr('school.addDay')}</button>}
        <button type="button" className="btn btn-soft" aria-label={`${tr('school.addActivity')}, ${student.name}`} onClick={() => newSlot(student, 'activity')}><Plus size={15} /> {tr('school.addActivity')}</button></div>}
    </section>;
  };

  return <div className="extra-main school">
    <div className="page-heading"><div><div className="eyebrow">{tr('school.eyebrow')}</div><h1>{tr('nav.school')}</h1><p>{tr('school.help')}</p></div></div>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('school.migration')}</p></div>}
    {demo && <div className="informative"><Info size={17} /><p>{tr('school.demo')}</p></div>}
    <datalist id="school-people">{people.map(p => <option key={p} value={p} />)}</datalist>
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {students.length > 1 && <Field label={tr('school.show')}><select value={who} onChange={e => { setWho(e.target.value); setForm(null); }}><option value="">{tr('school.everyone')}</option>{students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>}
      {students.length > 0 && <section className="panel extra-panel" aria-labelledby="school-week"><div className="school-week-head"><h2 id="school-week"><CalendarDays size={19} /> {tr('school.week', { from: date(week, { day: 'numeric', month: 'short' }), to: date(addDaysISO(week, 6), { day: 'numeric', month: 'short' }) })}</h2>
        <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('school.prevWeek')} title={tr('school.prevWeek')} onClick={() => setWeek(w => addDaysISO(w, -7))}><ChevronLeft size={18} /></button>
          {week !== mondayOf(today) && <button type="button" className="btn btn-soft" onClick={() => setWeek(mondayOf(today))}>{tr('school.thisWeek')}</button>}
          <button type="button" className="icon-button" aria-label={tr('school.nextWeek')} title={tr('school.nextWeek')} onClick={() => setWeek(w => addDaysISO(w, 7))}><ChevronRight size={18} /></button></div></div>
        <div className="school-days">{days.filter(d => d.items.length || new Date(`${d.iso}T12:00:00Z`).getUTCDay() % 6 !== 0).map(d => <div key={d.iso} className={d.iso === today ? 'school-day school-today' : 'school-day'}><h3>{date(d.iso, { weekday: 'long', day: 'numeric', month: 'short' })}{d.iso === today && <> <span className="extra-pill">{tr('school.today')}</span></>}</h3>
          {d.items.length ? <ul className="school-list">{d.items.map(weekItem)}</ul> : <p className="muted">{tr('school.nothing')}</p>}</div>)}</div></section>}
      {students.length > 0 && <Homework client={client} demo={demo} students={shown} events={data.events} today={today} writable={writable} onTests={addTests} onNotify={onNotify} />}
      {students.length > 0 && <Lessons client={client} demo={demo} user={user} homeId={homeId} members={members} former={former} students={shown} slots={data.slots} events={data.events} week={week} today={today} writable={writable} onStudent={row => put('students', [row])} onExam={newExam} onGrade={setGrade} onNotify={onNotify} />}
      {students.length > 0 && <ShiftProblems client={client} demo={demo} user={user} homeId={homeId} canWrite={canWrite} week={week} sources={data} homes={homes} onRide={(item, value) => saving(() => setRide(item, value))} onNavigate={onNavigate} onNotify={onNotify} />}
      <div className="extra-buttons"><button type="button" className="btn btn-soft" onClick={() => onNavigate('custody')}><House size={16} /> {tr('nav.custody')}</button></div>
      <div className="extra-layout">
        {students.length > 0 && <section className="panel extra-panel" aria-labelledby="school-events"><h2 id="school-events"><CalendarClock size={19} /> {tr('school.events')}</h2>
          {events.next.length ? <ul className="school-list">{events.next.map(e => eventRow(e))}</ul> : <p className="muted">{tr('school.noEvents')}</p>}
          {events.past.length > 0 && <details className="school-past"><summary>{tr('school.past', { count: events.past.length })}</summary><ul className="school-list">{events.past.slice(0, 50).map(e => eventRow(e, true))}</ul></details>}
          {writable && !is('event', null) && <button type="button" className="btn btn-soft" onClick={() => newEvent()}><Plus size={15} /> {tr('school.addEvent')}</button>}
          {is('event', null) && eventForm()}</section>}
        {shown.map(studentPanel)}
        {writable && <section className="panel extra-panel">{is('student', null) ? studentForm() : <><h2><Plus size={19} /> {tr(students.length ? 'school.another' : 'school.first')}</h2><p className="muted">{tr('school.noAccount')}</p><button type="button" className={students.length ? 'btn btn-soft' : 'btn btn-primary'} onClick={() => setForm({ type: 'student', ...blankStudent() })}><Plus size={15} /> {tr('school.addStudent')}</button></>}</section>}
        {!writable && !students.length && <section className="panel extra-panel"><p className="muted">{tr('school.empty')}</p></section>}
      </div></>)}
  </div>;
}
const KEY = { home_students: 'students', home_student_slots: 'slots', home_student_rides: 'rides', home_student_events: 'events' };

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.school.json).
export default withSection('school', SchoolSection);
