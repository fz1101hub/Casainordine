'use client';
// Assistenza a un familiare (scelta dell'utente del 28 dicembre 2026, giro 19; migrate_v118): chi va da un genitore anziano e
// quando, le cose da portare, il diario delle visite. Le regole sono in lib/care.mjs.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Check, HeartHandshake, Info, MapPin, NotebookPen, Pencil, Phone, Plus, Repeat, ShoppingBag, Stethoscope, Trash2, TriangleAlert, Undo2 } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { newId, useSpaceRows } from './use-space-rows';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import CareChecks from './CareChecks';
import { friendlyError } from '../lib/friendly-error.mjs';
import { addDaysISO, todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { telLink } from '../lib/contacts.mjs';
import { CARE_LIMITS as L, daysAlone, diary, knownHelpers, newItems, normalizePerson, normalizeSlot, normalizeVisit, shares, visitProblem, visitsBetween } from '../lib/care.mjs';

const PERSON = { id: null, name: '', address: '', phone: '', doctor: '', notes: '' }, SLOT = { id: null, weekday: 1, at_time: '', who: '', what: '', every_weeks: 1, start_on: '', until_on: '' };
const TABLES = Object.freeze({ slots: 'home_care_slots', visits: 'home_care_notes', items: 'home_care_items' }), EMPTY = Object.freeze({ slots: [], visits: [], items: [], shifts: [], shiftDays: [] }), SHOWN = 5;
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function CarePage({ client, demo, user, homeId, canWrite, onNotify = () => {} }) {
  const { t: tr, date } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_care_people' });
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest(), today = todayRome(), ids = rows.map(r => r.id).sort().join();
  const [found, setFound] = useState(EMPTY), [form, setForm] = useState(null), [slot, setSlot] = useState(null), [visit, setVisit] = useState(null), [add, setAdd] = useState({}), [all, setAll] = useState(null);
  const close = () => { setForm(null); setSlot(null); setVisit(null); };
  useEffect(() => { setFound(EMPTY); setForm(null); setSlot(null); setVisit(null); setAdd({}); setAll(null); }, [homeId, user?.id]);
  const loadRest = useCallback(async () => {
    const fresh = begin(); if (demo || !client || !ids) return;
    const read = table => selectIn((part, count) => client.from(table).select('*', count ? { count: 'exact' } : undefined).in('care_id', part).order('id'), ids.split(','));
    const [slots, visits, items, shifts] = await Promise.all([read(TABLES.slots), read(TABLES.visits), read(TABLES.items), (homeId ? client.from('home_shifts').select('id,who,starts_on,ends_on,slots,margin_minutes,roster,sleep_until').eq('home_id', homeId) : client.from('home_shifts').select('id,who,starts_on,ends_on,slots,margin_minutes,roster,sleep_until').eq('user_id', user?.id).is('home_id', null)).limit(50)]);
    // I turni di lavoro servono solo per un avviso in più: se non si leggono manca quello.
    const working = shifts.error ? [] : shifts.data || [], days = working.length ? await client.from('home_shift_days').select('id,shift_id,on_date,slot,kind').in('shift_id', working.map(s => s.id)).gte('on_date', addDaysISO(todayRome(), -1)).lte('on_date', addDaysISO(todayRome(), L.days)).limit(1000) : { data: [] };
    if (!fresh()) return; const error = slots.error || visits.error || items.error; if (error) notifyNow(friendlyError(error, trNow), { error: true });
    setFound({ slots: slots.data || [], visits: visits.data || [], items: items.data || [], shifts: working, shiftDays: days.data || [] });
  }, [client, demo, homeId, user?.id, ids, begin, notifyNow, trNow]);
  useEffect(() => { loadRest(); }, [loadRest]);

  const helpers = useMemo(() => knownHelpers(found.slots, found.visits, found.shifts), [found]);
  const day = iso => date(iso, { weekday: 'short', day: 'numeric', month: 'short' }), dayTitle = iso => (iso === today ? tr('care.today') : iso === addDaysISO(today, 1) ? tr('care.tomorrow') : day(iso)), weekday = n => date(addDaysISO('2027-01-04', n - 1), { weekday: 'long' });
  const put = (key, row) => setFound(f => ({ ...f, [key]: f[key].some(x => x.id === row.id) ? f[key].map(x => (x.id === row.id ? row : x)) : [...f[key], row] }));
  // Una riga collegata: aggiunta se manca l'id, altrimenti corretta.
  async function write(key, id, value, extra) {
    if (demo) { const row = { created_at: new Date().toISOString(), done_on: null, ...(id ? found[key].find(x => x.id === id) : { id: newId(), ...extra }), ...value }; put(key, row); return row; }
    const { data, error } = id ? await client.from(TABLES[key]).update(value).eq('id', id).select('*').single() : await client.from(TABLES[key]).insert({ ...value, ...extra }).select('*').single();
    if (failed(error)) return null; put(key, data); return data;
  }
  const drop = (key, row, title) => saving(async () => {
    if (!demo && failed((await client.from(TABLES[key]).delete().eq('id', row.id)).error)) return;
    const before = found; setFound(f => ({ ...f, [key]: f[key].filter(x => x.id !== row.id) })); close();
    await notifyDeleted({ client, demo, table: TABLES[key], id: row.id, title, message: tr('care.deleted', { name: title }), tr, onNotify, reload: loadRest, restore: () => setFound(before) });
  });
  const submitPerson = event => { event.preventDefault(); saving(async () => {
    const result = normalizePerson(form); if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= L.people) { onNotify(tr('care.error.limit'), { error: true }); return; }
    if (await save(form.id, result.value)) { setForm(null); onNotify(tr('care.saved', { name: result.value.name })); }
  }); };
  const submitSlot = (event, p) => { event.preventDefault(); saving(async () => {
    const result = normalizeSlot(slot, { today }); if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (await write('slots', slot.id, result.value, { care_id: p.id })) { setSlot(null); onNotify(tr('care.slotSaved', { day: weekday(result.value.weekday) })); }
  }); };
  // Una visita di un giorno: quella fissa di quel giorno si scrive la prima volta che cambia.
  async function writeVisit(p, v, patch) {
    const result = normalizeVisit({ on_date: v.date, at_time: v.time, who: v.who, what: v.what, state: v.state, diary: v.visit?.diary || '', ...patch }); if (result.error) { onNotify(tr(result.error), { error: true }); return null; }
    return write('visits', v.visit?.id, result.value, { care_id: p.id, care_slot_id: v.slot?.id || null });
  }
  const submitVisit = (event, p) => { event.preventDefault(); saving(async () => {
    const { source, ...patch } = visit, row = await writeVisit(p, source || { date: patch.on_date, time: '', who: '', what: '', state: 'open' }, patch); if (!row) return;
    setVisit(null); onNotify(tr(row.state === 'done' ? 'care.doneSaved' : 'care.visitSaved', { name: p.name, date: day(row.on_date) }));
  }); };
  const quick = (p, v, patch, message) => saving(async () => { const before = v.visit, row = await writeVisit(p, v, patch); if (!row) return; close();
    onNotify(message, { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: `${p.name}, ${day(v.date)}` }), run: () => saving(async () => {
      if (before) await write('visits', before.id, { state: before.state, who: before.who, diary: before.diary }); else { if (!demo && failed((await client.from(TABLES.visits).delete().eq('id', row.id)).error)) return; setFound(f => ({ ...f, visits: f.visits.filter(x => x.id !== row.id) })); } }) } }); });
  const addItems = (event, p) => { event.preventDefault(); saving(async () => {
    const mine = found.items.filter(i => i.care_id === p.id), list = newItems(add[p.id], mine).slice(0, L.items - mine.length); if (!list.length) { onNotify(tr('care.error.item'), { error: true }); return; }
    for (const item of list) if (!(await write('items', null, item, { care_id: p.id }))) return; setAdd(a => ({ ...a, [p.id]: '' }));
  }); };

  const buttons = <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('care.save')}</button><button type="button" className="btn btn-soft" onClick={close}>{tr('care.cancel')}</button></div>;
  const tools = (name, edit, del) => writable && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('care.editNamed', { name })} title={tr('care.edit')} onClick={edit}><Pencil size={15} /></button><button type="button" className="icon-button danger" aria-label={tr('care.deleteNamed', { name })} title={tr('care.delete')} onClick={del}><Trash2 size={15} /></button></span>;
  const set = patch => setForm(f => ({ ...f, ...patch })), setS = patch => setSlot(s => ({ ...s, ...patch })), setV = patch => setVisit(v => ({ ...v, ...patch }));
  const personForm = () => <form className="extra-form cards-form" onSubmit={submitPerson}><h3>{tr(form.id ? 'care.editPerson' : 'care.addPerson')}</h3>
    <div className="extra-row"><Field label={tr('care.name')}><input required maxLength={L.name} value={form.name} placeholder={tr('care.nameExample')} onChange={e => set({ name: e.target.value })} /></Field><Field label={tr('care.phone')}><input type="tel" maxLength={L.phone} value={form.phone} onChange={e => set({ phone: e.target.value })} /></Field></div>
    <Field label={tr('care.address')}><input maxLength={L.address} value={form.address} onChange={e => set({ address: e.target.value })} /></Field><Field label={tr('care.doctor')}><input maxLength={L.doctor} value={form.doctor} onChange={e => set({ doctor: e.target.value })} /></Field>
    <Field label={tr('care.notes')}><textarea rows={2} maxLength={L.notes} value={form.notes} placeholder={tr('care.notesExample')} onChange={e => set({ notes: e.target.value })} /></Field>{buttons}</form>;
  const who = (value, onChange) => <Field label={tr('care.who')}><input maxLength={L.who} list="care-helpers" autoComplete="off" value={value} placeholder={tr('care.whoEmpty')} onChange={e => onChange(e.target.value)} /></Field>;
  const slotForm = p => <form className="extra-form cards-form" onSubmit={e => submitSlot(e, p)}><h4>{tr(slot.id ? 'care.editSlot' : 'care.addSlot')}</h4>
    <div className="extra-row"><Field label={tr('care.weekday')}><select value={slot.weekday} onChange={e => setS({ weekday: Number(e.target.value) })}>{[1, 2, 3, 4, 5, 6, 7].map(n => <option key={n} value={n}>{weekday(n)}</option>)}</select></Field><Field label={tr('care.time')}><input type="time" value={slot.at_time} onChange={e => setS({ at_time: e.target.value })} /></Field></div>
    <div className="extra-row">{who(slot.who, value => setS({ who: value }))}<Field label={tr('care.what')}><input maxLength={L.what} value={slot.what} placeholder={tr('care.whatExample')} onChange={e => setS({ what: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('care.every')}><select value={slot.every_weeks} onChange={e => setS({ every_weeks: Number(e.target.value) })}>{[1, 2].map(n => <option key={n} value={n}>{tr('care.every.' + n)}</option>)}</select></Field><Field label={tr('care.from')}><input type="date" required value={slot.start_on} onChange={e => setS({ start_on: e.target.value })} /></Field></div>{buttons}</form>;
  const visitForm = p => <form className="extra-form cards-form" onSubmit={e => submitVisit(e, p)}><h4>{visit.source ? tr(visit.state === 'done' ? 'care.doneTitle' : 'care.changeTitle', { date: day(visit.on_date) }) : tr('care.addVisit')}</h4>
    {!visit.source && <Field label={tr('care.day')}><input type="date" required value={visit.on_date} onChange={e => setV({ on_date: e.target.value, state: e.target.value < today ? 'done' : visit.state })} /></Field>}
    <div className="extra-row">{who(visit.who, value => setV({ who: value }))}<Field label={tr('care.time')}><input type="time" value={visit.at_time} onChange={e => setV({ at_time: e.target.value })} /></Field></div>
    {visit.state !== 'done' && <Field label={tr('care.what')}><input maxLength={L.what} value={visit.what} placeholder={tr('care.whatExample')} onChange={e => setV({ what: e.target.value })} /></Field>}
    {!visit.source && visit.on_date <= today && <label className="extra-toggle"><input type="checkbox" checked={visit.state === 'done'} onChange={e => setV({ state: e.target.checked ? 'done' : 'open' })} /> {tr('care.already')}</label>}
    {visit.state === 'done' && <Field label={tr('care.diaryField')}><textarea rows={3} maxLength={L.diary} value={visit.diary} placeholder={tr('care.diaryExample')} onChange={e => setV({ diary: e.target.value })} /></Field>}{buttons}</form>;
  const openVisit = (v, state) => { close(); setVisit({ source: v, key: v.id, on_date: v.date, at_time: v.time, who: v.who, what: v.what, state, diary: v.visit?.diary || '' }); };
  const visitRow = (p, v) => { const problem = v.date < today ? null : visitProblem(v, found), title = `${p.name}, ${day(v.date)}`; return <li key={v.id}><span><span><b>{dayTitle(v.date)}</b>{v.time && ` · ${v.time}`} · {v.state === 'skipped' ? tr('care.skipped') : v.who || tr('care.nobody')}{v.what && ` · ${v.what}`}</span>
        {v.state === 'done' && <small><Check size={13} aria-hidden="true" /> {tr('care.done')}</small>}{problem && <small className="size-old"><TriangleAlert size={13} aria-hidden="true" /> {tr(problem.what === 'nobody' ? 'care.needed' : 'care.busy', { who: v.who, until: problem.until })}</small>}</span>
      {writable && <span className="extra-buttons">{v.state === 'open' && v.date <= today && <button type="button" className="btn btn-primary" aria-label={tr('care.markDoneNamed', { name: title })} onClick={() => openVisit(v, 'done')}><Check size={14} /> {tr('care.markDone')}</button>}
        {v.state === 'open' && <><button type="button" className="btn btn-soft" aria-label={tr('care.changeNamed', { name: title })} onClick={() => openVisit(v, 'open')}>{tr(v.who ? 'care.change' : 'care.choose')}</button>{v.slot ? <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('care.skipNamed', { name: title })} onClick={() => quick(p, v, { state: 'skipped' }, tr('care.skipDone', { name: title }))}>{tr('care.skip')}</button> : <button type="button" className="icon-button danger" aria-label={tr('care.deleteNamed', { name: title })} title={tr('care.delete')} onClick={() => drop('visits', v.visit, title)}><Trash2 size={15} /></button>}</>}
        {v.state === 'skipped' && <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('care.unskipNamed', { name: title })} onClick={() => quick(p, v, { state: 'open' }, tr('care.unskipDone', { name: title }))}><Undo2 size={14} /> {tr('care.unskip')}</button>}</span>}{visit?.key === v.id && visitForm(p)}</li>; };
  // Dei tre giorni passati solo le visite di qualcuno ancora da segnare: di quelle in cui non andava nessuno non c'è più niente da fare.
  const person = p => {
    const mine = found.slots.filter(s => s.care_id === p.id).sort((a, b) => a.weekday - b.weekday || String(a.at_time || '').localeCompare(String(b.at_time || ''))), late = visitsBetween(p.id, found, addDaysISO(today, -3), addDaysISO(today, -1)).filter(v => v.state === 'open' && v.who), coming = visitsBetween(p.id, found, today, addDaysISO(today, 6)), items = found.items.filter(i => i.care_id === p.id), todo = items.filter(i => !i.done_on), done = items.filter(i => i.done_on).sort((a, b) => b.done_on.localeCompare(a.done_on)), log = diary(p.id, found.visits), counts = shares(p.id, found.visits, today), alone = daysAlone(p.id, found.visits, today), tel = telLink(p.phone);
    return <section key={p.id} className="panel extra-panel care-person" aria-labelledby={`care-${p.id}`}><div className="cards-head"><h2 id={`care-${p.id}`}><HeartHandshake size={19} aria-hidden="true" /> {p.name}</h2>{tools(p.name, () => { close(); setForm({ ...PERSON, ...p }); }, () => remove(p, { title: p.name, question: tr('care.deleteConfirm', { name: p.name }), message: tr('care.deleted', { name: p.name }), confirmLabel: tr('care.delete') }))}</div>
      {form?.id === p.id && personForm()}
      {(p.phone || p.address || p.doctor || p.notes) && <p className="policy-contact">{tel && <a href={tel} aria-label={tr('care.callNamed', { name: p.name, phone: p.phone })}><Phone size={14} aria-hidden="true" /> {p.phone}</a>}{p.address && <span><MapPin size={14} aria-hidden="true" /> {p.address}</span>}{p.doctor && <span><Stethoscope size={14} aria-hidden="true" /> {p.doctor}</span>}{p.notes && <span className="muted care-notes">{p.notes}</span>}</p>}
      {alone !== null && alone >= 3 && <p className="garden-warning"><TriangleAlert size={15} aria-hidden="true" /> {tr('care.alone', { count: alone })}</p>}
      <h3><CalendarDays size={17} aria-hidden="true" /> {tr('care.week')}</h3>{late.length + coming.length > 0 ? <ul className="price-history">{[...late, ...coming].map(v => visitRow(p, v))}</ul> : <p className="muted">{tr('care.noVisits')}</p>}
      {writable && (visit && !visit.source && visit.person === p.id ? visitForm(p) : <button type="button" className="btn btn-soft" onClick={() => { close(); setVisit({ source: null, person: p.id, on_date: today, at_time: '', who: '', what: '', state: 'open', diary: '' }); }}><Plus size={15} /> {tr('care.addVisit')}</button>)}
      <h3><ShoppingBag size={17} aria-hidden="true" /> {tr('care.items')}</h3>{todo.length > 0 ? <ul className="care-items">{todo.map(i => <li key={i.id}><label><input type="checkbox" checked={false} disabled={!writable || working} onChange={() => saving(() => write('items', i.id, { done_on: today }))} /> <span>{i.title}</span></label>{writable && <button type="button" className="icon-button danger" aria-label={tr('care.deleteNamed', { name: i.title })} title={tr('care.delete')} onClick={() => drop('items', i, i.title)}><Trash2 size={14} /></button>}</li>)}</ul> : <p className="muted">{tr('care.noItems')}</p>}
      {done.length > 0 && <details className="cards-closed"><summary>{tr('care.itemsDone', { count: done.length })}</summary><ul className="care-items">{done.slice(0, 20).map(i => <li key={i.id}><label><input type="checkbox" checked disabled={!writable || working} onChange={() => saving(() => write('items', i.id, { done_on: null }))} /> <span>{i.title} · {day(i.done_on)}</span></label></li>)}</ul></details>}
      {writable && <form className="care-add" onSubmit={e => addItems(e, p)}><Field label={tr('care.addItem')}><input required maxLength={600} value={add[p.id] || ''} placeholder={tr('care.itemExample')} onChange={e => setAdd(a => ({ ...a, [p.id]: e.target.value }))} /></Field><button className="btn btn-soft" disabled={working}><Plus size={15} /> {tr('care.addButton')}</button></form>}
      <CareChecks client={client} demo={demo} user={user} writable={writable} person={p} onNotify={onNotify} />
      <h3><NotebookPen size={17} aria-hidden="true" /> {tr('care.diary')}</h3>{counts.length > 0 && <p className="muted">{tr('care.shares', { limit: L.recent, list: counts.map(c => `${c.who} ${c.n}`).join(', ') })}</p>}
      {log.length > 0 ? <><ul className="price-history">{(all === p.id ? log : log.slice(0, SHOWN)).map(v => { const title = `${p.name}, ${day(v.on_date)}`; return <li key={v.id}><span><span><b>{date(v.on_date, { day: 'numeric', month: 'short', year: 'numeric' })}</b> · {v.who}</span>{v.diary && <small className="care-notes">{v.diary}</small>}</span>{tools(title, () => openVisit({ id: `d-${v.id}`, date: v.on_date, time: v.at_time ? String(v.at_time).slice(0, 5) : '', who: v.who, what: v.what, state: 'done', slot: null, visit: v }, 'done'), () => drop('visits', v, title))}{visit?.key === `d-${v.id}` && visitForm(p)}</li>; })}</ul>{log.length > SHOWN && all !== p.id && <button type="button" className="btn btn-soft" onClick={() => setAll(p.id)}>{tr('care.showAll', { count: log.length })}</button>}</> : <p className="muted">{tr('care.noDiary')}</p>}
      <details className="cards-closed" open={slot?.person === p.id || undefined}><summary>{tr('care.slots', { count: mine.length })}</summary>{mine.length > 0 && <ul className="price-history">{mine.map(s => { const title = `${p.name}, ${weekday(s.weekday)}`; return <li key={s.id}><span><span><Repeat size={14} aria-hidden="true" /> <b>{weekday(s.weekday)}</b>{s.at_time && ` · ${String(s.at_time).slice(0, 5)}`} · {s.who || tr('care.nobody')}{s.what && ` · ${s.what}`}</span>{Number(s.every_weeks) === 2 && <small>{tr('care.every.2')}</small>}{s.start_on > today && <small>{tr('care.fromDay', { date: day(s.start_on) })}</small>}</span>{tools(title, () => { close(); setSlot({ ...SLOT, ...s, at_time: s.at_time ? String(s.at_time).slice(0, 5) : '', until_on: s.until_on || '', person: p.id }); }, () => drop('slots', s, title))}{slot?.id === s.id && slotForm(p)}</li>; })}</ul>}
        {writable && (slot && !slot.id && slot.person === p.id ? slotForm(p) : <button type="button" className="btn btn-soft" onClick={() => { close(); setSlot({ ...SLOT, start_on: today, person: p.id }); }}><Plus size={15} /> {tr('care.addSlot')}</button>)}</details></section>;
  };

  return <div className="extra-main cards care">
    <div className="page-heading"><div><div className="eyebrow">{tr('care.eyebrow')}</div><h1>{tr('nav.care')}</h1><p>{tr('care.help')}</p></div></div>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('care.migration')}</p></div>}
    {demo && <div className="informative"><Info size={17} /><p>{tr('care.demo')}</p></div>}
    <datalist id="care-helpers">{helpers.map(h => <option key={h} value={h} />)}</datalist>
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>{rows.length > 0 ? [...rows].sort((a, b) => a.name.localeCompare(b.name)).map(person) : !form && <section className="panel extra-panel"><p className="muted">{tr('care.none')}</p></section>}
      {writable && (form && !form.id ? <section className="panel extra-panel">{personForm()}</section> : <button type="button" className={`btn ${rows.length ? 'btn-soft' : 'btn-primary'}`} onClick={() => { close(); setForm({ ...PERSON }); }}><Plus size={16} /> {tr('care.addPerson')}</button>)}
      <p className="muted">{tr(homeId ? 'care.shared' : 'care.private')}</p></>)}
  </div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.care.json).
export default withSection('care', CarePage);
