'use client';
// L'orario delle lezioni da una foto, da un PDF o da un testo incollato (scelta dell'utente del 29 dicembre 2026, giro 23), dentro
// l'orario di un figlio (Lessons.jsx): si sceglie il file, si controllano materie e ore, e poi si salva. Il file si legge sul
// dispositivo e non si conserva (lib/document-reader.js, lib/lesson-sheet.mjs).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ClipboardPaste } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import { friendlyError } from '../lib/friendly-error.mjs';
import { LESSON_LIMITS as L } from '../lib/lessons.mjs';
import { fixItems, guessPage, lessonsFromText, needsTimes, sheetSubjects, timedLessons } from '../lib/lesson-sheet.mjs';

const LENGTHS = Object.freeze([45, 50, 55, 60, 90, 120]);
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

export default function LessonSheet({ student, known, hasLessons, firstStart, weekdayName, working, active, onOpen, onClose, onUse, onNotify }) {
  const { t: tr } = useLanguage(), picker = useRef(null), open = useRef(null), turn = useRef(0), [busy, setBusy] = useState(''), [found, setFound] = useState(null), [paste, setPaste] = useState(null), [fixes, setFixes] = useState({}), [time, setTime] = useState({ starts: firstStart || '08:00', length: 60 }), [replace, setReplace] = useState(true);
  const close = () => { turn.current++; open.current?.close(); open.current = null; setFound(null); setPaste(null); setBusy(''); setFixes({}); };
  useEffect(() => () => { turn.current++; open.current?.close(); open.current = null; }, []);
  const cancel = () => { close(); onClose(); };
  const show = (sheet, base) => { setFixes(Object.fromEntries(sheetSubjects(sheet.items).map(s => [s.key, { subject: s.subject, teacher: s.teacher }]))); setFound({ ...base, sheet }); };
  async function choose(file, page) {
    const mine = ++turn.current, base = { pages: file.pages.map(p => p.title), page }; setFound({ ...base, sheet: null }); if (page < 0) return; setBusy(tr('lessons.sheet.finding'));
    try { const sheet = await file.pages[page].read(known, step => { if (mine === turn.current) setBusy(tr(step.key, step.params)); }); if (mine !== turn.current) return; if (!sheet?.items.length) { onNotify(tr('lessons.sheet.nothing'), { error: true }); if (file.pages.length < 2) { cancel(); return; } setFound({ ...base, page: -1, sheet: null }); return; } show(sheet, { ...base, picture: file.pages[page].picture() }); }
    catch (error) { if (mine === turn.current) { onNotify(friendlyError(error, tr), { error: true }); cancel(); } } finally { if (mine === turn.current) setBusy(''); }
  }
  async function read(event) {
    const file = event.target.files?.[0]; event.target.value = ''; if (!file || busy) return; close(); onOpen(); const mine = ++turn.current; setBusy(tr('import.preparing'));
    try { const { openTimetable } = await import('../lib/document-reader.js'), opened = await openTimetable(file, step => { if (mine === turn.current) setBusy(tr(step.key, step.params)); }); if (mine !== turn.current) { opened.close(); return; } open.current = opened; await choose(opened, guessPage(opened.pages.map(p => p.title), student.class_name)); }
    catch (error) { if (mine === turn.current) { onNotify(friendlyError(error, tr), { error: true }); cancel(); } }
  }
  const readText = event => { event.preventDefault(); const sheet = lessonsFromText(paste, known); if (!sheet) { onNotify(tr('lessons.sheet.nothingText'), { error: true }); return; } setPaste(null); show(sheet, { pages: [''], page: 0, picture: '' }); };
  const sheet = found?.sheet, lessons = useMemo(() => (sheet ? timedLessons({ ...sheet, items: fixItems(sheet.items, fixes) }, { starts: time.starts || '08:00', length: Number(time.length) }) : []), [sheet, fixes, time]), subjects = sheet ? sheetSubjects(sheet.items) : [], days = [1, 2, 3, 4, 5, 6, 7].map(n => ({ n, list: lessons.filter(l => l.weekday === n) })).filter(d => d.list.length);
  const fix = (key, patch) => setFixes(f => ({ ...f, [key]: { ...f[key], ...patch } }));
  const use = async event => { event.preventDefault(); if (await onUse(lessons, hasLessons && replace)) close(); };
  const startPaste = () => { close(); onOpen(); setPaste(''); };
  return <>
    {!active && <><button type="button" className="btn btn-soft" aria-label={`${tr('lessons.sheet.open')}, ${student.name}`} disabled={Boolean(busy)} onClick={() => picker.current?.click()}><Camera size={15} aria-hidden="true" /> {tr('lessons.sheet.open')}</button><button type="button" className="btn btn-soft" aria-label={`${tr('lessons.sheet.paste')}, ${student.name}`} onClick={startPaste}><ClipboardPaste size={15} aria-hidden="true" /> {tr('lessons.sheet.paste')}</button></>}
    <input ref={picker} hidden type="file" aria-label={`${tr('lessons.sheet.open')}, ${student.name}`} accept="image/*,.heic,.heif,application/pdf,.pdf" onChange={read} />
    {active && <div className="lesson-sheet">
      {busy && <p className="roster-sheet-busy" role="status">{busy}</p>}
      {paste !== null && <form className="extra-form school-form" onSubmit={readText}><h4>{tr('lessons.sheet.paste')}</h4><p className="muted">{tr('lessons.sheet.pasteHelp')}</p><Field label={tr('lessons.sheet.text')}><textarea rows={6} required maxLength={8000} value={paste} placeholder={tr('lessons.sheet.textExample')} onChange={e => setPaste(e.target.value)} /></Field><div className="extra-buttons"><button className="btn btn-primary">{tr('lessons.sheet.read')}</button><button type="button" className="btn btn-soft" onClick={cancel}>{tr('lessons.cancel')}</button></div></form>}
      {found && found.pages.length > 1 && <Field label={tr('lessons.sheet.page')}><select value={found.page < 0 ? '' : String(found.page)} disabled={Boolean(busy)} onChange={e => choose(open.current, e.target.value === '' ? -1 : Number(e.target.value))}><option value="">{tr('lessons.sheet.pickPage')}</option>{found.pages.map((title, i) => <option key={i} value={i}>{title.slice(0, 60) || tr('lessons.sheet.pageN', { number: i + 1 })}</option>)}</select></Field>}
      {sheet && <form className="extra-form school-form" onSubmit={use}><h4>{tr('lessons.sheet.title')}</h4><p className="muted">{tr('lessons.sheet.help')}</p>
        {found.picture && <details className="lesson-more"><summary>{tr('lessons.sheet.compare')}</summary><div className="roster-sheet-picture" tabIndex={0} role="region" aria-label={tr('lessons.sheet.compare')}><img src={found.picture} alt={tr('lessons.sheet.compare')} /></div></details>}
        {needsTimes(sheet) && <div className="extra-row"><Field label={tr('lessons.sheet.first')}><input type="time" required value={time.starts} onChange={e => setTime(t => ({ ...t, starts: e.target.value }))} /></Field><Field label={tr('lessons.length')}><select value={time.length} onChange={e => setTime(t => ({ ...t, length: e.target.value }))}>{LENGTHS.map(n => <option key={n} value={n}>{tr('lessons.minutes', { count: n })}</option>)}</select></Field></div>}
        <fieldset className="lesson-sheet-subjects"><legend>{tr('lessons.sheet.subjects')}</legend>{subjects.map(s => { const f = fixes[s.key] || {}; return <div key={s.key} className={f.skip ? 'lesson-skip' : ''}><input aria-label={tr('lessons.sheet.subjectNamed', { subject: s.subject })} maxLength={L.subject} list={`lessons-subjects-${student.id}`} value={f.subject ?? s.subject} disabled={f.skip} onChange={e => fix(s.key, { subject: e.target.value })} /><input aria-label={tr('lessons.sheet.teacherNamed', { subject: s.subject })} placeholder={tr('lessons.teacher')} maxLength={L.teacher} value={f.teacher ?? s.teacher} disabled={f.skip} onChange={e => fix(s.key, { teacher: e.target.value })} /><label className="extra-toggle"><input type="checkbox" checked={!f.skip} onChange={e => fix(s.key, { skip: !e.target.checked })} /><span className="year-sr">{tr('lessons.sheet.keep', { subject: s.subject })}</span></label></div>; })}</fieldset>
        <div className="lesson-sheet-days" aria-label={tr('lessons.preview')} role="group">{days.map(d => <div key={d.n}><b>{weekdayName(d.n)}</b><ul className="lesson-preview">{d.list.map(l => <li key={l.starts_at}><span>{l.starts_at}–{l.ends_at}</span> <b>{l.subject}</b>{l.room && ` · ${l.room}`}</li>)}</ul></div>)}</div>
        <p className="muted">{tr('lessons.sheet.after')}</p>{hasLessons && <label className="extra-toggle"><input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} /> {tr('lessons.sheet.replace')}</label>}
        <div className="extra-buttons"><button className="btn btn-primary" disabled={working || !lessons.length}>{tr('lessons.sheet.use', { count: lessons.length })}</button><button type="button" className="btn btn-soft" onClick={cancel}>{tr('lessons.cancel')}</button></div></form>}
      {!sheet && paste === null && <button type="button" className="btn btn-soft" onClick={cancel}>{tr('lessons.cancel')}</button>}</div>}
  </>;
}
