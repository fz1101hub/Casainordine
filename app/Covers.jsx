'use client';
// Chi sta con i figli quando chi li ha è al lavoro (scelta dell'utente del 28 dicembre 2026, giro 21; migrate_v126). Lo stesso
// pannello sta nella pagina dei turni e in quella dei figli con due case: chi, quando, se ha detto di sì; e dopo, con un tocco,
// le ore fra quelle della babysitter. draft: una sera già scelta dall'elenco delle notti scoperte. I conti sono in lib/covers.mjs.
import { useEffect, useState } from 'react';
import { Baby, Check, Clock, Pencil, Plus, Send, Trash2, X } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import { COVER_LIMITS as L, coverHours, hm, hoursToLog, nextCovers, normalizeCover } from '../lib/covers.mjs';
import { numberFormat } from '../lib/formats.mjs';

const SOMEONE = '';
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }
const blank = (today, workers, kids) => ({ id: null, on_date: today, starts_at: '20:00', ends_at: '23:00', worker_id: workers[0]?.id || SOMEONE, who: '', children: kids, state: 'asked', notes: '' });

export default function Covers({ client, demo, user, covers, today, kids = '', draft = null, onDraft = () => {}, onNotify }) {
  const { t: tr, date, locale } = useLanguage(), number = value => numberFormat(locale, { maximumFractionDigits: 2 }).format(value), { rows, workers, writable, working, saving, save, remove, failed } = covers, [form, setForm] = useState(null), set = patch => setForm(f => ({ ...f, ...patch }));
  useEffect(() => { if (draft) setForm({ ...blank(today, workers, kids), ...draft }); }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const long = iso => date(iso, { weekday: 'long', day: 'numeric', month: 'long' }), times = c => tr('covers.times', { from: hm(c.starts_at), to: hm(c.ends_at) }), named = c => `${c.who}, ${long(c.on_date)}`, next = nextCovers(rows, today), log = hoursToLog(rows, today), close = () => { setForm(null); onDraft(null); };
  const ask = async c => { const text = tr(c.children ? 'covers.message' : 'covers.messagePlain', { who: c.who, children: c.children, day: long(c.on_date), from: hm(c.starts_at), to: hm(c.ends_at) }); try { if (navigator.share) { await navigator.share({ text }); return; } await navigator.clipboard.writeText(text); onNotify(tr('covers.copied')); } catch (error) { if (error?.name !== 'AbortError') onNotify(tr('covers.notCopied'), { error: true }); } };
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeCover(form, workers); if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= L.perSpace) { onNotify(tr('covers.error.limit'), { error: true }); return; }
    const row = await save(form.id, result.value); if (row) { close(); onNotify(tr('covers.saved', { who: row.who, day: long(row.on_date) })); }
  }); };
  const answer = (c, state) => saving(async () => { if (await save(c.id, { state })) onNotify(tr(state === 'yes' ? 'covers.saidYesDone' : 'covers.saidNoDone', { who: c.who })); });
  // Le ore vanno fra quelle della babysitter: da lì si correggono o si eliminano.
  const logHours = c => saving(async () => {
    const hours = coverHours(c); if (!demo && failed((await client.from('home_worker_entries').insert({ worker_id: c.worker_id, kind: 'hours', on_date: c.on_date, hours, notes: times(c), created_by: user.id })).error)) return;
    if (await save(c.id, { logged: true })) onNotify(tr('covers.logged', { who: c.who, hours: number(hours) }));
  });
  const drop = c => remove(c, { title: named(c), message: tr('covers.deleted', { who: c.who }) });
  const coverForm = form && <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'covers.editTitle' : 'covers.add')}</h3>
    {workers.length > 0 && <Field label={tr('covers.person')}><select value={form.worker_id || SOMEONE} onChange={e => set({ worker_id: e.target.value })}>{workers.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}<option value={SOMEONE}>{tr('covers.someone')}</option></select></Field>}
    {!form.worker_id && <Field label={tr('covers.name')}><input required maxLength={L.who} autoComplete="off" value={form.who} placeholder={tr('covers.nameExample')} onChange={e => set({ who: e.target.value })} /></Field>}
    <Field label={tr('covers.date')}><input type="date" required value={form.on_date} onChange={e => set({ on_date: e.target.value })} /></Field>
    <div className="extra-row"><Field label={tr('covers.from')}><input type="time" required value={hm(form.starts_at)} onChange={e => set({ starts_at: e.target.value })} /></Field><Field label={tr('covers.to')}><input type="time" required value={hm(form.ends_at)} onChange={e => set({ ends_at: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('covers.children')}><input maxLength={L.children} value={form.children} onChange={e => set({ children: e.target.value })} /></Field><Field label={tr('covers.notes')}><input maxLength={L.notes} value={form.notes} placeholder={tr('covers.notesExample')} onChange={e => set({ notes: e.target.value })} /></Field></div>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('covers.save')}</button><button type="button" className="btn btn-soft" onClick={close}>{tr('covers.cancel')}</button></div></form>;
  return <section id="covers" className="panel extra-panel covers" aria-labelledby="covers-title"><h2 id="covers-title"><Baby size={19} aria-hidden="true" /> {tr('covers.title')}</h2><p className="muted">{tr('covers.help')}</p>
    {log.length > 0 && <div className="custody-now"><p><b>{tr('covers.toLog')}</b></p><ul className="covers-list">{log.map(c => <li key={c.id}><span><b>{c.who}</b> · {long(c.on_date)}, {times(c)}</span>{writable && <button type="button" className="btn btn-soft" disabled={working} aria-label={`${tr('covers.log', { hours: number(coverHours(c)) })}: ${named(c)}`} onClick={() => logHours(c)}><Clock size={15} /> {tr('covers.log', { hours: number(coverHours(c)) })}</button>}</li>)}</ul></div>}
    {next.length ? <ul className="covers-list">{next.map(c => <li key={c.id}><span><b>{long(c.on_date)}</b> · {times(c)}<small>{[c.who, c.children && tr('covers.with', { children: c.children }), c.notes].filter(Boolean).join(' · ')}</small><small className={`covers-${c.state}`}>{tr('covers.state.' + c.state)}</small></span>
      {writable && <span className="extra-buttons">{c.state === 'asked' && <><button type="button" className="btn btn-soft" disabled={working} aria-label={`${tr('covers.saidYes')}: ${named(c)}`} onClick={() => answer(c, 'yes')}><Check size={15} /> {tr('covers.saidYes')}</button><button type="button" className="btn btn-soft" disabled={working} aria-label={`${tr('covers.saidNo')}: ${named(c)}`} onClick={() => answer(c, 'no')}><X size={15} /> {tr('covers.saidNo')}</button><button type="button" className="btn btn-soft" aria-label={`${tr('covers.ask')}: ${named(c)}`} onClick={() => ask(c)}><Send size={15} /> {tr('covers.ask')}</button></>}
        <button type="button" className="icon-button" aria-label={tr('covers.editNamed', { name: named(c) })} title={tr('covers.edit')} onClick={() => setForm({ ...c, worker_id: workers.some(w => w.id === c.worker_id) ? c.worker_id : SOMEONE })}><Pencil size={15} /></button><button type="button" className="icon-button danger" aria-label={tr('covers.deleteNamed', { name: named(c) })} title={tr('covers.delete')} onClick={() => drop(c)}><Trash2 size={15} /></button></span>}
      {form?.id === c.id && coverForm}</li>)}</ul> : <p>{tr('covers.none')}</p>}
    {writable && (form && !form.id ? coverForm : !form && <button type="button" className="btn btn-soft" onClick={() => setForm(blank(today, workers, kids))}><Plus size={15} /> {tr('covers.add')}</button>)}</section>;
}
