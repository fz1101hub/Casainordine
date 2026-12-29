'use client';
// Compiti dei figli (scelta dell'utente del 29 dicembre 2026, giro 24; migrate_v133), dentro «Scuola e attività»: giorno per giorno, con la
// spunta. Si scrivono a mano, si dettano, o arrivano dal registro (HomeworkSheet.jsx). Una verifica letta lì diventa un appuntamento.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, NotebookPen, Pencil, Plus, Trash2 } from 'lucide-react';
import { useLanguage, withSection } from './LanguageProvider';
import { friendlyError } from '../lib/friendly-error.mjs';
import { addDaysISO } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { HOMEWORK_COLUMNS, HOMEWORK_LIMITS as L, homeworkDays, nextLesson, normalizeHomework } from '../lib/homework.mjs';
import HomeworkSheet from './HomeworkSheet';

const MISSING = new Set(['42P01', 'PGRST205', '42703']), uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function HomeworkSection({ client, demo, students, events, today, writable, onTests, onNotify }) {
  const { t: tr, date } = useLanguage(), begin = useLatestRequest(), notify = useStableCallback(onNotify), trNow = useStableCallback(tr), ids = students.map(s => s.id).join();
  const [rows, setRows] = useState([]), [lessons, setLessons] = useState([]), [state, setState] = useState(demo ? 'ready' : 'loading'), [form, setForm] = useState(null), [working, setWorking] = useState(false);
  const load = useCallback(async () => {
    const fresh = begin(), list = ids ? ids.split(',') : []; if (demo || !client || !list.length) { setState('ready'); return; }
    const read = (table, columns, refine) => selectIn((part, count) => refine(client.from(table).select(columns, count ? { count: 'exact' } : undefined).in('student_id', part)).order('id'), list), [found, timetable] = await Promise.all([read('home_homework', HOMEWORK_COLUMNS, q => q.gte('due_on', addDaysISO(today, -L.late))), read('home_lessons', 'id,student_id,weekday,starts_at,ends_at,subject,weeks,from_on,until_on', q => q)]);
    if (!fresh()) return; if (found.error) { if (!MISSING.has(found.error.code)) notify(friendlyError(found.error, trNow), { error: true }); setState(MISSING.has(found.error.code) ? 'missing' : 'ready'); return; }
    setRows(found.data || []); setLessons(timetable.error ? [] : timetable.data || []); setState('ready');
  }, [client, demo, ids, today, begin, notify, trNow]);
  useEffect(() => { setRows([]); setForm(null); setState(demo ? 'ready' : 'loading'); load(); }, [load, demo]);

  const put = list => setRows(all => [...all.filter(r => !list.some(x => x.id === r.id)), ...list]), failed = error => { if (error) onNotify(friendlyError(error, tr), { error: true }); return Boolean(error); }, saving = async work => { if (working) return false; setWorking(true); try { return await work(); } finally { setWorking(false); } };
  const change = async (row, value) => { if (demo) { put([{ ...row, ...value }]); return true; } const { data, error } = await client.from('home_homework').update(value).eq('id', row.id).select(HOMEWORK_COLUMNS).single(); if (failed(error)) return false; put([data]); return true; };
  const add = async list => { if (demo) { put(list.map(r => ({ ...r, id: uid(), done_on: null, created_at: new Date().toISOString() }))); return true; } const { data, error } = await client.from('home_homework').insert(list).select(HOMEWORK_COLUMNS); if (failed(error)) return false; put(data); return true; };
  const tick = row => saving(async () => { const on = row.done_on ? null : today; if (await change(row, { done_on: on }) && on) onNotify(tr('homework.done', { what: row.subject || row.title.split('\n')[0] }), { action: { text: tr('undo.action'), label: tr('undo.action'), run: () => change(row, { done_on: null }) } }); });
  const save = event => { event.preventDefault(); saving(async () => { const result = normalizeHomework(form); if (result.error) { onNotify(tr(result.error), { error: true }); return; } const target = rows.find(r => r.id === form.id); if (target ? await change(target, result.value) : await add([{ ...result.value, student_id: form.student_id }])) { setForm(null); onNotify(tr('homework.saved')); } }); };
  const use = (student_id, list) => saving(async () => { const work = list.filter(i => i.kind !== 'test').map(({ kind, ...i }) => ({ ...i, student_id })), tests = list.filter(i => i.kind === 'test'); if (work.length && !(await add(work))) return false; if (tests.length && !(await onTests(student_id, tests))) return false; setForm(null); onNotify(tr('homework.sheet.done', { count: list.length })); return true; });
  const remove = row => saving(async () => { if (!demo && failed((await client.from('home_homework').delete().eq('id', row.id)).error)) return; const before = rows, title = (row.subject || row.title.split('\n')[0]).slice(0, 60); setRows(all => all.filter(r => r.id !== row.id)); await notifyDeleted({ client, demo, table: 'home_homework', id: row.id, title, message: tr('homework.deleted', { what: title }), tr, onNotify, reload: load, restore: () => setRows(before) }); });

  const { late, days, done } = useMemo(() => homeworkDays(rows, today), [rows, today]), many = students.length > 1, nameOf = id => students.find(s => s.id === id)?.name || '', cap = text => text.charAt(0).toUpperCase() + text.slice(1), dayName = iso => (iso === today ? tr('homework.today') : iso === addDaysISO(today, 1) ? `${tr('homework.tomorrow')}, ${date(iso, { weekday: 'long', day: 'numeric' })}` : cap(date(iso, { weekday: 'long', day: 'numeric', month: 'long' })));
  const kid = form && students.find(s => s.id === form.student_id), guess = form?.type === 'one' && !form.due_on ? nextLesson(kid, lessons, events, form.subject, today) : '', known = [...new Set(lessons.filter(l => l.student_id === form?.student_id).map(l => l.subject))].sort((a, b) => a.localeCompare(b));
  if (state === 'missing' || !students.length) return null;
  const oneForm = () => <form className="extra-form school-form" onSubmit={save}><h3>{tr(form.id ? 'homework.edit' : 'homework.add')}</h3><datalist id="homework-subjects">{known.map(s => <option key={s} value={s} />)}</datalist>
    <div className="extra-row">{many && !form.id && <Field label={tr('homework.who')}><select value={form.student_id} onChange={e => setForm(f => ({ ...f, student_id: e.target.value }))}>{students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>}<Field label={tr('homework.subject')}><input maxLength={L.subject} list="homework-subjects" value={form.subject} onChange={e => setForm(f => ({ ...f, subject: e.target.value }))} /></Field><Field label={tr('homework.due')}><input type="date" required value={form.due_on} onChange={e => setForm(f => ({ ...f, due_on: e.target.value }))} /></Field></div>
    {guess && <button type="button" className="btn btn-soft" onClick={() => setForm(f => ({ ...f, due_on: guess }))}>{tr('homework.nextLesson', { date: date(guess, { weekday: 'long', day: 'numeric', month: 'short' }) })}</button>}
    <Field label={tr('homework.what')}><textarea className="hand" rows={3} required maxLength={L.title} value={form.title} placeholder={tr('homework.example')} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} /></Field><div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('homework.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('homework.cancel')}</button></div></form>;
  const line = h => { const what = [h.subject, h.title.split('\n')[0]].filter(Boolean).join(': ').slice(0, 90); return <li key={h.id} className={h.done_on ? 'homework-line homework-done' : 'homework-line'}>
    {writable ? <button type="button" className={`task-check ${h.done_on ? 'done' : ''}`} role="checkbox" aria-checked={Boolean(h.done_on)} aria-label={tr(h.done_on ? 'homework.reopenNamed' : 'homework.doneNamed', { what })} disabled={working} onClick={() => tick(h)}>{h.done_on && <Check size={16} />}</button> : h.done_on && <Check size={16} aria-label={tr('homework.isDone')} />}
    <div><small>{[h.subject, many && nameOf(h.student_id), h.due_on < today && date(h.due_on, { weekday: 'short', day: 'numeric', month: 'short' })].filter(Boolean).join(' · ')}</small><p className="hand">{h.title}</p></div>
    {writable && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('homework.editNamed', { what })} title={tr('homework.edit')} onClick={() => setForm({ type: 'one', id: h.id, student_id: h.student_id, subject: h.subject, title: h.title, due_on: h.due_on })}><Pencil size={16} /></button><button type="button" className="icon-button danger" aria-label={tr('homework.deleteNamed', { what })} title={tr('homework.delete')} onClick={() => remove(h)}><Trash2 size={16} /></button></span>}
    {form?.type === 'one' && form.id === h.id && oneForm()}</li>; };
  return <section className="panel extra-panel homework" aria-labelledby="homework-title"><h2 id="homework-title"><NotebookPen size={19} aria-hidden="true" /> {tr('homework.title')}</h2>
    {state === 'loading' ? <p className="muted">{tr('general.loading')}</p> : <>
      {late.length > 0 && <div className="homework-day homework-late"><h3>{tr('homework.late')}</h3><ul>{late.map(line)}</ul></div>}
      {days.map(d => <div key={d.iso} className="homework-day"><h3>{dayName(d.iso)}{d.list.every(h => h.done_on) && <> <span className="extra-pill">{tr('homework.allDone')}</span></>}</h3><ul>{d.list.map(line)}</ul></div>)}
      {!late.length && !days.length && <p className="muted">{tr('homework.none')}</p>}
      {done.length > 0 && <details className="school-past"><summary>{tr('homework.recent', { count: done.length })}</summary><ul>{done.map(line)}</ul></details>}
      {writable && <div className={form?.type === 'sheet' ? '' : 'extra-buttons school-actions'}>{!form && <button type="button" className="btn btn-primary" onClick={() => setForm({ type: 'one', id: null, student_id: students[0].id, subject: '', title: '', due_on: '' })}><Plus size={15} aria-hidden="true" /> {tr('homework.add')}</button>}
        {(!form || form.type === 'sheet') && <HomeworkSheet students={students} lessons={lessons} events={events} rows={rows} today={today} working={working} active={form?.type === 'sheet'} onOpen={() => setForm({ type: 'sheet' })} onClose={() => setForm(null)} onUse={use} onNotify={onNotify} />}</div>}
      {form?.type === 'one' && !form.id && oneForm()}</>}
  </section>;
}

// I testi arrivano con questa parte (lib/i18n-dicts/<lingua>.homework.json).
export default withSection('homework', HomeworkSection);
