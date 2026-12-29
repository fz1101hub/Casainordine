'use client';
// I compiti dal registro o dal diario (scelta dell'utente del 29 dicembre 2026, giro 24): una foto, una schermata, un PDF o il testo
// copiato. Si controlla ogni riga accanto alla foto e poi si salva. Il file si legge sul dispositivo e non si conserva
// (lib/document-reader.js, lib/homework-sheet.mjs). La scrittura a mano spesso non si legge: allora si scrive o si detta guardando la foto.
import { useEffect, useRef, useState } from 'react';
import { Camera, ClipboardPaste, Plus } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import { friendlyError } from '../lib/friendly-error.mjs';
import { HOMEWORK_SHEET, homeworkFromText } from '../lib/homework-sheet.mjs';
import { HOMEWORK_LIMITS as L, nextLesson, normalizeHomework, sameHomework } from '../lib/homework.mjs';

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

export default function HomeworkSheet({ students, lessons, events, rows, today, working, active, onOpen, onClose, onUse, onNotify }) {
  const { t: tr, date } = useLanguage(), picker = useRef(null), turn = useRef(0), [busy, setBusy] = useState(''), [paste, setPaste] = useState(null), [found, setFound] = useState(null), [who, setWho] = useState('');
  const student = students.find(s => s.id === who) || students[0], known = [...new Set(lessons.filter(l => l.student_id === student?.id).map(l => l.subject))];
  const clear = () => { turn.current++; setFound(old => { if (old?.picture) URL.revokeObjectURL(old.picture); return null; }); setPaste(null); setBusy(''); }, cancel = () => { clear(); onClose(); };
  useEffect(() => () => { turn.current++; }, []);
  const blank = () => ({ key: `${Date.now()}-${Math.random()}`, use: true, subject: '', title: '', due_on: '', kind: 'homework' });
  // Un compito senza giorno va alla prossima lezione di quella materia, se l'orario c'è; uno già segnato parte senza spunta.
  const ready = (items, kid) => items.map((i, n) => { const guess = i.due_on ? '' : nextLesson(kid, lessons, events, i.subject, today), row = { ...i, due_on: i.due_on || guess, guess: Boolean(guess), key: String(n) }; return { ...row, twice: rows.some(r => r.student_id === kid.id && sameHomework(r, row)), use: !rows.some(r => r.student_id === kid.id && sameHomework(r, row)) }; });
  const show = (items, more = {}) => setFound({ rows: items.length ? ready(items, student) : [blank()], few: !items.length, ...more });
  async function read(event) {
    const file = event.target.files?.[0]; event.target.value = ''; if (!file || busy) return; clear(); onOpen(); const mine = ++turn.current; setBusy(tr('import.preparing'));
    try { const { readTextPage } = await import('../lib/document-reader.js'), page = await readTextPage(file, step => { if (mine === turn.current) setBusy(tr(step.key, step.params)); }, text => homeworkFromText(text, { today, known }).filter(i => i.subject).length); if (mine !== turn.current) return; show(homeworkFromText(page.text, { today, known }), { picture: page.picture ? URL.createObjectURL(page.picture) : '', poor: page.poor }); }
    catch (error) { if (mine === turn.current) { onNotify(friendlyError(error, tr), { error: true }); cancel(); } } finally { if (mine === turn.current) setBusy(''); }
  }
  const readText = event => { event.preventDefault(); const items = homeworkFromText(paste, { today, known }); if (!items.length) { onNotify(tr('homework.sheet.nothing'), { error: true }); return; } setPaste(null); show(items); };
  const edit = (key, patch) => setFound(f => ({ ...f, rows: f.rows.map(r => (r.key === key ? { ...r, ...patch } : r)) })), chosen = found?.rows.filter(r => r.use && (r.title.trim() || !found.few || found.rows.length > 1)) || [];
  const use = async event => { event.preventDefault(); const ready = []; for (const r of chosen) { const result = normalizeHomework(r); if (result.error) { onNotify(tr(result.error), { error: true }); return; } ready.push({ ...result.value, kind: r.kind }); } if (ready.length && await onUse(student.id, ready)) clear(); };
  return <>
    {!active && <><button type="button" className="btn btn-soft" disabled={Boolean(busy)} onClick={() => picker.current?.click()}><Camera size={15} aria-hidden="true" /> {tr('homework.sheet.photo')}</button><button type="button" className="btn btn-soft" onClick={() => { clear(); onOpen(); setPaste(''); }}><ClipboardPaste size={15} aria-hidden="true" /> {tr('homework.sheet.paste')}</button></>}
    <input ref={picker} hidden type="file" aria-label={tr('homework.sheet.photo')} accept="image/*,.heic,.heif,application/pdf,.pdf" onChange={read} />
    {active && <div className="homework-sheet">{busy && <p className="roster-sheet-busy" role="status">{busy}</p>}
      {students.length > 1 && <Field label={tr('homework.who')}><select value={student.id} onChange={e => setWho(e.target.value)}>{students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>}
      {paste !== null && <form className="extra-form school-form" onSubmit={readText}><h3>{tr('homework.sheet.paste')}</h3><p className="muted">{tr('homework.sheet.pasteHelp')}</p><Field label={tr('homework.sheet.text')}><textarea rows={7} required maxLength={HOMEWORK_SHEET.text} value={paste} placeholder={tr('homework.sheet.example')} onChange={e => setPaste(e.target.value)} /></Field><div className="extra-buttons"><button className="btn btn-primary">{tr('homework.sheet.read')}</button><button type="button" className="btn btn-soft" onClick={cancel}>{tr('homework.cancel')}</button></div></form>}
      {found && <form className="extra-form school-form" onSubmit={use}><h3>{tr('homework.sheet.check')}</h3><p className={found.poor || found.few ? 'garden-warning' : 'muted'}>{tr(found.poor || found.few ? 'homework.sheet.poor' : 'homework.sheet.checkHelp')}</p>
        {found.picture && <div className="roster-sheet-picture homework-picture" tabIndex={0} role="region" aria-label={tr('homework.sheet.picture')}><img src={found.picture} alt={tr('homework.sheet.picture')} /></div>}
        <datalist id="homework-subjects-sheet">{known.map(s => <option key={s} value={s} />)}</datalist>
        <ul className="homework-rows">{found.rows.map((r, i) => <li key={r.key} className={r.use ? '' : 'homework-off'}><label className="extra-toggle"><input type="checkbox" checked={r.use} onChange={e => edit(r.key, { use: e.target.checked })} /> <span>{tr('homework.sheet.row', { number: i + 1 })}{r.twice && <> · {tr('homework.sheet.twice')}</>}</span></label>
          {r.use && <><div className="extra-row"><Field label={tr('homework.subject')}><input maxLength={L.subject} list="homework-subjects-sheet" value={r.subject} onChange={e => edit(r.key, { subject: e.target.value })} /></Field><Field label={tr('homework.due')}><input type="date" required value={r.due_on} onChange={e => edit(r.key, { due_on: e.target.value, guess: false })} /></Field><Field label={tr('homework.sheet.kind')}><select value={r.kind} onChange={e => edit(r.key, { kind: e.target.value })}><option value="homework">{tr('homework.sheet.kind.homework')}</option><option value="test">{tr('homework.sheet.kind.test')}</option></select></Field></div>{r.guess && <small className="muted">{tr('homework.sheet.guess', { date: date(r.due_on, { weekday: 'long', day: 'numeric', month: 'long' }) })}</small>}
            <Field label={tr('homework.what')}><textarea className="hand" rows={2} required maxLength={L.title} value={r.title} onChange={e => edit(r.key, { title: e.target.value })} /></Field></>}</li>)}</ul>
        <button type="button" className="btn btn-soft" onClick={() => setFound(f => ({ ...f, rows: [...f.rows, blank()] }))}><Plus size={15} aria-hidden="true" /> {tr('homework.sheet.more')}</button>
        <div className="extra-buttons"><button className="btn btn-primary" disabled={working || !chosen.length}>{tr('homework.sheet.use', { count: chosen.length })}</button><button type="button" className="btn btn-soft" onClick={cancel}>{tr('homework.cancel')}</button></div></form>}
      {busy && <button type="button" className="btn btn-soft" onClick={cancel}>{tr('homework.cancel')}</button>}</div>}
  </>;
}
