'use client';
// Vacanze dei figli (scelta dell'utente del 29 dicembre 2026, giro 22; migrate_v131): quando la scuola è chiusa, chi sta con loro
// giorno per giorno, i giorni ancora scoperti, le ferie da prendere, quanto costa. Mette insieme le chiusure di «Scuola e attività»,
// i turni e il calendario delle due case. I conti sono in lib/breaks.mjs.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BriefcaseBusiness, CalendarDays, CalendarX, Check, CircleAlert, GraduationCap, Hourglass, House, Info, Pencil, Plus, Send, Share2, TentTree, Trash2, TreePalm, UserRound, X } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { newId, useSpaceRows } from './use-space-rows';
import { useLatestRequest, useStableCallback } from './use-stable';
import DecimalInput from './DecimalInput';
import { friendlyError } from '../lib/friendly-error.mjs';
import { addDaysISO, todayRome } from '../lib/dates.mjs';
import { selectAll, selectIn } from '../lib/select-all.mjs';
import { knownPeople, normalizeEvent } from '../lib/school.mjs';
import { withPeriods } from '../lib/custody.mjs';
import { leaveUse } from '../lib/roster.mjs';
import { BREAK_LIMITS as L, PLAN_KINDS, breakGrid, breaksOf, groupDays, hm, leaveDays, leavesIn, livesHere, normalizePlan, planBreak, pupils, worthShowing } from '../lib/breaks.mjs';
import { numberFormat } from '../lib/formats.mjs';

const NOTHING = Object.freeze({ students: [], studentSlots: [], studentEvents: [], shifts: [], shiftDays: [], leaves: [], types: [], custody: [], custodyDays: [], covers: [], workers: [] });
// Nella prova senza account un figlio c'è già: chiusure e persone si aggiungono e restano nella pagina.
const SAMPLE = Object.freeze({ ...NOTHING, students: [{ id: 'demo', name: 'Luca', term_start: null, term_end: null, level: 'school' }] });
const ICONS = Object.freeze({ open: CircleAlert, asked: Hourglass, plan: UserRound, home: House, other: House }), STATES = Object.freeze(['open', 'asked', 'plan', 'home', 'other']), MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function BreaksSection({ client, demo, user, homeId, canWrite, onNavigate = () => {}, onNotify = () => {} }) {
  const { t: tr, date, money, locale } = useLanguage();
  const space = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_break_plans', refine: q => q.gte('until_on', addDaysISO(todayRome(), -L.range)) }), { rows, loading, missing, working, writable, load, saving, save, remove, failed } = space;
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest(), today = todayRome(), userId = user?.id, back = addDaysISO(today, -60), far = addDaysISO(today, L.horizon);
  const [found, setFound] = useState(demo ? SAMPLE : NOTHING), [reading, setReading] = useState(!demo), [chosen, setChosen] = useState(''), [form, setForm] = useState(null);
  const read = useCallback(async () => {
    const fresh = begin(); if (demo || !client || !userId) { setReading(false); return; } setReading(true);
    // Una tabella che manca vale come vuota: la pagina va avanti con quello che c'è.
    const rowsOf = async query => { const { data, error } = await query; if (error && !MISSING.has(error.code)) throw error; return data || []; };
    const own = (table, columns, refine = q => q) => rowsOf(selectAll(count => { const q = client.from(table).select(columns, count ? { count: 'exact' } : undefined); return refine(homeId ? q.eq('home_id', homeId) : q.eq('user_id', userId).is('home_id', null)).order('id'); }));
    const under = (table, columns, key, list, refine = q => q) => (list.length ? rowsOf(selectIn((part, count) => refine(client.from(table).select(columns, count ? { count: 'exact' } : undefined).in(key, part)).order('id'), list.map(r => r.id))) : []);
    try {
      const [students, shifts, custody, covers, workers] = await Promise.all([own('home_students', '*'), own('home_shifts', '*'), own('home_custody', 'id,children,home_a,home_b,here,parent_a,parent_b,starts_on,ends_on,nights'), own('home_covers', 'id,on_date,starts_at,ends_at,who,children,state', q => q.gte('on_date', back)), own('home_workers', 'id,name,ended_on')]);
      const [studentSlots, studentEvents, shiftDays, leaves, types, periods, custodyDays] = await Promise.all([under('home_student_slots', 'id,student_id,kind,weekday,from_on,until_on,takes,collects', 'student_id', students), under('home_student_events', 'id,student_id,kind,title,on_date,until_on', 'student_id', students, q => q.eq('kind', 'closed')),
        under('home_shift_days', '*', 'shift_id', shifts, q => q.gte('on_date', `${back.slice(0, 4)}-01-01`).lte('on_date', far)), under('home_shift_leaves', '*', 'shift_id', shifts, q => q.eq('kind', 'leave')), under('home_shift_types', '*', 'shift_id', shifts), under('home_custody_periods', '*', 'custody_id', custody), under('home_custody_days', 'id,custody_id,on_date,place', 'custody_id', custody, q => q.gte('on_date', back))]);
      if (fresh()) setFound({ students, studentSlots, studentEvents, shifts, shiftDays, leaves, types, custody: withPeriods(custody, periods), custodyDays, covers, workers });
    } catch (error) { if (fresh()) notifyNow(friendlyError(error, trNow), { error: true }); } finally { if (fresh()) setReading(false); }
  }, [client, demo, homeId, userId, back, far, begin, notifyNow, trNow]);
  useEffect(() => { setFound(demo ? SAMPLE : NOTHING); setChosen(''); setForm(null); read(); }, [demo, read]);

  const kids = useMemo(() => [...pupils(found.students)].sort((a, b) => a.name.localeCompare(b.name)), [found.students]), sources = useMemo(() => ({ ...found, breakPlans: rows }), [found, rows]);
  const list = useMemo(() => breaksOf(kids, sources, back, far).filter(b => b.until >= today).map(b => planBreak(b, sources, today)).filter(worthShowing), [kids, sources, back, far, today]);
  // La prima da sistemare; poi resta quella che si sta guardando, anche quando è tutta a posto.
  const first = (list.find(b => b.counts.open || b.counts.asked) || list[0])?.id || ''; useEffect(() => { if (!list.some(b => b.id === chosen)) setChosen(first); }, [list, chosen, first]);
  const now = list.find(b => b.id === chosen) || list.find(b => b.id === first), groups = now ? groupDays(now) : [], open = now ? now.stretches.filter(s => s.state === 'open') : [], noTerm = kids.filter(s => !s.term_end || s.term_end < today);
  const people = useMemo(() => [...new Set([...rows.map(r => r.who), ...found.workers.filter(w => !w.ended_on || w.ended_on >= today).map(w => w.name), ...knownPeople(found.studentSlots)])].sort((a, b) => a.localeCompare(b)), [rows, found, today]);
  const both = names => new Intl.ListFormat(locale, { type: 'conjunction' }).format(names), short = iso => date(iso, { day: 'numeric', month: 'short' }), long = iso => date(iso, { weekday: 'long', day: 'numeric', month: 'long' }), span = (from, to, say = short) => (from === to ? say(from) : tr('breaks.range', { from: say(from), to: say(to) })), euro = cents => money(cents / 100);
  const nameOf = b => b.title || tr(b.why === 'holiday' ? 'breaks.name.holiday' : b.days.length > 25 ? 'breaks.name.summer' : 'breaks.name.closed'), set = patch => setForm(f => ({ ...f, ...patch })), refuse = key => { onNotify(tr(key), { error: true }); };
  const gapText = gaps => (gaps.some(g => g.whole) || !gaps.length ? tr('breaks.wholeDay') : gaps.map(g => tr('breaks.hours', { from: g.from, to: g.to })).join(', '));

  // ----- Chi ci pensa -----
  const plan = (from, until, more = {}) => setForm({ type: 'plan', id: null, kind: 'person', who: '', student_id: '', from_on: from, until_on: until, starts_at: '', ends_at: '', state: 'asked', cost: '', notes: '', ...more });
  const edit = p => plan(p.from_on, p.until_on, { ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v ?? ''])), type: 'plan', starts_at: hm(p.starts_at), ends_at: hm(p.ends_at), cost: p.cost_cents ? p.cost_cents / 100 : '' });
  const savePlan = event => { event.preventDefault(); const shift = workers.find(s => `leave:${s.id}` === form.kind);
    if (shift) { const days = now.days.map(d => d.iso).filter(iso => iso >= form.from_on && iso <= (form.until_on || form.from_on)); if (leaveDays(shift, found.shiftDays, days).length) takeLeave(shift, { days }); else refuse('breaks.error.leave'); return; }
    saving(async () => {
    const result = normalizePlan(form, kids); if (result.error) return refuse(result.error); if (!form.id && rows.length >= L.perSpace) return refuse('breaks.error.limit');
    if (await save(form.id, result.value)) { setForm(null); onNotify(tr('breaks.saved', { who: result.value.who, when: span(result.value.from_on, result.value.until_on) })); } return undefined;
  }); };
  const answer = (p, state) => saving(async () => { if (await save(p.id, { state })) onNotify(tr(state === 'yes' ? 'breaks.saidYes' : 'breaks.saidNo', { who: p.who }), { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: p.who }), run: () => saving(() => save(p.id, { state: p.state })) } }); });
  const send = async (text, title) => { try { if (navigator.share) { await navigator.share({ title, text }); return; } await navigator.clipboard.writeText(text); onNotify(tr('breaks.copied')); } catch (error) { if (error?.name !== 'AbortError') onNotify(tr('breaks.notCopied'), { error: true }); } };
  const kidsOf = p => both(p.student_id ? kids.filter(s => s.id === p.student_id).map(s => s.name) : kids.map(s => s.name));
  const ask = p => send(tr(p.starts_at ? 'breaks.messageHours' : 'breaks.message', { who: p.who, kids: kidsOf(p), when: span(p.from_on, p.until_on, long), from: hm(p.starts_at), to: hm(p.ends_at) }));
  const partText = part => ({ open: tr('breaks.open', { hours: gapText(part.gaps) }), asked: tr('breaks.waiting', { who: part.who }), plan: part.who, home: part.who ? tr('breaks.homeWith', { who: part.who }) : tr('breaks.home'), other: tr('breaks.at', { home: part.who }) })[part.state];
  const groupText = g => g.parts.map(p => (p.names.length === g.everyone ? partText(p) : `${both(p.names)}: ${partText(p)}`)).join(' · ');
  const share = () => send([`${nameOf(now)}, ${span(now.from, now.until)}`, ...groups.map(g => `${span(g.from, g.until)}: ${groupText(g)}`)].join('\n'), nameOf(now));

  const workers = found.shifts.filter(s => livesHere(s, found.custody));
  // ----- Ferie: si segnano nei turni della persona -----
  const leaveNote = shift => { const leave = found.leaves.find(l => l.shift_id === shift.id && String(l.year) === now.from.slice(0, 4)); return leave ? { ...leaveUse(shift, found.types, found.shiftDays, leave, today), unit: leave.unit } : null; };
  const putDays = (gone, added) => setFound(f => ({ ...f, shiftDays: [...f.shiftDays.filter(d => !gone.has(d.id)), ...added] }));
  const takeLeave = (shift, stretch) => saving(async () => {
    const wanted = leaveDays(shift, found.shiftDays, stretch.days), old = found.shiftDays.filter(d => d.shift_id === shift.id && wanted.some(w => w.on_date === d.on_date)), fresh = wanted.filter(w => !old.some(d => d.on_date === w.on_date)); let added = fresh.map(d => ({ ...d, id: newId() })), changed = old.map(d => ({ ...d, slot: '', kind: 'leave', code: '' }));
    if (!demo) {
      if (fresh.length) { const { data, error } = await client.from('home_shift_days').insert(fresh).select('*'); if (failed(error)) return; added = data; }
      if (old.length) { const { data, error } = await client.from('home_shift_days').update({ slot: '', kind: 'leave', code: '' }).in('id', old.map(d => d.id)).select('*'); if (failed(error)) { read(); return; } changed = data; }
    }
    putDays(new Set(old.map(d => d.id)), [...added, ...changed]); setForm(null);
    // «Annulla»: via i giorni aggiunti, e gli altri tornano com'erano.
    const undo = () => saving(async () => {
      if (!demo) {
        if (added.length && failed((await client.from('home_shift_days').delete().in('id', added.map(d => d.id))).error)) return;
        for (const d of old) if (failed((await client.from('home_shift_days').update({ slot: d.slot, kind: d.kind, code: d.code }).eq('id', d.id)).error)) break;
      }
      putDays(new Set([...added, ...changed].map(d => d.id)), old);
    });
    onNotify(tr('breaks.leaveDone', { who: shift.who, count: wanted.length }), { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: shift.who }), run: undo } });
  });

  // ----- Chiusure e date dell'anno: finiscono in «Scuola e attività» -----
  const saveClosure = event => { event.preventDefault(); saving(async () => {
    const result = normalizeEvent({ kind: 'closed', title: form.title, on_date: form.on_date, until_on: form.until_on, remind_days: '' }), targets = form.student_id ? [form.student_id] : kids.map(s => s.id); if (result.error) return refuse(result.error);
    let added = targets.map(student_id => ({ ...result.value, student_id, id: newId() })); if (!demo) { const { data, error } = await client.from('home_student_events').insert(targets.map(student_id => ({ ...result.value, student_id }))).select('*'); if (failed(error)) return undefined; added = data; }
    const mine = new Set(added.map(e => e.id)); setFound(f => ({ ...f, studentEvents: [...f.studentEvents, ...added] })); setForm(null); setChosen('');
    onNotify(tr('breaks.closureSaved', { name: result.value.title }), { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: result.value.title }), run: () => saving(async () => { if (!demo && failed((await client.from('home_student_events').delete().in('id', [...mine])).error)) return; setFound(f => ({ ...f, studentEvents: f.studentEvents.filter(e => !mine.has(e.id)) })); }) } }); return undefined;
  }); };
  const saveTerm = event => { event.preventDefault(); saving(async () => {
    const value = { term_start: form.term_start || null, term_end: form.term_end }; if (!value.term_end || value.term_end < today || (value.term_start && value.term_start > value.term_end)) return refuse('breaks.error.term');
    if (!demo && failed((await client.from('home_students').update(value).in('id', noTerm.map(s => s.id))).error)) return undefined;
    const mine = new Set(noTerm.map(s => s.id)); setFound(f => ({ ...f, students: f.students.map(s => (mine.has(s.id) ? { ...s, ...value } : s)) })); setForm(null); onNotify(tr('breaks.termSaved', { date: long(value.term_end) })); return undefined;
  }); };

  const buttons = <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('breaks.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('breaks.cancel')}</button></div>;
  const day = (key, label, more = {}) => <Field label={tr(label)}><input type="date" value={form[key]} onChange={e => set({ [key]: e.target.value })} {...more} /></Field>;
  const forWhom = () => kids.length > 1 && <Field label={tr('breaks.forWhom')}><select value={form.student_id} onChange={e => set({ student_id: e.target.value })}><option value="">{tr('breaks.everyone')}</option>{kids.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>;
  const planForm = () => { const onLeave = form.kind.startsWith('leave:'); return <form className="extra-form cards-form" onSubmit={savePlan}><h3>{tr(form.id ? 'breaks.editPlan' : 'breaks.addPlan')}</h3>
    <div className="extra-row"><Field label={tr('breaks.kind')}><select value={form.kind} onChange={e => set({ kind: e.target.value })}>{PLAN_KINDS.map(k => <option key={k} value={k}>{tr('breaks.kind.' + k)}</option>)}{!form.id && workers.map(s => <option key={s.id} value={`leave:${s.id}`}>{tr('breaks.kind.leave', { who: s.who })}</option>)}</select></Field>{!onLeave && <Field label={tr('breaks.who.' + form.kind)}><input required maxLength={L.who} list="breaks-people" autoComplete="off" value={form.who} placeholder={tr('breaks.whoExample.' + form.kind)} onChange={e => set({ who: e.target.value })} /></Field>}</div>
    <div className="extra-row">{day('from_on', 'breaks.from', { required: true })}{day('until_on', 'breaks.until', { required: true, min: form.from_on })}</div>{onLeave ? <small className="muted">{tr('breaks.leaveHelp')}</small> : <>{forWhom()}
    <div className="extra-row"><Field label={tr('breaks.startsAt')}><input type="time" value={form.starts_at} onChange={e => set({ starts_at: e.target.value })} /></Field><Field label={tr('breaks.endsAt')}><input type="time" value={form.ends_at} onChange={e => set({ ends_at: e.target.value })} /></Field></div><small className="muted">{tr('breaks.hoursHelp')}</small>
    <div className="extra-row"><Field label={tr('breaks.state')}><select value={form.state} onChange={e => set({ state: e.target.value })}>{['asked', 'yes', 'no'].map(s => <option key={s} value={s}>{tr('breaks.state.' + s)}</option>)}</select></Field><Field label={tr('breaks.cost')}><DecimalInput min="0" max={L.maxCents / 100} value={form.cost} onChange={e => set({ cost: e.target.value })} /></Field></div>
    <Field label={tr('breaks.notes')}><input maxLength={L.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field></>}{buttons}</form>; };
  const closureForm = () => <form className="extra-form cards-form" onSubmit={saveClosure}><h3>{tr('breaks.addClosure')}</h3>
    <div className="extra-row"><Field label={tr('breaks.closureName')}><input required minLength={2} maxLength={120} list="breaks-names" autoComplete="off" value={form.title} placeholder={tr('breaks.closureExample')} onChange={e => set({ title: e.target.value })} /></Field>{forWhom()}</div>
    <div className="extra-row">{day('on_date', 'breaks.from', { required: true })}{day('until_on', 'breaks.until', { min: form.on_date })}</div>{buttons}</form>;
  const cell = c => {
    if (!c.day) return <span className={`breaks-cell${c.inside ? ' breaks-in' : ' breaks-out'}`} aria-hidden="true"><small>{Number(c.iso.slice(8))}</small></span>;
    const { state, kids: all, past } = c.day, worst = all.find(k => k.state === state), Icon = ICONS[state], said = groupText(groups.find(g => g.from <= c.iso && g.until >= c.iso)), label = state === 'home' ? tr('breaks.short.home') : state === 'open' ? tr('breaks.short.open') : worst.who.split(/[\s,]/)[0], style = `breaks-cell breaks-${state}${past ? ' breaks-past' : ''}${c.iso === today ? ' breaks-today' : ''}`;
    const content = <><small aria-hidden="true">{Number(c.iso.slice(8)) === 1 ? short(c.iso) : Number(c.iso.slice(8))}</small><Icon size={13} aria-hidden="true" /><span aria-hidden="true">{label}</span><span className="year-sr">{long(c.iso)}: {said}</span></>;
    return writable && state === 'open' && !past ? <button type="button" className={style} onClick={() => plan(c.iso, c.iso)}>{content}<span className="year-sr">. {tr('breaks.fix')}</span></button> : <span className={style}>{content}</span>;
  };
  const planRow = p => <li key={p.id} className="breaks-plan"><div><b>{p.who}</b><small>{[span(p.from_on, p.until_on), p.starts_at && tr('breaks.hours', { from: hm(p.starts_at), to: hm(p.ends_at) }), kids.length > 1 && p.student_id && kidsOf(p), p.kind !== 'person' && tr('breaks.kind.' + p.kind), p.cost_cents > 0 && euro(p.cost_cents), p.notes].filter(Boolean).join(' · ')}</small><small className={`breaks-said-${p.state}`}>{tr('breaks.state.' + p.state)}</small></div>
    {writable && <div className="extra-buttons">{p.state === 'asked' && <><button type="button" className="btn btn-soft" disabled={working} aria-label={`${tr('breaks.yes')}: ${p.who}, ${span(p.from_on, p.until_on)}`} onClick={() => answer(p, 'yes')}><Check size={15} aria-hidden="true" /> {tr('breaks.yes')}</button><button type="button" className="btn btn-soft" disabled={working} aria-label={`${tr('breaks.no')}: ${p.who}, ${span(p.from_on, p.until_on)}`} onClick={() => answer(p, 'no')}><X size={15} aria-hidden="true" /> {tr('breaks.no')}</button><button type="button" className="btn btn-soft" aria-label={`${tr('breaks.ask')}: ${p.who}, ${span(p.from_on, p.until_on)}`} onClick={() => ask(p)}><Send size={15} aria-hidden="true" /> {tr('breaks.ask')}</button></>}
      <button type="button" className="icon-button" aria-label={tr('breaks.editNamed', { who: p.who, when: span(p.from_on, p.until_on) })} title={tr('breaks.edit')} onClick={() => edit(p)}><Pencil size={16} /></button><button type="button" className="icon-button danger" aria-label={tr('breaks.deleteNamed', { who: p.who, when: span(p.from_on, p.until_on) })} title={tr('breaks.delete')} onClick={() => remove(p, { title: p.who, message: tr('breaks.deleted', { who: p.who }) })}><Trash2 size={16} /></button></div>}
    {form?.type === 'plan' && form.id === p.id && planForm()}</li>;
  const summary = b => [b.counts.open && tr('breaks.count.open', { count: b.counts.open }), b.counts.asked && tr('breaks.count.asked', { count: b.counts.asked })].filter(Boolean).join(', ') || tr('breaks.count.fine');
  const details = () => <section className="panel extra-panel breaks-one" aria-labelledby="breaks-one"><h2 id="breaks-one"><CalendarDays size={19} aria-hidden="true" /> {nameOf(now)}</h2>
    <p>{tr('breaks.about', { when: span(now.from, now.until, long), count: now.days.length })}{now.guess && ` ${tr('breaks.guess')}`}</p>
    <table className="breaks-month"><caption className="year-sr">{nameOf(now)}</caption><thead><tr>{breakGrid(now)[0].map(c => <th key={c.iso} scope="col"><span aria-hidden="true">{date(c.iso, { weekday: 'short' })}</span><span className="year-sr">{date(c.iso, { weekday: 'long' })}</span></th>)}</tr></thead><tbody>{breakGrid(now).map(week => <tr key={week[0].iso}>{week.map(c => <td key={c.iso}>{cell(c)}</td>)}</tr>)}</tbody></table>
    <ul className="breaks-key">{STATES.filter(s => now.days.some(d => d.kids.some(k => k.state === s))).map(s => { const Icon = ICONS[s]; return <li key={s}><i className={`breaks-${s}`} aria-hidden="true"><Icon size={12} /></i>{tr('breaks.key.' + s)}</li>; })}</ul>
    {open.length > 0 ? <><h3><CalendarX size={16} aria-hidden="true" /> {tr('breaks.toFix')}</h3><ul className="breaks-open">{open.map(s => { const gaps = now.days.find(d => d.iso === s.from).kids.find(k => k.state === 'open')?.gaps || []; return <li key={s.from}><p><b>{span(s.from, s.until, long)}</b><small>{[s.days.length > 1 && tr('breaks.days', { count: s.days.length }), gapText(gaps)].filter(Boolean).join(' · ')}</small></p>
      {writable && <div className="extra-buttons"><button type="button" className="btn btn-primary" aria-label={`${tr('breaks.someone')}: ${span(s.from, s.until)}`} onClick={() => plan(s.from, s.until, gaps.length === 1 && !gaps[0].whole ? { starts_at: gaps[0].from, ends_at: gaps[0].to } : {})}><Plus size={15} aria-hidden="true" /> {tr('breaks.someone')}</button>
        {workers.map(shift => { const n = leaveDays(shift, found.shiftDays, s.days).length; return n > 0 && n <= L.leave && <button key={shift.id} type="button" className="btn btn-soft" disabled={working} aria-label={`${tr('breaks.leave', { who: shift.who, count: n })}: ${span(s.from, s.until)}`} onClick={() => takeLeave(shift, s)}><TreePalm size={15} aria-hidden="true" /> {tr('breaks.leave', { who: shift.who, count: n })}</button>; })}</div>}</li>; })}</ul></> : <p className="shift-ok"><Check size={15} aria-hidden="true" /> {tr(now.counts.asked ? 'breaks.onlyAnswers' : 'breaks.allFine')}</p>}
    {form?.type === 'plan' && !form.id && planForm()}
    {writable && form?.type !== 'plan' && <button type="button" className="btn btn-soft" onClick={() => plan(now.from < today ? today : now.from, now.until)}><Plus size={15} aria-hidden="true" /> {tr('breaks.addPlan')}</button>}
    {now.plans.length > 0 && <><h3><UserRound size={16} aria-hidden="true" /> {tr('breaks.plans')}</h3><ul className="breaks-plans">{now.plans.map(planRow)}</ul></>}
    <h3>{tr('breaks.byDay')}</h3><ul className="breaks-days">{groups.map(g => <li key={g.from} className={g.past ? 'breaks-past' : ''}><b>{span(g.from, g.until)}</b><span className="hand">{groupText(g)}</span></li>)}</ul>
    {(now.cents > 0 || now.homes.length > 0 || workers.some(s => leavesIn(s, found.shiftDays, now) > 0)) && <ul className="breaks-sums">{now.cents > 0 && <li>{tr('breaks.total', { amount: euro(now.cents) })}</li>}{now.homes.map(h => <li key={h.name}>{tr('breaks.atHome', { home: h.name, count: h.days })}</li>)}
      {workers.map(s => { const n = leavesIn(s, found.shiftDays, now), left = n > 0 && leaveNote(s); return n > 0 && <li key={s.id}>{tr('breaks.leaveUsed', { who: s.who, count: n })}{left && ` ${tr(left.unit === 'hours' ? 'breaks.leaveLeftHours' : 'breaks.leaveLeft', { left: numberFormat(locale).format(left.left), year: now.from.slice(0, 4) })}`}</li>; })}</ul>}
    <button type="button" className="btn btn-soft" onClick={share}><Share2 size={15} aria-hidden="true" /> {tr('breaks.share')}</button></section>;

  return <div className="extra-main breaks">
    <section className="panel extra-panel" aria-labelledby="breaks-title"><h2 id="breaks-title"><TentTree size={19} aria-hidden="true" /> {tr('nav.breaks')}</h2><p>{tr('breaks.help')}</p>
      {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
      {missing === true && <div className="informative"><Info size={17} aria-hidden="true" /><p>{tr('breaks.migration')}</p></div>}
      {demo && <div className="informative"><Info size={17} aria-hidden="true" /><p>{tr('breaks.demo')}</p></div>}
      <datalist id="breaks-people">{people.map(p => <option key={p} value={p} />)}</datalist><datalist id="breaks-names">{['christmas', 'carnival', 'easter', 'bridge', 'summer'].map(k => <option key={k} value={tr('breaks.closure.' + k)} />)}</datalist>
      {!missing && (loading || reading ? <p className="muted">{tr('general.loading')}</p> : !kids.length ? <div className="informative"><Info size={17} aria-hidden="true" /><div><p>{tr('breaks.noKids')}</p><button type="button" className="btn btn-soft" onClick={() => onNavigate('school')}><GraduationCap size={15} aria-hidden="true" /> {tr('breaks.openSchool')}</button></div></div> : <>
        {list.length > 0 ? <ul className="breaks-list">{list.map(b => <li key={b.id}><button type="button" className={`breaks-pick${b === now ? ' active' : ''}`} aria-pressed={b === now} onClick={() => { setChosen(b.id); setForm(null); }}><b>{nameOf(b)}</b><small>{span(b.from, b.until)}</small><small className={b.counts.open ? 'breaks-warn' : ''}>{summary(b)}</small></button></li>)}</ul> : <p className="muted">{tr('breaks.none')}</p>}
        {noTerm.length > 0 && writable && (form?.type === 'term' ? <form className="extra-form cards-form" onSubmit={saveTerm}><h3>{tr('breaks.term')}</h3><div className="extra-row">{day('term_start', 'breaks.termStart')}{day('term_end', 'breaks.termEnd', { required: true, min: today })}</div>{buttons}</form>
          : <div className="informative"><Info size={17} aria-hidden="true" /><div><p>{tr('breaks.noTerm', { names: both(noTerm.map(s => s.name)) })}</p><button type="button" className="btn btn-soft" onClick={() => setForm({ type: 'term', term_start: noTerm[0].term_end ? '' : noTerm[0].term_start || '', term_end: '' })}><CalendarDays size={15} aria-hidden="true" /> {tr('breaks.term')}</button></div></div>)}
        {!found.shifts.length && <div className="informative"><Info size={17} aria-hidden="true" /><div><p>{tr('breaks.noShifts')}</p><button type="button" className="btn btn-soft" onClick={() => onNavigate('shifts')}><BriefcaseBusiness size={15} aria-hidden="true" /> {tr('breaks.openShifts')}</button></div></div>}
        {writable && (form?.type === 'closure' ? closureForm() : <div className="extra-buttons"><button type="button" className="btn btn-soft" onClick={() => setForm({ type: 'closure', title: '', student_id: '', on_date: '', until_on: '' })}><Plus size={15} aria-hidden="true" /> {tr('breaks.addClosure')}</button><button type="button" className="btn btn-soft" onClick={() => onNavigate('school')}><GraduationCap size={15} aria-hidden="true" /> {tr('breaks.openSchool')}</button></div>)}</>)}
    </section>
    {!missing && !loading && !reading && now && details()}
  </div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.breaks.json).
export default withSection('breaks', BreaksSection);
