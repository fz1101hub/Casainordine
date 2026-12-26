'use client';
// Pratiche e documenti (scelta dell'utente del 26 dicembre 2026, giro 16; migrate_v103): ISEE, passaporto, residenza…
// con i documenti da raccogliere, la scadenza, l'appuntamento e a che punto sono. Gli elenchi pronti sono indicativi e
// lo dicono: il sito dell'ufficio resta la fonte. L'avviso lo manda lib/procedure-alerts.mjs.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, Check, ChevronDown, FileCheck2, Info, Pencil, Plus, RotateCcw, Send, Trash2 } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { newId, useSpaceRows } from './use-space-rows';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { PROCEDURE_KINDS, PROCEDURE_LIMITS, daysTo, docOrder, newDocs, nextDate, normalizeProcedure, parseDocs, procedureGroups, renewsDocument, sameProcedure } from '../lib/procedures.mjs';

const BLANK = { id: null, kind: 'isee', title: '', who: '', office: '', due_on: '', appointment_on: '', appointment_time: '', reference: '', notes: '', remind: true, list: true };
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function ProceduresSection({ client, demo, user, homeId, canWrite, onNotify = () => {}, intent = null, onIntentDone = () => {}, onNavigate = () => {} }) {
  const { t: tr, date } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_procedures' });
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest();
  const [docs, setDocs] = useState([]), [open, setOpen] = useState(null), [form, setForm] = useState(null), [text, setText] = useState('');
  const today = todayRome(), day = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' }), clock = value => (value ? String(value).slice(0, 5) : '');
  useEffect(() => { setOpen(null); setForm(null); setText(''); setDocs([]); }, [homeId, user?.id]);
  const ids = rows.map(r => r.id).sort().join();
  const loadDocs = useCallback(async () => {
    const fresh = begin();
    if (demo || !client || !ids) return;
    const { data, error } = await selectIn((part, count) => client.from('home_procedure_docs').select('*', count ? { count: 'exact' } : undefined).in('procedure_id', part).order('id'), ids.split(','));
    if (!fresh()) return;
    if (error) notifyNow(friendlyError(error, trNow), { error: true }); else setDocs(data || []);
  }, [client, demo, ids, begin, notifyNow, trNow]);
  useEffect(() => { loadDocs(); }, [loadDocs]);

  // Da «Documenti di famiglia»: la pratica già compilata, oppure quella già aperta per la stessa persona.
  const startIntent = useStableCallback(wanted => {
    const same = sameProcedure(rows, wanted); onIntentDone();
    if (same) { setForm(null); setOpen(same.id); notifyNow(tr('procedures.already', { title: same.title })); } else if (writable) setForm({ ...BLANK, ...wanted });
  });
  useEffect(() => { if (intent && !loading && missing === false) startIntent(intent); }, [intent, loading, missing, startIntent]);
  const groups = useMemo(() => procedureGroups(rows, today), [rows, today]), docsOf = id => docs.filter(d => d.procedure_id === id).sort(docOrder);
  const set = patch => setForm(f => ({ ...f, ...patch }));
  async function addDocs(id, titles) {
    const list = newDocs(titles, docsOf(id)).map(d => ({ ...d, procedure_id: id }));
    if (!list.length) return true;
    const { data, error } = demo ? { data: list.map(d => ({ ...d, id: newId() })) } : await client.from('home_procedure_docs').insert(list).select('*');
    if (failed(error)) return false;
    setDocs(all => [...all.filter(d => !(data || []).some(x => x.id === d.id)), ...(data || [])]); return true;
  }
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeProcedure({ ...form, title: form.title.trim() || (form.kind === 'other' ? '' : tr('procedures.kind.' + form.kind)) });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= PROCEDURE_LIMITS.perSpace) { onNotify(tr('procedures.error.limit'), { error: true }); return; }
    const row = await save(form.id, form.id ? result.value : { ...result.value, status: 'todo', done_on: null });
    if (!row) return;
    if (!form.id) { setOpen(row.id); if (form.list && row.kind !== 'other') await addDocs(row.id, parseDocs(tr('procedures.docs.' + row.kind))); }
    setForm(null); onNotify(tr('procedures.saved', { title: row.title }));
  }); };
  const move = (p, status) => saving(async () => {
    const before = { status: p.status, done_on: p.done_on }, row = await save(p.id, { status, done_on: status === 'done' ? today : null });
    if (row) onNotify(tr('procedures.moved.' + status, { title: p.title }), { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: p.title }), run: () => saving(() => save(p.id, before)) } });
  });
  const drop = async p => { if (await remove(p, { title: p.title, question: tr('procedures.deleteConfirm', { title: p.title }), message: tr('procedures.deleted', { title: p.title }), confirmLabel: tr('procedures.delete') })) setForm(null); };
  // La spunta si vede subito; se non si salva torna com'era.
  async function tick(d) {
    if (!writable) return;
    const put = row => setDocs(all => all.map(x => (x.id === d.id ? row : x)));
    put({ ...d, have: !d.have });
    if (demo) return;
    const { data, error } = await client.from('home_procedure_docs').update({ have: !d.have }).eq('id', d.id).select('id');
    if (error || !data?.length) { put(d); onNotify(error ? friendlyError(error, tr) : tr('procedures.changed'), { error: true }); if (!error) loadDocs(); }
  }
  async function dropDoc(d) {
    if (!demo && failed((await client.from('home_procedure_docs').delete().eq('id', d.id)).error)) return;
    const before = docs; setDocs(all => all.filter(x => x.id !== d.id));
    await notifyDeleted({ client, demo, table: 'home_procedure_docs', id: d.id, title: d.title, message: tr('procedures.deleted', { title: d.title }), tr, onNotify, reload: loadDocs, restore: () => setDocs(before) });
  }
  const addDoc = (event, p) => { event.preventDefault(); saving(async () => { const title = text.trim(); if (title.length < 2) { onNotify(tr('procedures.error.doc'), { error: true }); return; } if (docsOf(p.id).length >= PROCEDURE_LIMITS.docs) { onNotify(tr('procedures.error.docs'), { error: true }); return; } if (await addDocs(p.id, [title.replace(/\|/g, '/')])) setText(''); }); };

  const procedureForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'procedures.editTitle' : 'procedures.add')}</h3>
    <div className="extra-row"><Field label={tr('procedures.kind')}><select value={form.kind} onChange={e => set({ kind: e.target.value })}>{PROCEDURE_KINDS.map(k => <option key={k} value={k}>{tr('procedures.kind.' + k)}</option>)}</select></Field>
      <Field label={tr('procedures.title')}><input required={form.kind === 'other'} minLength={2} maxLength={PROCEDURE_LIMITS.title} value={form.title} placeholder={form.kind === 'other' ? tr('procedures.titlePlaceholder') : tr('procedures.kind.' + form.kind)} onChange={e => set({ title: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('procedures.who')}><input maxLength={PROCEDURE_LIMITS.who} value={form.who} onChange={e => set({ who: e.target.value })} /></Field><Field label={tr('procedures.due')}><input type="date" value={form.due_on} onChange={e => set({ due_on: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('procedures.appointment')}><input type="date" value={form.appointment_on} onChange={e => set({ appointment_on: e.target.value })} /></Field><Field label={tr('procedures.time')}><input type="time" value={form.appointment_time} onChange={e => set({ appointment_time: e.target.value })} /></Field></div>
    <Field label={tr('procedures.office')}><input maxLength={PROCEDURE_LIMITS.office} value={form.office} onChange={e => set({ office: e.target.value })} /></Field>
    <Field label={tr('procedures.reference')}><input maxLength={PROCEDURE_LIMITS.reference} autoComplete="off" value={form.reference} onChange={e => set({ reference: e.target.value })} /></Field>
    <Field label={tr('procedures.notes')}><textarea rows={2} maxLength={PROCEDURE_LIMITS.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
    {!form.id && form.kind !== 'other' && <label className="extra-toggle"><input type="checkbox" checked={form.list} onChange={e => set({ list: e.target.checked })} /> {tr('procedures.withList')}</label>}
    <label className="extra-toggle"><input type="checkbox" checked={form.remind} onChange={e => set({ remind: e.target.checked })} /> {tr('procedures.remind')}</label>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('procedures.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('procedures.cancel')}</button></div></form>;
  const act = (p, status, Icon, primary) => <button type="button" className={`btn ${primary ? 'btn-primary' : 'btn-soft'}`} disabled={working} aria-label={tr(`procedures.to.${status}Named`, { title: p.title })} onClick={() => move(p, status)}><Icon size={15} /> {tr('procedures.to.' + status)}</button>;
  const panel = p => {
    const shown = open === p.id, list = docsOf(p.id), have = list.filter(d => d.have).length, next = nextDate(p, today), days = next ? daysTo(today, next) : null;
    return <li key={p.id} className="panel extra-panel trip"><div className="cards-head"><div><h2><button type="button" className="trip-toggle" aria-expanded={shown} onClick={() => { setForm(null); setText(''); setOpen(shown ? null : p.id); }}><FileCheck2 size={19} aria-hidden="true" /> {p.title} <ChevronDown size={17} aria-hidden="true" /></button></h2>
      <small>{[p.who, tr('procedures.status.' + p.status), p.status === 'done' ? day(p.done_on) : '', list.length ? tr('procedures.progress', { have, total: list.length }) : ''].filter(Boolean).join(' · ')}</small>
      {p.status === 'todo' && p.due_on && <small><span className={days !== null && p.due_on <= next && days <= PROCEDURE_LIMITS.remindDays ? 'extra-pill cards-soon' : ''}>{tr(p.due_on < today ? 'procedures.late' : 'procedures.dueOn', { date: day(p.due_on) })}</span></small>}
      {p.status !== 'done' && p.appointment_on && <small><CalendarClock size={13} aria-hidden="true" /> {tr('procedures.appointmentOn', { date: day(p.appointment_on), time: clock(p.appointment_time) }).trim()}{p.office && ` · ${p.office}`}</small>}
      {p.reference && <small>{tr('procedures.referenceIs', { code: p.reference })}</small>}{shown && !p.appointment_on && p.office && <small>{p.office}</small>}{shown && p.notes && <small className="trip-notes">{p.notes}</small>}</div>
      {writable && shown && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('procedures.editNamed', { title: p.title })} title={tr('procedures.edit')} onClick={() => setForm({ ...BLANK, ...p, due_on: p.due_on || '', appointment_on: p.appointment_on || '', appointment_time: clock(p.appointment_time) })}><Pencil size={16} /></button><button type="button" className="icon-button danger" aria-label={tr('procedures.deleteNamed', { title: p.title })} title={tr('procedures.delete')} onClick={() => drop(p)}><Trash2 size={16} /></button></div>}</div>
      {form?.id === p.id && procedureForm()}
      {shown && <>{p.status === 'done' && renewsDocument(p) && <p className="procedure-hint"><button type="button" className="text-link" onClick={() => onNavigate('iddocs')}>{tr('procedures.updateDocument')}</button></p>}{p.status !== 'done' && p.kind !== 'other' && <p className="muted procedure-hint">{tr('procedures.hint.' + p.kind)}</p>}
        <div className="trip-who"><h3>{tr('procedures.docsTitle')}</h3>{list.length > 0 && <progress max={list.length} value={have} aria-label={tr('procedures.docsTitle')} />}
          {list.length ? <ul>{list.map(d => <li key={d.id}><label className={d.have ? 'packed' : ''}><input type="checkbox" checked={d.have} disabled={!writable} onChange={() => tick(d)} /> <span>{d.title}</span></label>{writable && <button type="button" className="icon-button danger" aria-label={tr('procedures.deleteNamed', { title: d.title })} title={tr('procedures.delete')} onClick={() => dropDoc(d)}><Trash2 size={14} /></button>}</li>)}</ul> : <p className="muted">{tr('procedures.noDocs')}</p>}
          {list.length > 0 && p.kind !== 'other' && <small className="muted">{tr('procedures.disclaimer')}</small>}</div>
        {writable && <><form className="extra-form cards-form" onSubmit={e => addDoc(e, p)}><div className="extra-row"><Field label={tr('procedures.addDoc')}><input required minLength={2} maxLength={PROCEDURE_LIMITS.doc} value={text} onChange={e => setText(e.target.value)} /></Field><button className="btn btn-soft" disabled={working}><Plus size={15} /> {tr('procedures.addButton')}</button></div></form>
          <div className="extra-buttons cards-actions">{p.status === 'todo' && act(p, 'waiting', Send, true)}{p.status !== 'done' && act(p, 'done', Check, p.status === 'waiting')}{p.status !== 'todo' && act(p, 'todo', RotateCcw)}</div></>}</>}</li>;
  };
  const block = key => groups[key].length > 0 && <section aria-labelledby={`procedures-${key}`} className="procedures-block"><h2 id={`procedures-${key}`} className="procedures-title">{tr('procedures.group.' + key)}</h2><ul className="trip-list">{groups[key].map(panel)}</ul></section>;

  return <div className="extra-main cards trips procedures">
    <div className="page-heading"><div><div className="eyebrow">{tr('procedures.eyebrow')}</div><h1>{tr('nav.procedures')}</h1><p>{tr('procedures.help')}</p></div>
      {writable && !missing && !loading && !(form && !form.id) && <div className="heading-actions"><button type="button" className="btn btn-primary" onClick={() => setForm(BLANK)}><Plus size={17} /> {tr('procedures.add')}</button></div>}</div>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('procedures.migration')}</p></div>}
    {demo && <div className="informative"><Info size={17} /><p>{tr('procedures.demo')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {form && !form.id && <section className="panel extra-panel">{procedureForm()}</section>}
      {!rows.length && !(form && !form.id) && <section className="panel extra-panel"><p className="muted">{tr('procedures.none')}</p></section>}
      {block('todo')}{block('waiting')}
      {groups.done.length > 0 && <details className="cards-closed"><summary>{tr('procedures.closed', { count: groups.done.length })}</summary><ul className="trip-list">{groups.done.map(panel)}</ul></details>}</>)}
  </div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.procedures.json).
export default withSection('procedures', ProceduresSection);
