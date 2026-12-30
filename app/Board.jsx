'use client';
// Eventi e bacheca (scelta dell'utente del 25 dicembre 2026, giro 14; migrate_v94): messaggi brevi per tutta la
// casa, con chi li ha letti, e gli impegni di famiglia con ora, luogo, chi partecipa e ripetizione. Gli eventi
// stanno anche nell'Agenda, in «Oggi in casa» e nel calendario del telefono; gli avvisi li mandano
// lib/event-alerts.mjs e lib/note-alerts.mjs.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarHeart, Check, Info, MapPin, MessageSquareText, Pencil, Pin, PinOff, Plus, Repeat, StickyNote, Trash2, Users } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { lazyPart } from './lazy-part';
import { readFailed } from './read-state';
import { askConfirm } from './ConfirmDialog';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectAll, selectIn } from '../lib/select-all.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { memberName } from '../lib/member-names.mjs';
import { Stickies, StickyAction, hasStickies, useStickies } from './Stickies';
import { NOTE_LIMITS, normalizeNote, noteShown, noteStart, readersOf, sortNotes } from '../lib/board.mjs';
import { EVENT_LIMITS, EVENT_REMIND, EVENT_REPEATS, clock, eventLists, normalizeEvent } from '../lib/family-events.mjs';
import { dateFormat } from '../lib/formats.mjs';

// Film, libri, ristoranti e gite da provare: app/Wishes.jsx (migrate_v121).
const Wishes = lazyPart(() => import('./Wishes'));
// Importare un calendario .ics (giro 24): sta anche nell'Agenda.
const CalendarImport = lazyPart(() => import('./CalendarImport'));
const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const EMPTY = { events: [], notes: [], reads: [] };
const blankNote = () => ({ body: '', pinned: false, until_on: '' });

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function BoardSection({ client, demo, user, homeId, canWrite, owner, members = [], former = [], onOpen = () => {}, onNotify = () => {} }) {
  const { t: tr, date, locale } = useLanguage();
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), beginLoad = useLatestRequest();
  const [data, setData] = useState(EMPTY), [loading, setLoading] = useState(!demo), [missing, setMissing] = useState(null), [working, setWorking] = useState(false);
  const [draft, setDraft] = useState(blankNote), [editing, setEditing] = useState(null), [form, setForm] = useState(null);
  const today = todayRome(), writable = demo || canWrite, me = user?.id || 'demo';
  const day = iso => date(iso, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const when = stamp => dateFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' }).format(new Date(stamp));

  // quiet: si rilegge senza svuotare la pagina (un foglietto attaccato a un evento).
  const load = useCallback(async options => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id) { setLoading(false); return; }
    if (options?.quiet !== true) setLoading(true);
    const all = table => selectAll(count => { const q = client.from(table).select('*', count ? { count: 'exact' } : undefined); return (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)).order('id'); });
    const [events, notes] = await Promise.all([all('home_events'), all('home_notes')]), ids = (notes.data || []).map(n => n.id);
    const reads = homeId && ids.length ? await selectIn((part, count) => client.from('home_note_reads').select('id,note_id,user_id,read_at', count ? { count: 'exact' } : undefined).in('note_id', part).order('id'), ids) : { data: [] };
    if (!fresh()) return;
    setLoading(false);
    const error = events.error || notes.error || reads.error;
    if (error) { if (MISSING_TABLE.has(error.code)) setMissing(true); else { setMissing(readFailed); notifyNow(friendlyError(error, trNow), { error: true }); } return; }
    setMissing(false); setData({ events: events.data || [], notes: notes.data || [], reads: reads.data || [] });
  }, [client, demo, homeId, user?.id, beginLoad, notifyNow, trNow]);
  useEffect(() => { setMissing(null); setData(EMPTY); setForm(null); setEditing(null); setDraft(blankNote()); load(); }, [load]);

  // Foglietti attaccati a un evento (app/Stickies.jsx): sono messaggi della bacheca, qui sopra e accanto all'evento.
  const stickies = useStickies({ client, demo, user, homeId, canWrite, members, former, about: 'event', onNotify, onChange: () => load({ quiet: true }) }), restick = note => { if (note?.about === 'event') stickies.load(); };
  const notes = useMemo(() => sortNotes(data.notes), [data.notes]), shown = notes.filter(n => noteShown(n, today)), expired = notes.filter(n => !noteShown(n, today));
  const events = useMemo(() => eventLists(data.events, today), [data.events, today]);
  const failed = error => { if (error) onNotify(friendlyError(error, tr), { error: true }); return Boolean(error); };
  const put = (key, row) => setData(d => ({ ...d, [key]: d[key].some(x => x.id === row.id) ? d[key].map(x => (x.id === row.id ? row : x)) : [...d[key], row] }));
  async function saving(work) { if (working) return; setWorking(true); try { await work(); } finally { setWorking(false); } }
  async function write(table, key, id, value, extra = {}) {
    if (demo) return { data: { created_at: new Date().toISOString(), ...(id ? data[key].find(r => r.id === id) : { id: uid() }), ...extra, ...value } };
    return id ? client.from(table).update(value).eq('id', id).select('*').single() : client.from(table).insert({ ...value, ...extra, user_id: user.id, home_id: homeId || null }).select('*').single();
  }
  const personName = id => (id === me ? tr('board.me') : id ? memberName(id, { members, former, formerLabel: tr('family.formerMember') }) : tr('board.noAuthor'));

  // ===== Bacheca =====
  const publish = event => { event.preventDefault(); if (!writable) return; saving(async () => {
    const result = normalizeNote(draft, { today });
    if (result.error) { onNotify(tr(result.error, { max: NOTE_LIMITS.body }), { error: true }); return; }
    const { data: row, error } = await write('home_notes', 'notes', null, result.value, { author: demo ? me : user.id });
    if (failed(error)) return;
    put('notes', row); setDraft(blankNote()); onNotify(tr(homeId ? 'board.published' : 'board.publishedAlone'));
  }); };
  const saveNote = (event, note) => { event.preventDefault(); saving(async () => {
    const result = normalizeNote(editing, { today });
    if (result.error) { onNotify(tr(result.error, { max: NOTE_LIMITS.body }), { error: true }); return; }
    const { data: row, error } = await write('home_notes', 'notes', note.id, result.value);
    if (failed(error)) return;
    put('notes', row); restick(row); setEditing(null); onNotify(tr('board.saved', { title: noteStart(row.body, 40) }));
  }); };
  const pin = note => saving(async () => {
    const { data: row, error } = await write('home_notes', 'notes', note.id, { pinned: !note.pinned });
    if (!failed(error)) put('notes', row);
  });
  const markRead = note => saving(async () => {
    const { data: row, error } = demo ? { data: { id: uid(), note_id: note.id, user_id: me } } : await client.from('home_note_reads').insert({ note_id: note.id, user_id: user.id }).select('id,note_id,user_id,read_at').single();
    // Già segnato da un altro dispositivo: va bene così.
    if (error?.code === '23505') { load(); return; }
    if (!failed(error)) { put('reads', row); restick(note); }
  });
  async function remove(table, key, row, title, question) {
    if (!(await askConfirm(question, { danger: true, confirmLabel: tr('board.delete') }))) return;
    if (!demo) { const { data: gone, error } = await client.from(table).delete().eq('id', row.id).select('id'); if (failed(error)) return; if (!gone?.length) { onNotify(tr('v32.flow.changedByOther'),{error:true}); load(); return; } }
    const before = data;
    setData(d => ({ ...d, [key]: d[key].filter(x => x.id !== row.id), reads: d.reads.filter(r => r.note_id !== row.id) })); setForm(null); setEditing(null); if (table === 'home_notes') restick(row);
    await notifyDeleted({ client, demo, table, id: row.id, title, message: tr('board.deleted', { title }), tr, onNotify, reload: load, restore: () => setData(before) });
  }
  const options = (value, set) => <div className="board-options"><label className="extra-toggle"><input type="checkbox" checked={value.pinned} onChange={e => set({ pinned: e.target.checked })} />{tr('board.pin')}</label>
    <Field label={tr('board.untilOn')}><input type="date" min={today} value={value.until_on || ''} onChange={e => set({ until_on: e.target.value })} /></Field></div>;
  const noteRow = note => {
    const mine = note.author === me, readers = readersOf(note, data.reads), read = readers.includes(me), title = noteStart(note.body, 40);
    return <li key={note.id} className={`board-note${note.pinned ? ' board-pinned' : ''}${!mine && homeId && !read ? ' board-new' : ''}`}>
      <div className="board-note-head"><small><b>{personName(note.author)}</b> · {when(note.created_at)}{note.edited_at ? ` · ${tr('board.edited')}` : ''}{note.until_on && note.about !== 'day' ? ` · ${tr('board.untilShown', { date: day(note.until_on) })}` : ''}</small>
        {writable && <div className="extra-buttons"><button type="button" className="icon-button" disabled={working} aria-label={tr(note.pinned ? 'board.unpinNamed' : 'board.pinNamed', { title })} title={tr(note.pinned ? 'board.unpin' : 'board.pin')} onClick={() => pin(note)}>{note.pinned ? <PinOff size={16} /> : <Pin size={16} />}</button>
          {mine && <button type="button" className="icon-button" aria-label={tr('board.editNamed', { title })} title={tr('board.edit')} onClick={() => setEditing({ id: note.id, body: note.body, pinned: note.pinned, until_on: note.until_on || '' })}><Pencil size={16} /></button>}
          {(mine || owner) && <button type="button" className="icon-button danger" aria-label={tr('board.deleteNamed', { title })} title={tr('board.delete')} onClick={() => remove('home_notes', 'notes', note, title, tr('board.deleteConfirm', { title }))}><Trash2 size={16} /></button>}</div>}</div>
      {editing?.id === note.id ? <form className="extra-form board-form" onSubmit={e => saveNote(e, note)}><Field label={tr('board.message')}><textarea rows={3} maxLength={NOTE_LIMITS.body} required value={editing.body} onChange={e => setEditing(x => ({ ...x, body: e.target.value }))} /></Field>{options(editing, patch => setEditing(x => ({ ...x, ...patch })))}
        <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('board.save')}</button><button type="button" className="btn btn-soft" onClick={() => setEditing(null)}>{tr('board.cancel')}</button></div></form>
        : <>{note.about && <small className="board-about"><StickyNote size={13} aria-hidden="true" /> {note.about === 'day' ? tr('sticky.forDay', { date: day(note.about_on) }) : tr('sticky.about', { what: note.about_label || tr('nav.shopping') })}</small>}<p className="board-body hand">{note.body}</p></>}
      {homeId && (mine || read) && readers.length > 0 && <small className="board-readers"><Check size={13} aria-hidden="true" /> {tr('board.readBy', { names: readers.map(personName).join(', ') })}</small>}
      {homeId && !mine && !read && <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('board.readNamed', { title })} onClick={() => markRead(note)}><Check size={15} /> {tr('board.read')}</button>}
    </li>;
  };

  // ===== Eventi =====
  const short = m => m.email?.split('@')[0] || '', known = homeId ? members.map(short).filter(Boolean) : [], set = patch => setForm(f => ({ ...f, ...patch }));
  const openForm = event => { const names = event?.people || []; setForm({ id: event?.id || null, title: event?.title || '', on_date: event?.on_date || '', until_on: event?.until_on || '', at_time: clock(event?.at_time), ends_time: clock(event?.ends_time), place: event?.place || '', people: names.filter(n => known.includes(n)), others: names.filter(n => !known.includes(n)).join(', '),
    repeats: event?.repeats || 'none', repeat_until: event?.repeat_until || '', remind_days: event ? (event.remind_days === null ? '' : String(event.remind_days)) : '1', notes: event?.notes || '' }); };
  const saveEvent = event => { event.preventDefault(); if (!writable) return; saving(async () => {
    const result = normalizeEvent(form);
    if (result.error) { onNotify(tr(result.error, { max: EVENT_LIMITS.people }), { error: true }); return; }
    const { data: row, error } = await write('home_events', 'events', form.id, result.value);
    if (failed(error)) return;
    put('events', row); setForm(null); onNotify(tr('board.saved', { title: row.title }));
  }); };
  const input = (key, label, type, more = {}) => <Field label={tr(label)}><input type={type} value={form[key]} onChange={e => set({ [key]: e.target.value })} {...more} /></Field>;
  const eventForm = () => <form className="extra-form board-form" onSubmit={saveEvent}><h3>{tr(form.id ? 'board.editEvent' : 'board.addEvent')}</h3>
    {input('title', 'board.title', 'text', { required: true, minLength: 2, maxLength: EVENT_LIMITS.title, placeholder: tr('board.titlePlaceholder') })}
    <div className="extra-row">{input('on_date', 'board.date', 'date', { required: true })}{form.repeats === 'none' && input('until_on', 'board.untilDay', 'date', { min: form.on_date || undefined })}</div>
    <div className="extra-row">{input('at_time', 'board.time', 'time')}{input('ends_time', 'board.ends', 'time')}</div>
    {input('place', 'board.place', 'text', { maxLength: EVENT_LIMITS.place })}
    {known.length > 0 && <fieldset className="board-people"><legend>{tr('board.people')}</legend>{known.map(name => <label key={name} className="extra-toggle"><input type="checkbox" checked={form.people.includes(name)} onChange={e => set({ people: e.target.checked ? [...form.people, name] : form.people.filter(n => n !== name) })} />{name}</label>)}</fieldset>}
    {input('others', known.length ? 'board.others' : 'board.people', 'text', { maxLength: 300, placeholder: tr('board.othersPlaceholder') })}
    <div className="extra-row"><Field label={tr('board.repeats')}><select value={form.repeats} onChange={e => set({ repeats: e.target.value })}>{EVENT_REPEATS.map(r => <option key={r} value={r}>{tr('board.repeats.' + r)}</option>)}</select></Field>
      {form.repeats !== 'none' && input('repeat_until', 'board.repeatUntil', 'date', { min: form.on_date || undefined })}</div>
    <Field label={tr('board.remind')}><select value={form.remind_days} onChange={e => set({ remind_days: e.target.value })}><option value="">{tr('board.remind.none')}</option>{EVENT_REMIND.map(n => <option key={n} value={String(n)}>{n === 0 ? tr('board.remind.same') : tr('board.remind.days', { count: n })}</option>)}</select></Field>
    <Field label={tr('board.notes')}><textarea rows={2} maxLength={EVENT_LIMITS.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('board.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('board.cancel')}</button></div></form>;
  const eventRow = (e, next) => { const start = next?.start || e.on_date, end = e.until_on || '', hours = [clock(e.at_time), clock(e.ends_time)].filter(Boolean).join('–'); return <li key={e.id} className="board-event">
    <div className="board-note-head"><div><b>{e.title}</b><small>{end ? tr('board.range', { from: day(e.on_date), to: day(end) }) : day(start)}{hours ? ` · ${hours}` : ''}</small>
      {e.repeats !== 'none' && <small><Repeat size={13} aria-hidden="true" /> {tr('board.repeats.' + e.repeats)}{e.repeat_until ? ` · ${tr('board.untilShown', { date: day(e.repeat_until) })}` : ''}</small>}
      {e.people?.length > 0 && <small><Users size={13} aria-hidden="true" /> {e.people.join(', ')}</small>}
      {e.place && <small><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.place)}`} target="_blank" rel="noopener noreferrer"><MapPin size={13} aria-hidden="true" /> {e.place}</a></small>}
      {e.notes && <small>{e.notes}</small>}</div>
    {writable && <div className="extra-buttons"><StickyAction stickies={stickies} about="event" id={e.id} name={e.title} className="icon-button" /><button type="button" className="icon-button" aria-label={tr('board.editNamed', { title: e.title })} title={tr('board.edit')} onClick={() => openForm(e)}><Pencil size={16} /></button>
      <button type="button" className="icon-button danger" aria-label={tr('board.deleteNamed', { title: e.title })} title={tr('board.delete')} onClick={() => remove('home_events', 'events', e, e.title, tr(e.repeats === 'none' ? 'board.deleteConfirm' : 'board.deleteAllConfirm', { title: e.title }))}><Trash2 size={16} /></button></div>}</div>
    {hasStickies(stickies, { about: 'event', id: e.id }) && <Stickies stickies={stickies} about="event" id={e.id} label={e.title} name={e.title} button={false} />}
    {form?.id === e.id && eventForm()}</li>; };

  return <div className="extra-main board">
    <div className="page-heading"><div><div className="eyebrow">{tr('board.eyebrow')}</div><h1>{tr('nav.board')}</h1><p>{tr('board.help')}</p></div></div>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('board.migration')}</p></div>}
    {demo && <div className="informative"><Info size={17} /><p>{tr('board.demo')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <div className="extra-layout">
      <section className="panel extra-panel" aria-labelledby="board-notes"><h2 id="board-notes"><MessageSquareText size={19} /> {tr('board.notesTitle')}</h2>
        {writable && <form className="extra-form board-form" onSubmit={publish}><Field label={tr(homeId ? 'board.writeAll' : 'board.writeSelf')}><textarea rows={3} maxLength={NOTE_LIMITS.body} required value={draft.body} placeholder={tr('board.messagePlaceholder')} onChange={e => setDraft(d => ({ ...d, body: e.target.value }))} /></Field>
          {draft.body && options(draft, patch => setDraft(d => ({ ...d, ...patch })))}
          <button className="btn btn-primary" disabled={working}>{tr('board.publish')}</button></form>}
        {shown.length ? <ul className="board-list">{shown.map(noteRow)}</ul> : <p className="muted">{tr('board.noNotes')}</p>}
        {expired.length > 0 && <details className="board-old"><summary>{tr('board.expired', { count: expired.length })}</summary><ul className="board-list">{expired.map(noteRow)}</ul></details>}</section>
      <section className="panel extra-panel" aria-labelledby="board-events"><h2 id="board-events"><CalendarHeart size={19} /> {tr('board.eventsTitle')}</h2>
        {writable && (form && !form.id ? eventForm() : <button type="button" className="btn btn-soft" onClick={() => openForm(null)}><Plus size={15} /> {tr('board.addEvent')}</button>)}
        {events.next.length ? <ul className="board-list">{events.next.map(({ event, next }) => eventRow(event, next))}</ul> : <p className="muted">{tr('board.noEvents')}</p>}
        {events.past.length > 0 && <details className="board-old"><summary>{tr('board.past', { count: events.past.length })}</summary><ul className="board-list">{events.past.slice(0, 50).map(e => eventRow(e, null))}</ul></details>}
        <button type="button" className="text-link" onClick={() => onOpen('agenda')}>{tr('board.openAgenda')}</button></section>
    </div>)}
    {!missing && !loading && <CalendarImport client={client} demo={demo} user={user} homeId={homeId} canWrite={canWrite} onDone={load} onNotify={onNotify} />}
    <Wishes client={client} demo={demo} user={user} homeId={homeId} canWrite={canWrite} members={members} former={former} onEvent={load} onNotify={onNotify} />
  </div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.board.json).
export default withSection('board', BoardSection);
