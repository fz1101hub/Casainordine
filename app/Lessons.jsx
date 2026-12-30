'use client';
// Orario delle lezioni (scelta dell'utente del 29 dicembre 2026, giro 22; migrate_v131), dentro «Scuola e attività dei figli»: la
// settimana ora per ora con materie, aule e insegnanti, che cosa portare, e per chi va all'università gli esami con crediti e media.
// La settimana è quella scelta nella pagina. I conti sono in lib/lessons.mjs.
import { useCallback, useEffect, useState } from 'react';
import { Backpack, BookOpen, Check, ExternalLink, GraduationCap, NotebookPen, Pencil, Plus, Share2, StickyNote, Trash2, TriangleAlert, WandSparkles } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { readFailed } from './read-state';
import { newId } from './use-space-rows';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import LessonSheet from './LessonSheet';
import { Stickies, StickyAction, hasStickies, useStickies } from './Stickies';
import { friendlyError } from '../lib/friendly-error.mjs';
import { addDaysISO } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { WEEKDAYS } from '../lib/school.mjs';
import { notesOf } from '../lib/board.mjs';
import { LESSON_LIMITS as L, LESSON_WEEKS, bringList, examsOf, finalBase, fromSlots, hm, lessonWeek, lessonsOn, nextLessons, normalizeLesson, overlaps, parseDay, subjectsOf, toneOf } from '../lib/lessons.mjs';
import { numberFormat, dateFormat } from '../lib/formats.mjs';

const MISSING = new Set(['42P01', 'PGRST205', 'PGRST202']), LENGTHS = Object.freeze([45, 50, 55, 60, 90, 120]), HTTPS = 'https://';
const dayDate = weekday => addDaysISO('2026-12-21', weekday - 1), nowTime = () => dateFormat('it-IT', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Rome' }).format(new Date());
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function LessonsPart({ client, demo, user, homeId, members, former, students, slots, events, week, today, writable, onStudent, onExam, onGrade, onNotify }) {
  const { t: tr, date, locale } = useLanguage(), notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest(), ids = students.map(s => s.id).sort().join();
  // Foglietti attaccati a una lezione (app/Stickies.jsx): «porta il compasso».
  const stickies = useStickies({ client, demo, user, homeId, canWrite: writable, members, former, about: 'lesson', onNotify }), noteOf = l => ({ about: 'lesson', id: l.id }), noteLabel = (student, l) => `${l.subject}, ${student.name}`;
  const [lessons, setLessons] = useState([]), [state, setState] = useState(demo ? 'ready' : 'loading'), [form, setForm] = useState(null), [grade, setGrade] = useState(null), [working, setWorking] = useState(false), [clock, setClock] = useState(nowTime);
  const load = useCallback(async () => {
    const fresh = begin(); if (demo || !client || !ids) { setState('ready'); return; }
    const { data, error } = await selectIn((part, count) => client.from('home_lessons').select('*', count ? { count: 'exact' } : undefined).in('student_id', part).order('id'), ids.split(','));
    if (!fresh()) return; if (error) { setState(MISSING.has(error.code) ? 'missing' : readFailed); if (!MISSING.has(error.code)) notifyNow(friendlyError(error, trNow), { error: true }); return; }
    setLessons(data || []); setState('ready');
  }, [client, demo, ids, begin, notifyNow, trNow]);
  useEffect(() => { load(); }, [load]);
  // «Adesso» si aggiorna da solo.
  useEffect(() => { const timer = setInterval(() => setClock(nowTime()), 60000); return () => clearInterval(timer); }, []);

  const weekdayName = n => date(dayDate(n), { weekday: 'long' }), day = iso => date(iso, { weekday: 'long', day: 'numeric', month: 'long' }), number = (value, digits = 2) => numberFormat(locale, { maximumFractionDigits: digits }).format(value), set = patch => setForm(f => ({ ...f, ...patch }));
  const failed = error => { if (error) onNotify(friendlyError(error, tr), { error: true }); return Boolean(error); }, refuse = key => { onNotify(tr(key), { error: true }); }, saving = async work => { if (!writable || working) return; setWorking(true); try { await work(); } finally { setWorking(false); } };
  const own = student => lessons.filter(l => l.student_id === student.id), times = l => `${hm(l.starts_at)}–${hm(l.ends_at)}`;
  async function add(rows) {
    const full = rows.map(r => ({ teacher: '', room: '', bring: '', url: '', weeks: 'all', from_on: null, until_on: null, ...r })); if (demo) { const made = full.map(r => ({ ...r, id: newId() })); setLessons(all => [...all, ...made]); return made; }
    const { data, error } = await client.from('home_lessons').insert(full).select('*'); if (failed(error)) return null; setLessons(all => [...all, ...data]); return data;
  }
  async function drop(rows) { if (!rows.length) return true; if (!demo && failed((await client.from('home_lessons').delete().in('id', rows.map(r => r.id))).error)) return false; const gone = new Set(rows.map(r => r.id)); setLessons(all => all.filter(l => !gone.has(l.id))); return true; }
  // Tolte e rimesse insieme: «Annulla» rimette quelle di prima.
  const swapped = (added, removed, message) => onNotify(message, { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: tr('lessons.title') }), run: () => saving(async () => { if (await drop(added) && removed.length) await add(removed.map(({ id, created_at, ...r }) => r)); }) } });

  const saveLesson = event => { event.preventDefault(); saving(async () => {
    const student = students.find(s => s.id === form.student_id), result = normalizeLesson(form); if (result.error) return refuse(result.error);
    if (result.week_a_on && result.week_a_on !== student.week_a_on) { if (!demo && failed((await client.from('home_students').update({ week_a_on: result.week_a_on }).eq('id', student.id)).error)) return undefined; onStudent({ ...student, week_a_on: result.week_a_on }); }
    if (form.id) {
      const value = { ...result.value, weekday: result.weekdays[0] }; let row = { ...lessons.find(l => l.id === form.id), ...value };
      if (!demo) { const { data, error } = await client.from('home_lessons').update(value).eq('id', form.id).select('*').single(); if (failed(error)) return undefined; row = data; }
      setLessons(all => all.map(l => (l.id === row.id ? row : l)));
    } else { if (own(student).length + result.weekdays.length > L.perStudent) return refuse('lessons.error.limit'); if (!(await add(result.weekdays.map(weekday => ({ ...result.value, weekday, student_id: student.id }))))) return undefined; }
    setForm(null); onNotify(tr('lessons.saved', { subject: result.value.subject })); return undefined;
  }); };
  const saveDay = event => { event.preventDefault(); saving(async () => {
    const student = students.find(s => s.id === form.student_id), result = parseDay(form.text, { starts: form.starts_at, length: Number(form.length) }); if (result.error) return refuse(result.error);
    const old = form.replace ? own(student).filter(l => l.weekday === form.weekday) : []; if (own(student).length - old.length + result.lessons.length > L.perStudent) return refuse('lessons.error.limit');
    // Chi insegna una materia già scritta resta lo stesso.
    const teacher = subject => own(student).find(l => l.teacher && l.subject.toLowerCase() === subject.toLowerCase())?.teacher || '', made = await add(result.lessons.map(l => ({ ...l, teacher: teacher(l.subject), weekday: form.weekday, student_id: student.id }))); if (!made) return undefined;
    if (!(await drop(old))) return undefined;
    const next = form.weekday < 5 ? form.weekday + 1 : null; setForm(next && !own(student).some(l => l.weekday === next) ? { ...form, weekday: next, text: '', replace: true } : null); swapped(made, old, tr('lessons.daySaved', { day: weekdayName(form.weekday), count: made.length })); return undefined;
  }); };
  // Dal foglio, dalla foto o dal testo: le lezioni controllate, al posto di quelle di prima oppure in più.
  async function takeSheet(student, list, replace) {
    if (!writable || working) return false; const old = replace ? own(student) : []; if (own(student).length - old.length + list.length > L.perStudent) { refuse('lessons.error.limit'); return false; }
    setWorking(true); try { const made = await add(list.map(l => ({ ...l, student_id: student.id }))); if (!made || !(await drop(old))) return false; setForm(null); swapped(made, old, tr('lessons.filled', { count: made.length })); return true; } finally { setWorking(false); }
  }
  const fill = student => saving(async () => { const made = await add(fromSlots(student, slots).slice(0, L.perStudent).map(l => ({ ...l, student_id: student.id }))); if (made) swapped(made, [], tr('lessons.filled', { count: made.length })); });
  const remove = lesson => saving(async () => { const before = lessons; if (!(await drop([lesson]))) return; setForm(null); await notifyDeleted({ client, demo, table: 'home_lessons', id: lesson.id, title: lesson.subject, message: tr('lessons.deleted', { subject: lesson.subject }), tr, onNotify, reload: load, restore: () => setLessons(before) }); });
  const saveGrade = (event, exam) => { event.preventDefault(); saving(async () => { if (!grade.value.trim()) return refuse('lessons.error.grade'); if (await onGrade(exam, { grade: grade.value.trim().slice(0, 12), done_on: exam.done_on || today })) { setGrade(null); onNotify(tr('lessons.gradeSaved', { exam: exam.title })); } return undefined; }); };
  const failedExam = exam => saving(async () => { if (await onGrade(exam, { done_on: today })) onNotify(tr('lessons.notPassedDone', { exam: exam.title }), { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: exam.title }), run: () => onGrade(exam, { done_on: null }) } }); });
  const share = async (student, grid) => {
    const text = [`${tr('lessons.title')}: ${student.name}`, ...grid.days.map((d, i) => { const list = grid.rows.flatMap(r => r.cells[i]); return list.length ? `${weekdayName(i + 1)}: ${list.map(l => `${hm(l.starts_at)} ${l.subject}${l.room ? ` (${l.room})` : ''}`).join(', ')}` : ''; }).filter(Boolean)].join('\n');
    try { if (navigator.share) { await navigator.share({ text }); return; } await navigator.clipboard.writeText(text); onNotify(tr('lessons.copied')); } catch (error) { if (error?.name !== 'AbortError') onNotify(tr('lessons.notCopied'), { error: true }); }
  };

  const newLesson = student => { const last = own(student).at(-1), uni = student.level === 'university'; setForm({ type: 'lesson', id: null, student_id: student.id, subject: '', weekdays: [], starts_at: '', ends_at: '', room: '', teacher: '', bring: '', url: '', weeks: 'all', week_a_on: student.week_a_on || '', from_on: (uni && last?.from_on) || '', until_on: (uni && last?.until_on) || '' }); };
  const edit = (student, l) => setForm({ type: 'lesson', ...Object.fromEntries(Object.entries(l).map(([k, v]) => [k, v ?? ''])), weekdays: [l.weekday], starts_at: hm(l.starts_at), ends_at: hm(l.ends_at), week_a_on: student.week_a_on || '' });
  const newDay = student => { const mine = own(student), weekday = [1, 2, 3, 4, 5].find(n => !mine.some(l => l.weekday === n)) || 1, slot = slots.find(s => s.student_id === student.id && s.kind === 'school' && s.weekday === weekday) || slots.find(s => s.student_id === student.id && s.kind === 'school'); setForm({ type: 'day', student_id: student.id, weekday, starts_at: hm(slot?.starts) || '08:00', length: 60, text: '', replace: true }); };
  const input = (key, label, max, more = {}) => <Field label={tr(label)}><input maxLength={max} autoComplete="off" value={form[key]} onChange={e => set({ [key]: e.target.value })} {...more} /></Field>, typed = (key, label, type, more = {}) => <Field label={tr(label)}><input type={type} value={form[key]} onChange={e => set({ [key]: e.target.value })} {...more} /></Field>;
  const buttons = more => <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('lessons.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('lessons.cancel')}</button>{more}</div>;
  // La materia già scritta porta con sé insegnante e aula, se sono ancora vuoti.
  const pickSubject = (student, value) => { const known = own(student).find(l => l.subject.toLowerCase() === value.trim().toLowerCase()); set({ subject: value, ...(known && !form.id ? { teacher: form.teacher || known.teacher, room: form.room || known.room } : {}) }); };
  const lessonForm = student => <form className="extra-form school-form lesson-form" onSubmit={saveLesson}><h4>{tr(form.id ? 'lessons.edit' : 'lessons.add')}</h4>
    <div className="extra-row"><Field label={tr('lessons.subject')}><input required maxLength={L.subject} autoComplete="off" list={`lessons-subjects-${student.id}`} value={form.subject} onChange={e => pickSubject(student, e.target.value)} /></Field>{input('teacher', 'lessons.teacher', L.teacher)}</div>
    {form.id ? <Field label={tr('lessons.day')}><select value={form.weekdays[0]} onChange={e => set({ weekdays: [Number(e.target.value)] })}>{WEEKDAYS.map(n => <option key={n} value={n}>{weekdayName(n)}</option>)}</select></Field>
      : <fieldset className="school-weekdays"><legend>{tr('lessons.days')}</legend>{WEEKDAYS.slice(0, 6).map(n => <label key={n} className="extra-toggle"><input type="checkbox" checked={form.weekdays.includes(n)} onChange={e => set({ weekdays: e.target.checked ? [...form.weekdays, n] : form.weekdays.filter(x => x !== n) })} />{weekdayName(n)}</label>)}</fieldset>}
    <div className="extra-row">{typed('starts_at', 'lessons.starts', 'time', { required: true })}{typed('ends_at', 'lessons.ends', 'time', { required: true })}</div>
    <div className="extra-row">{input('room', 'lessons.room', L.room)}{input('bring', 'lessons.bring', L.bring)}</div>
    <div className="extra-row"><Field label={tr('lessons.weeks')}><select value={form.weeks} onChange={e => set({ weeks: e.target.value })}>{LESSON_WEEKS.map(w => <option key={w} value={w}>{tr('lessons.weeks.' + w)}</option>)}</select></Field>{form.weeks !== 'all' && typed('week_a_on', 'lessons.weekA', 'date', { required: true })}</div>
    <details className="lesson-more" open={Boolean(form.url || form.from_on || form.until_on) || student.level === 'university'}><summary>{tr('lessons.more')}</summary><div className="extra-row">{typed('from_on', 'lessons.from', 'date')}{typed('until_on', 'lessons.until', 'date')}</div>{typed('url', 'lessons.url', 'url', { placeholder: HTTPS, maxLength: L.url })}</details>
    {buttons(form.id && <button type="button" className="btn btn-soft danger" disabled={working} onClick={() => remove(lessons.find(l => l.id === form.id))}><Trash2 size={15} aria-hidden="true" /> {tr('lessons.delete')}</button>)}</form>;
  const dayForm = student => { const got = form.text.trim() ? parseDay(form.text, { starts: form.starts_at, length: Number(form.length) }) : null, taken = own(student).some(l => l.weekday === form.weekday);
    return <form className="extra-form school-form lesson-form" onSubmit={saveDay}><h4>{tr('lessons.quick')}</h4><p className="muted">{tr('lessons.quickHelp')}</p>
      <div className="extra-row"><Field label={tr('lessons.day')}><select value={form.weekday} onChange={e => set({ weekday: Number(e.target.value) })}>{WEEKDAYS.map(n => <option key={n} value={n}>{weekdayName(n)}</option>)}</select></Field>{typed('starts_at', 'lessons.starts', 'time', { required: true })}<Field label={tr('lessons.length')}><select value={form.length} onChange={e => set({ length: e.target.value })}>{LENGTHS.map(n => <option key={n} value={n}>{tr('lessons.minutes', { count: n })}</option>)}</select></Field></div>
      <Field label={tr('lessons.line')}><textarea className="hand" rows={3} required maxLength={600} value={form.text} placeholder={tr('lessons.lineExample')} onChange={e => set({ text: e.target.value })} /></Field>
      {got?.lessons && <ul className="lesson-preview" aria-label={tr('lessons.preview')}>{got.lessons.map(l => <li key={l.starts_at}><span>{times(l)}</span> <b>{l.subject}</b>{l.room && ` · ${l.room}`}</li>)}</ul>}{got?.error && <p className="garden-warning">{tr(got.error)}</p>}
      {taken && <label className="extra-toggle"><input type="checkbox" checked={form.replace} onChange={e => set({ replace: e.target.checked })} /> {tr('lessons.replace', { day: weekdayName(form.weekday) })}</label>}{buttons()}</form>; };

  const exams = student => { const all = examsOf(events, student.id, today); if (student.level !== 'university' && !all.next.length && !all.waiting.length && !all.passed.length) return null;
    const when = e => [day(e.on_date), hm(e.at_time), e.place].filter(Boolean).join(' · ');
    return <div className="lesson-exams"><h3><NotebookPen size={16} aria-hidden="true" /> {tr('lessons.exams')}</h3>
      {all.passed.length > 0 && <dl className="roster-sum"><div><dt>{tr('lessons.credits')}</dt><dd>{all.credits || '–'}</dd></div>{all.average && <div><dt>{tr('lessons.average')}</dt><dd>{number(all.average)}</dd></div>}{all.weighted && <div><dt>{tr('lessons.weighted')}</dt><dd>{number(all.weighted)}</dd></div>}{student.level === 'university' && all.weighted && <div><dt>{tr('lessons.base')}</dt><dd>{number(finalBase(all.weighted), 1)}</dd></div>}</dl>}
      {all.waiting.length > 0 && <ul className="school-list">{all.waiting.map(e => <li key={e.id}><div className="school-line"><div><b>{e.title}</b><small>{tr('lessons.howWas', { date: day(e.on_date) })}</small></div>{writable && grade?.id !== e.id && <div className="extra-buttons"><button type="button" className="btn btn-soft" aria-label={`${tr('lessons.passed')}: ${e.title}`} onClick={() => setGrade({ id: e.id, value: '' })}><Check size={15} aria-hidden="true" /> {tr('lessons.passed')}</button><button type="button" className="btn btn-soft" disabled={working} aria-label={`${tr('lessons.notPassed')}: ${e.title}`} onClick={() => failedExam(e)}>{tr('lessons.notPassed')}</button></div>}</div>
        {grade?.id === e.id && <form className="extra-form school-form" onSubmit={event => saveGrade(event, e)}><Field label={tr('lessons.grade')}><input required maxLength={12} autoComplete="off" value={grade.value} placeholder={tr('lessons.gradeExample')} onChange={event => setGrade({ ...grade, value: event.target.value })} /></Field><div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('lessons.save')}</button><button type="button" className="btn btn-soft" onClick={() => setGrade(null)}>{tr('lessons.cancel')}</button></div></form>}</li>)}</ul>}
      {all.next.length > 0 && <ul className="school-list">{all.next.map(e => <li key={e.id}><div className="school-line"><div><b>{e.title}</b><small>{when(e)}{e.credits ? ` · ${tr('lessons.creditsShort', { count: e.credits })}` : ''}</small></div></div></li>)}</ul>}
      {!all.next.length && !all.waiting.length && <p className="muted">{tr('lessons.noExams')}</p>}
      {all.passed.length > 0 && <details className="school-past"><summary>{tr('lessons.passedCount', { count: all.passed.length })}</summary><ul className="school-list">{all.passed.map(e => <li key={e.id}><div className="school-line"><div><b>{e.title}</b><small>{[date(e.on_date, { day: 'numeric', month: 'short', year: 'numeric' }), e.credits && tr('lessons.creditsShort', { count: e.credits })].filter(Boolean).join(' · ')}</small></div><b className="lesson-grade hand">{e.grade}</b></div></li>)}</ul></details>}
      {writable && <button type="button" className="btn btn-soft" onClick={() => onExam(student)}><Plus size={15} aria-hidden="true" /> {tr('lessons.addExam')}</button>}</div>; };

  const block = student => {
    const mine = own(student), grid = lessonWeek(student, lessons, events, week), tone = toneOf(lessons, student.id), next = nextLessons(student, lessons, events, today, clock), bring = next ? bringList(next.list) : [], clash = overlaps(lessons, student.id), ready = !mine.length ? fromSlots(student, slots) : [], stops = grid.days.filter(d => d.stop && lessonsOn(student, lessons, events, d.iso, { always: true }).length), editing = form?.student_id === student.id;
    const tag = (l, off) => { const style = `lesson roster-tone-${tone(l.subject)}${off ? ' lesson-off' : ''}`, content = <><b>{l.subject}</b><small>–{hm(l.ends_at)}</small>{l.room && <small>{l.room}</small>}{l.weeks !== 'all' && <small>{tr('lessons.weekShort.' + l.weeks)}</small>}{clash[l.id] && <TriangleAlert size={12} aria-hidden="true" />}{notesOf(stickies.notes, noteOf(l)).length > 0 && <StickyNote size={12} aria-hidden="true" />}</>;
      return writable ? <button key={l.id} type="button" className={style} onClick={() => edit(student, l)}>{content}<span className="year-sr">. {tr('lessons.edit')}</span></button> : <span key={l.id} className={style}>{content}</span>; };
    return <div key={student.id} className="lesson-student">{(students.length > 1 || student.course) && <h3>{student.level === 'university' ? <GraduationCap size={16} aria-hidden="true" /> : <BookOpen size={16} aria-hidden="true" />} {[student.name, student.course].filter(Boolean).join(' · ')}</h3>}
      <datalist id={`lessons-subjects-${student.id}`}>{subjectsOf(lessons, student.id, today).map(s => <option key={s.subject} value={s.subject} />)}</datalist>
      {mine.length > 0 ? <>{next && <div className="lesson-next"><p><b>{next.iso === today ? tr('lessons.today') : day(next.iso)}</b>{next.now && <> · {tr('lessons.now', { subject: next.now.subject, time: hm(next.now.ends_at) })}</>}</p><ol>{next.list.map(l => <li key={l.id}><span>{hm(l.starts_at)}</span> <b>{l.subject}</b>{l.room && <small> {l.room}</small>}{/^https:\/\//.test(l.url || '') && <> <a href={l.url} target="_blank" rel="noreferrer" aria-label={tr('lessons.openNamed', { subject: l.subject })}><ExternalLink size={14} aria-hidden="true" /></a></>} <StickyAction stickies={stickies} about="lesson" id={l.id} name={noteLabel(student, l)} />{hasStickies(stickies, noteOf(l)) && <Stickies stickies={stickies} about="lesson" id={l.id} label={noteLabel(student, l)} name={noteLabel(student, l)} button={false} />}</li>)}</ol>{bring.length > 0 && <p className="lesson-bring"><Backpack size={16} aria-hidden="true" /> {tr('lessons.bringLabel')} <span className="hand">{bring.join(', ')}</span></p>}</div>}
        {grid.letter && <p className="muted">{tr('lessons.weekNow.' + grid.letter)}</p>}
        {grid.rows.length > 0 && <div className="lesson-scroll" role="region" tabIndex={0} aria-label={`${tr('lessons.title')}, ${student.name}`}><table className="lesson-table"><caption className="year-sr">{`${tr('lessons.title')}, ${student.name}`}</caption><thead><tr><th scope="col"><span className="year-sr">{tr('lessons.time')}</span></th>{grid.days.map(d => <th key={d.iso} scope="col" className={d.iso === today ? 'lesson-today' : ''}><span aria-hidden="true">{date(d.iso, { weekday: 'short' })}</span><span className="year-sr">{day(d.iso)}</span></th>)}</tr></thead>
          <tbody>{grid.rows.map(r => <tr key={r.time}><th scope="row">{r.time}</th>{r.cells.map((list, i) => <td key={grid.days[i].iso}>{list.map(l => tag(l, Boolean(grid.days[i].stop)))}</td>)}</tr>)}</tbody></table></div>}
        {stops.length > 0 && <p className="muted">{stops.map(d => tr('lessons.stop.' + d.stop, { day: date(d.iso, { weekday: 'long', day: 'numeric' }) })).join(' ')}</p>}
        {Object.keys(clash).length > 0 && <p className="garden-warning"><TriangleAlert size={15} aria-hidden="true" /> <span>{tr('lessons.clash', { subjects: [...new Set(mine.filter(l => clash[l.id]).map(l => l.subject))].join(', ') })}</span></p>}</>
        : <p className="muted">{tr(student.level === 'university' ? 'lessons.emptyUni' : 'lessons.empty')}</p>}
      {editing && form.type !== 'sheet' && (form.type === 'day' ? dayForm(student) : lessonForm(student))}
      <div className="extra-buttons school-actions">{writable && (!editing || form.type === 'sheet') && <LessonSheet key={student.id} student={student} known={[...new Set(mine.map(l => l.subject))]} hasLessons={mine.length > 0} firstStart={hm(slots.find(s => s.student_id === student.id && s.kind === 'school' && s.starts)?.starts)} weekdayName={weekdayName} working={working} active={editing} onOpen={() => setForm({ type: 'sheet', student_id: student.id })} onClose={() => setForm(null)} onUse={(list, replace) => takeSheet(student, list, replace)} onNotify={onNotify} />}
        {!editing && <>{writable && <>{ready.length > 0 && <button type="button" className="btn btn-primary" disabled={working} aria-label={`${tr('lessons.fill')}, ${student.name}`} onClick={() => fill(student)}><WandSparkles size={15} aria-hidden="true" /> {tr('lessons.fill')}</button>}<button type="button" className="btn btn-soft" aria-label={`${tr('lessons.quick')}, ${student.name}`} onClick={() => newDay(student)}><Pencil size={15} aria-hidden="true" /> {tr('lessons.quick')}</button><button type="button" className="btn btn-soft" aria-label={`${tr('lessons.add')}, ${student.name}`} onClick={() => newLesson(student)}><Plus size={15} aria-hidden="true" /> {tr('lessons.add')}</button></>}{mine.length > 0 && <button type="button" className="btn btn-soft" aria-label={`${tr('lessons.share')}, ${student.name}`} onClick={() => share(student, grid)}><Share2 size={15} aria-hidden="true" /> {tr('lessons.share')}</button>}</>}</div>
      {mine.length > 0 && <details className="school-past"><summary>{tr('lessons.subjects')}</summary><ul className="school-list">{subjectsOf(lessons, student.id, today).map(s => <li key={s.subject}><div className="school-line"><div><b><i className={`lesson-dot roster-tone-${tone(s.subject)}`} aria-hidden="true" /> {s.subject}</b><small>{[s.teachers.join(', '), tr('lessons.hoursWeek', { count: s.minutes === 60 ? 1 : number(s.minutes / 60) }), s.rooms.join(', ')].filter(Boolean).join(' · ')}</small></div></div></li>)}</ul></details>}
      {exams(student)}</div>;
  };
  if (state === 'missing' || !students.length) return null;
  return <section className="panel extra-panel lessons" aria-labelledby="lessons-title"><h2 id="lessons-title"><BookOpen size={19} aria-hidden="true" /> {tr('lessons.title')}</h2>
    {state === readFailed && <LoadProblem text="general.readFailed" onRetry={load} />}{state === 'loading' && <p className="muted">{tr('general.loading')}</p>}
    {state === 'ready' && students.map(block)}</section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.lessons.json).
export default withSection('lessons', LessonsPart);
