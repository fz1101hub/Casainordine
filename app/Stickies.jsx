'use client';
// Foglietti dappertutto (scelta dell'utente del 29 dicembre 2026, giro 22; migrate_v130): un biglietto attaccato a un giorno
// dell'Agenda, a una bolletta o alla lista della spesa. Sono i messaggi della bacheca (app/Board.jsx), scritti dove servono:
// gli altri li vedono lì, nella Home e con l'avviso, e rispondono con un cuore. useStickies li legge una volta per pagina.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Heart, StickyNote, X } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectAll, selectIn } from '../lib/select-all.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { memberName } from '../lib/member-names.mjs';
import { NOTE_COLUMNS, NOTE_LIMITS, aboutFields, heartsOf, normalizeNote, noteStart, notesOf, readersOf } from '../lib/board.mjs';

const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const READS = 'id,note_id,user_id,read_at,heart', EMPTY = { notes: [], reads: [] };

const keyOf = ({ about, id = null, on = null }) => [about, id || on || ''].join(':');

export function useStickies({ client, demo, user, homeId, canWrite, members = [], former = [], about, active = true, onNotify = () => {}, onChange }) {
  const { t: tr } = useLanguage(), beginLoad = useLatestRequest(), notify = useStableCallback(onNotify), changed = useStableCallback(onChange || (() => {}));
  const [data, setData] = useState(EMPTY), [ready, setReady] = useState(Boolean(demo)), [working, setWorking] = useState(false), [openKey, setOpenKey] = useState('');
  const me = user?.id || 'demo';
  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !active || !client || !user?.id) return;
    const notes = await selectAll(count => { const q = client.from('home_notes').select(NOTE_COLUMNS, count ? { count: 'exact' } : undefined).eq('about', about); return (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)).order('id'); });
    const ids = (notes.data || []).map(n => n.id);
    const reads = homeId && ids.length && !notes.error ? await selectIn((part, count) => client.from('home_note_reads').select(READS, count ? { count: 'exact' } : undefined).in('note_id', part).order('id'), ids) : { data: [] };
    if (!fresh()) return;
    // È una cosa in più: se la lettura non riesce (o la migrazione manca) la pagina resta com'era, senza foglietti.
    if (notes.error || reads.error) { console.error('[foglietti]', (notes.error || reads.error).message); setReady(false); return; }
    setData({ notes: notes.data || [], reads: reads.data || [] }); setReady(true);
  }, [client, demo, active, about, homeId, user?.id, beginLoad]);
  useEffect(() => { setData(EMPTY); setReady(Boolean(demo)); setOpenKey(''); load(); }, [load, demo]);
  const names = useCallback(ids => ids.map(id => (id === me ? tr('sticky.you') : id ? memberName(id, { members, former, formerLabel: tr('family.formerMember') }) : tr('sticky.someone'))).join(', '), [me, members, former, tr]);

  return useMemo(() => {
    const failed = error => { if (error) notify(friendlyError(error, tr), { error: true }); return Boolean(error); };
    const saving = async work => { if (working) return false; setWorking(true); try { return await work(); } finally { setWorking(false); } };
    return {
      about, openKey, setOpenKey, ready, working, me, names, shared: Boolean(homeId), writable: Boolean(demo || canWrite), notes: data.notes, reads: data.reads, load,
      add: (body, target) => saving(async () => {
        const result = normalizeNote({ body }, { today: todayRome() });
        if (result.error) { notify(tr(result.error === 'board.error.long' ? 'sticky.long' : 'sticky.empty', { max: NOTE_LIMITS.body }), { error: true }); return false; }
        const value = { ...result.value, ...aboutFields(target), author: me };
        const { data: row, error } = demo ? { data: { ...value, id: uid(), created_at: new Date().toISOString() } } : await client.from('home_notes').insert({ ...value, user_id: user.id, home_id: homeId || null }).select(NOTE_COLUMNS).single();
        if (failed(error)) return false;
        setData(d => ({ ...d, notes: [...d.notes, row] })); notify(tr(homeId ? 'sticky.added' : 'sticky.addedAlone')); changed(); return true;
      }),
      // «Ho letto» e il cuore stanno nella stessa riga: il cuore dice anche che l'ho letto.
      react: (note, heart) => saving(async () => {
        const mine = data.reads.find(r => r.note_id === note.id && r.user_id === me);
        let answer;
        if (demo) answer = { data: { ...(mine || { id: uid(), note_id: note.id, user_id: me }), heart } };
        else if (mine) answer = await client.from('home_note_reads').update({ heart }).eq('id', mine.id).select(READS).single();
        else answer = await client.from('home_note_reads').insert({ note_id: note.id, user_id: user.id, heart }).select(READS).single();
        if (answer.error?.code === '23505') { load(); return; }
        if (!failed(answer.error)) setData(d => ({ ...d, reads: [...d.reads.filter(r => r.id !== answer.data.id), answer.data] })); changed();
      }),
      remove: note => saving(async () => {
        if (!demo) { const { data: gone, error } = await client.from('home_notes').delete().eq('id', note.id).select('id'); if (failed(error)) return; if (!gone?.length) { notify(tr('v32.flow.changedByOther'), { error: true }); load(); return; } }
        const before = data, title = noteStart(note.body, 40);
        setData(d => ({ notes: d.notes.filter(n => n.id !== note.id), reads: d.reads.filter(r => r.note_id !== note.id) })); changed();
        await notifyDeleted({ client, demo, table: 'home_notes', id: note.id, title, message: tr('sticky.removed', { title }), tr, onNotify: notify, reload: load, restore: () => setData(before) });
      }),
    };
  }, [about, openKey, ready, working, me, names, homeId, demo, canWrite, data, client, user?.id, tr, notify, load, changed]);
}

// Il pulsante in mezzo agli altri di una riga (bollette, pasti, eventi): apre il foglietto da scrivere sotto la riga.
export function StickyAction({ stickies: s, about, id = null, on = null, name = '', className = 'action-btn muted-action' }) {
  const { t: tr } = useLanguage(), key = keyOf({ about, id, on });
  return s.ready && s.writable ? <button type="button" className={`${className} sticky-action`} aria-expanded={s.openKey === key} title={tr('sticky.add')} aria-label={tr('sticky.addNamed', { what: name })} onClick={() => s.setOpenKey(s.openKey === key ? '' : key)}><StickyNote size={16} /></button> : null;
}
export const hasStickies = (s, target) => s.ready && (s.openKey === keyOf(target) || notesOf(s.notes, target).length > 0);

// I foglietti di una cosa sola, con il pulsante per attaccarne un altro (o senza, se c'è StickyAction). name: di che cosa si
// tratta, per chi ascolta.
export function Stickies({ stickies: s, about, id = null, on = null, label = '', name = '', button = true }) {
  const { t: tr } = useLanguage(), [body, setBody] = useState(''), key = keyOf({ about, id, on }), open = s.openKey === key, setOpen = value => s.setOpenKey(value ? key : '');
  const list = notesOf(s.notes, { about, id, on });
  if (!s.ready || !list.length && !s.writable) return null;
  const submit = async event => { event.preventDefault(); if (await s.add(body, { about, id, on, label })) { setBody(''); setOpen(false); } };
  return <div className={'stickies' + (list.length || open ? '' : ' stickies-none')}>
    {list.length > 0 && <ul>{list.map(note => {
      const mine = note.author === s.me, readers = readersOf(note, s.reads), hearts = heartsOf(note, s.reads), read = readers.includes(s.me), loved = hearts.includes(s.me), title = noteStart(note.body, 40);
      return <li key={note.id} className={'sticky' + (!mine && s.shared && !read ? ' sticky-new' : '')}>
        <p className="hand">{note.body}</p>
        <div className="sticky-foot"><small>{s.names([note.author])}{hearts.length > 0 && <span className="sticky-hearts"><Heart size={13} fill="currentColor" aria-hidden="true" /> <span className="year-sr">{tr('sticky.hearts')}</span> {s.names(hearts)}</span>}{mine && readers.length > hearts.length && <> · {tr('sticky.readBy', { names: s.names(readers.filter(r => !hearts.includes(r))) })}</>}</small>
          <span className="sticky-buttons">
            {!mine && s.shared && !read && <button type="button" className="icon-button" disabled={s.working} title={tr('sticky.read')} aria-label={tr('sticky.readNamed', { title })} onClick={() => s.react(note, false)}><Check size={17} /></button>}
            {!mine && s.shared && <button type="button" className="icon-button sticky-heart" disabled={s.working} aria-pressed={loved} title={tr('sticky.heart')} aria-label={tr('sticky.heartNamed', { title })} onClick={() => s.react(note, !loved)}><Heart size={17} fill={loved ? 'currentColor' : 'none'} /></button>}
            {mine && s.writable && <button type="button" className="icon-button" disabled={s.working} title={tr('sticky.remove')} aria-label={tr('sticky.removeNamed', { title })} onClick={() => s.remove(note)}><X size={17} /></button>}
          </span></div>
      </li>; })}</ul>}
    {s.writable && (open ? <form className="sticky sticky-form" onSubmit={submit}>
      <label><span className="year-sr">{tr('sticky.write', { what: name })}</span><textarea className="hand" rows={2} maxLength={NOTE_LIMITS.body} required autoFocus value={body} placeholder={tr('sticky.placeholder')} onChange={e => setBody(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }} /></label>
      <div className="extra-buttons"><button className="btn btn-primary" disabled={s.working}>{tr('sticky.attach')}</button><button type="button" className="btn btn-soft" onClick={() => setOpen(false)}>{tr('general.cancel')}</button></div>
    </form> : button && <button type="button" className="sticky-add" title={tr('sticky.add')} aria-label={tr('sticky.addNamed', { what: name })} onClick={() => setOpen(true)}><StickyNote size={16} aria-hidden="true" /> <span>{tr('sticky.add')}</span></button>)}
  </div>;
}
