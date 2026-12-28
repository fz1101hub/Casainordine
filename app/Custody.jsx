'use client';
// Figli con due case (scelta dell'utente del 28 dicembre 2026, giro 19; migrate_v119): dove
// dormono notte per notte, quando cambiano casa e le spese da dividere fra i genitori. I conti sono in lib/custody.mjs.
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, Check, ChevronLeft, ChevronRight, Info, Pencil, Plus, Share2, Trash2 } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { newId, useSpaceRows } from './use-space-rows';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import DecimalInput from './DecimalInput';
import { friendlyError } from '../lib/friendly-error.mjs';
import { addDaysISO, daysInMonth, todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { mondayOf } from '../lib/school.mjs';
import { COST_KINDS, CUSTODY_LIMITS as L, PATTERNS, balance, costParts, countNights, homeName, monthGrid, monthPeriods, nightOf, normalizeCost, normalizeCustody, normalizeNights, patternOf, swapsBetween } from '../lib/custody.mjs';

const BLANK = { id: null, children: '', home_a: '', home_b: '', pattern: 'week', nights: PATTERNS.week, starts_on: '', ends_on: '', swap_time: '', swap_place: '', share_a: 50, notes: '' }, COST = { id: null, title: '', kind: 'school', amount: '', on_date: '', paid_by: 'a', share_a: '' };
const TABLES = Object.freeze({ days: 'home_custody_days', costs: 'home_custody_costs' }), EMPTY = Object.freeze({ days: [], costs: [] }), SHOWN = 6;
const addMonth = (month, k) => { const i = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + k; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`; };
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function CustodyPanel({ client, demo, user, homeId, canWrite, onNotify = () => {} }) {
  const { t: tr, date, money } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_custody' });
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest(), today = todayRome(), ids = rows.map(r => r.id).sort().join();
  const [found, setFound] = useState(EMPTY), [month, setMonth] = useState(today.slice(0, 7)), [form, setForm] = useState(null), [night, setNight] = useState(null), [cost, setCost] = useState(null), [all, setAll] = useState(null);
  const close = () => { setForm(null); setNight(null); setCost(null); };
  useEffect(() => { setFound(EMPTY); setForm(null); setNight(null); setCost(null); setAll(null); setMonth(todayRome().slice(0, 7)); }, [homeId, user?.id]);
  const loadRest = useCallback(async () => {
    const fresh = begin(); if (demo || !client || !ids) return;
    const read = table => selectIn((part, count) => client.from(table).select('*', count ? { count: 'exact' } : undefined).in('custody_id', part).order('id'), ids.split(',')), [days, costs] = await Promise.all([read(TABLES.days), read(TABLES.costs)]);
    if (!fresh()) return; const error = days.error || costs.error; if (error) notifyNow(friendlyError(error, trNow), { error: true }); setFound({ days: days.data || [], costs: costs.data || [] });
  }, [client, demo, ids, begin, notifyNow, trNow]);
  useEffect(() => { loadRest(); }, [loadRest]);
  // I nomi dei figli già scritti nella pagina della scuola, da proporre.
  const [names, setNames] = useState([]);
  useEffect(() => { let live = true; setNames([]); if (demo || !client || !user?.id) return undefined; const q = client.from('home_students').select('name').order('name').limit(12); (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)).then(({ data }) => { if (live && data) setNames(data.map(s => s.name)); }); return () => { live = false; }; }, [client, demo, homeId, user?.id]);

  const euro = cents => money(Number(cents) / 100), day = iso => date(iso, { weekday: 'long', day: 'numeric', month: 'long' }), short = iso => date(iso, { day: 'numeric', month: 'short' }), full = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' }), monthName = date(`${month}-01`, { month: 'long', year: 'numeric' });
  const share = async (title, lines) => { const text = [title, ...lines].join('\n'); try { if (navigator.share) { await navigator.share({ text }); return; } await navigator.clipboard.writeText(text); onNotify(tr('custody.copied')); } catch (error) { if (error?.name !== 'AbortError') onNotify(tr('custody.notCopied'), { error: true }); } };
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeCustody(form); if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= L.perSpace) { onNotify(tr('custody.error.limit'), { error: true }); return; }
    if (await save(form.id, result.value)) { setForm(null); onNotify(tr('custody.saved', { name: result.value.children })); }
  }); };
  // Le notti già cambiate si correggono, le altre si aggiungono; quelle che tornano come al solito si tolgono.
  const submitNight = (event, c) => { event.preventDefault(); saving(async () => {
    const result = normalizeNights(night); if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    const { dates, place, note } = result.value, known = found.days.filter(d => d.custody_id === c.id && dates.includes(d.on_date)), usual = iso => nightOf(c, [], iso)?.place === place && !note, gone = known.filter(d => usual(d.on_date)), fix = known.filter(d => !usual(d.on_date)), fresh = dates.filter(iso => nightOf(c, [], iso) && !usual(iso) && !known.some(d => d.on_date === iso)).map(on_date => ({ custody_id: c.id, on_date, place, note }));
    let saved = [...fix.map(d => ({ ...d, place, note })), ...fresh.map(r => ({ ...r, id: newId() }))];
    if (!demo) { saved = [];
      if (gone.length && failed((await client.from(TABLES.days).delete().in('id', gone.map(d => d.id))).error)) return;
      if (fix.length) { const { data, error } = await client.from(TABLES.days).update({ place, note }).in('id', fix.map(d => d.id)).select('*'); if (failed(error)) { loadRest(); return; } saved.push(...data); }
      if (fresh.length) { const { data, error } = await client.from(TABLES.days).insert(fresh).select('*'); if (failed(error)) { loadRest(); return; } saved.push(...data); } }
    setFound(f => ({ ...f, days: [...f.days.filter(d => !gone.some(g => g.id === d.id) && !saved.some(s => s.id === d.id)), ...saved] })); setNight(null); onNotify(tr('custody.nightSaved', { date: short(dates[0]), home: homeName(c, place) }));
  }); };
  const putCost = row => setFound(f => ({ ...f, costs: [...f.costs.filter(x => x.id !== row.id), row] }));
  const submitCost = (event, c) => { event.preventDefault(); saving(async () => {
    const result = normalizeCost(cost, { today }); if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    let row = { ...(cost.id ? found.costs.find(x => x.id === cost.id) : { id: newId(), custody_id: c.id, settled_on: null }), ...result.value };
    if (!demo) { const { data, error } = cost.id ? await client.from(TABLES.costs).update(result.value).eq('id', cost.id).select('*').single() : await client.from(TABLES.costs).insert({ ...result.value, custody_id: c.id }).select('*').single(); if (failed(error)) return; row = data; }
    putCost(row); setCost(null); onNotify(tr('custody.costSaved', { name: row.title }));
  }); };
  const settle = (list, on) => saving(async () => {
    const wanted = list.map(x => x.id); if (!demo && failed((await client.from(TABLES.costs).update({ settled_on: on }).in('id', wanted)).error)) return;
    setFound(f => ({ ...f, costs: f.costs.map(x => (wanted.includes(x.id) ? { ...x, settled_on: on } : x)) }));
    onNotify(tr(on ? 'custody.settled' : 'custody.reopened', { count: wanted.length }), on ? { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: tr('custody.costs') }), run: () => settle(list, null) } } : undefined);
  });
  const dropCost = x => saving(async () => {
    if (!demo && failed((await client.from(TABLES.costs).delete().eq('id', x.id)).error)) return;
    const before = found; setFound(f => ({ ...f, costs: f.costs.filter(y => y.id !== x.id) }));
    await notifyDeleted({ client, demo, table: TABLES.costs, id: x.id, title: x.title, message: tr('custody.deleted', { name: x.title }), tr, onNotify, reload: loadRest, restore: () => setFound(before) });
  });

  const buttons = <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('custody.save')}</button><button type="button" className="btn btn-soft" onClick={close}>{tr('custody.cancel')}</button></div>;
  const set = patch => setForm(f => ({ ...f, ...patch })), weekdayName = i => date(addDaysISO('2027-01-04', i % 7), { weekday: 'long' });
  const custodyForm = () => { const own = form.pattern === 'own', nights = own ? form.nights : PATTERNS[form.pattern], label = (n, i) => (form.starts_on ? date(addDaysISO(form.starts_on, i), { weekday: 'short', day: 'numeric', month: 'short' }) : tr('custody.nightN', { number: i + 1 })); return <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'custody.editTitle' : 'custody.add')}</h3>
    <Field label={tr('custody.children')}><input required maxLength={L.children} value={form.children} placeholder={tr('custody.childrenExample')} onChange={e => set({ children: e.target.value })} /></Field>
    <div className="extra-row"><Field label={tr('custody.homeA')}><input required maxLength={L.home} value={form.home_a} placeholder={tr('custody.homeAExample')} onChange={e => set({ home_a: e.target.value })} /></Field><Field label={tr('custody.homeB')}><input required maxLength={L.home} value={form.home_b} placeholder={tr('custody.homeBExample')} onChange={e => set({ home_b: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('custody.pattern')}><select value={form.pattern} onChange={e => set({ pattern: e.target.value, nights: PATTERNS[e.target.value] || nights })}>{[...Object.keys(PATTERNS), 'own'].map(k => <option key={k} value={k}>{tr('custody.pattern.' + k)}</option>)}</select></Field><Field label={tr('custody.starts')}><input type="date" required value={form.starts_on} onChange={e => set({ starts_on: e.target.value })} /></Field></div>
    <p className="muted">{tr('custody.startsHelp', { home: form.home_a || tr('custody.homeA') })}</p>
    <fieldset className="custody-nights"><legend>{tr('custody.preview')}</legend>{own && <Field label={tr('custody.howMany')}><input type="number" min={1} max={L.nights} value={nights.length} onChange={e => { const n = Number(e.target.value); if (Number.isInteger(n) && n >= 1 && n <= L.nights) set({ nights: Array.from({ length: n }, (_, i) => nights[i] || nights[i - 7] || 'a') }); }} /></Field>}
      <div className="custody-list">{nights.map((n, i) => (own ? <button key={i} type="button" className={`custody-cell custody-${n}`} aria-label={tr('custody.switchNight', { night: label(n, i), home: n === 'a' ? form.home_a || 'A' : form.home_b || 'B' })} onClick={() => set({ nights: nights.map((x, k) => (k === i ? (x === 'a' ? 'b' : 'a') : x)) })}><small>{label(n, i)}</small>{(n === 'a' ? form.home_a : form.home_b) || n.toUpperCase()}</button> : <span key={i} className={`custody-cell custody-${n}`}><small>{label(n, i)}</small>{(n === 'a' ? form.home_a : form.home_b) || n.toUpperCase()}</span>))}</div></fieldset>
    <div className="extra-row"><Field label={tr('custody.swapTime')}><input type="time" value={form.swap_time} onChange={e => set({ swap_time: e.target.value })} /></Field><Field label={tr('custody.swapPlace')}><input maxLength={L.place} value={form.swap_place} placeholder={tr('custody.swapPlaceExample')} onChange={e => set({ swap_place: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('custody.share', { home: form.home_a || tr('custody.homeA') })}><input type="number" min={0} max={100} required value={form.share_a} onChange={e => set({ share_a: e.target.value })} /></Field><Field label={tr('custody.ends')}><input type="date" min={form.starts_on || undefined} value={form.ends_on} onChange={e => set({ ends_on: e.target.value })} /></Field></div>{buttons}</form>; };
  const nightForm = c => <form className="extra-form cards-form" onSubmit={e => submitNight(e, c)}><h4>{tr('custody.nightTitle', { date: day(night.on_date) })}</h4>
    <div className="extra-row"><Field label={tr('custody.where')}><select value={night.place} onChange={e => setNight({ ...night, place: e.target.value })}>{['a', 'b'].map(p => <option key={p} value={p}>{homeName(c, p)}</option>)}</select></Field><Field label={tr('custody.until')}><input type="date" min={night.on_date} max={addDaysISO(night.on_date, L.range - 1)} value={night.until_on} onChange={e => setNight({ ...night, until_on: e.target.value })} /></Field></div>
    <Field label={tr('custody.note')}><input maxLength={L.note} value={night.note} placeholder={tr('custody.noteExample')} onChange={e => setNight({ ...night, note: e.target.value })} /></Field>{buttons}</form>;
  const costForm = c => <form className="extra-form cards-form" onSubmit={e => submitCost(e, c)}><h4>{tr(cost.id ? 'custody.editCost' : 'custody.addCost')}</h4>
    <div className="extra-row"><Field label={tr('custody.costTitle')}><input required maxLength={L.title} value={cost.title} placeholder={tr('custody.costExample')} onChange={e => setCost({ ...cost, title: e.target.value })} /></Field><Field label={tr('custody.costKind')}><select value={cost.kind} onChange={e => setCost({ ...cost, kind: e.target.value })}>{COST_KINDS.map(k => <option key={k} value={k}>{tr('custody.kind.' + k)}</option>)}</select></Field></div>
    <div className="extra-row"><Field label={tr('custody.amount')}><DecimalInput required min="0.01" max={L.maxCents / 100} value={cost.amount} onChange={e => setCost({ ...cost, amount: e.target.value })} /></Field><Field label={tr('custody.costDay')}><input type="date" required max={today} value={cost.on_date} onChange={e => setCost({ ...cost, on_date: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('custody.paidBy')}><select value={cost.paid_by} onChange={e => setCost({ ...cost, paid_by: e.target.value })}>{['a', 'b'].map(p => <option key={p} value={p}>{homeName(c, p)}</option>)}</select></Field><Field label={tr('custody.shareHere', { home: c.home_a, usual: c.share_a })}><input type="number" min={0} max={100} value={cost.share_a} placeholder={String(c.share_a)} onChange={e => setCost({ ...cost, share_a: e.target.value })} /></Field></div>{buttons}</form>;
  const costRow = (c, x) => { const part = costParts(x, c), other = x.paid_by === 'a' ? 'b' : 'a'; return <li key={x.id}><span><span><b>{x.title}</b> · {euro(x.amount_cents)} · {full(x.on_date)}</span><small>{tr('custody.costLine', { payer: homeName(c, x.paid_by), other: homeName(c, other), amount: euro(part[other]) })}{x.settled_on ? ` · ${tr('custody.settledOn', { date: full(x.settled_on) })}` : ''}</small></span>
      {writable && <span className="extra-buttons">{x.settled_on ? <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('custody.reopenNamed', { name: x.title })} onClick={() => settle([x], null)}>{tr('custody.reopen')}</button> : <button type="button" className="icon-button" aria-label={tr('custody.editNamed', { name: x.title })} title={tr('custody.edit')} onClick={() => { close(); setCost({ ...COST, ...x, amount: x.amount_cents / 100, share_a: x.share_a ?? '', on: c.id }); }}><Pencil size={15} /></button>}
        <button type="button" className="icon-button danger" aria-label={tr('custody.deleteNamed', { name: x.title })} title={tr('custody.delete')} onClick={() => dropCost(x)}><Trash2 size={15} /></button></span>}{cost?.id === x.id && costForm(c)}</li>; };
  const calendar = c => {
    const grid = monthGrid(c, found.days, month), last = `${month}-${String(daysInMonth(...month.split('-').map(Number))).padStart(2, '0')}`, nights = countNights(c, found.days, `${month}-01`, last), next = swapsBetween(c, found.days, today, addDaysISO(today, 60))[0], tonight = nightOf(c, found.days, today), sum = balance(found.costs, c), closed = found.costs.filter(x => x.custody_id === c.id && x.settled_on).sort((a, b) => b.on_date.localeCompare(a.on_date)), open = [...sum.open].sort((a, b) => b.on_date.localeCompare(a.on_date));
    return <div key={c.id} className="custody-one"><div className="cards-head"><h3>{c.children}</h3>{writable && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('custody.editNamed', { name: c.children })} title={tr('custody.edit')} onClick={() => { close(); setForm({ ...BLANK, ...c, pattern: patternOf(c.nights), swap_time: c.swap_time ? String(c.swap_time).slice(0, 5) : '', ends_on: c.ends_on || '' }); }}><Pencil size={15} /></button><button type="button" className="icon-button danger" aria-label={tr('custody.deleteNamed', { name: c.children })} title={tr('custody.delete')} onClick={() => remove(c, { title: c.children, question: tr('custody.deleteConfirm', { name: c.children }), message: tr('custody.deleted', { name: c.children }), confirmLabel: tr('custody.delete') })}><Trash2 size={15} /></button></span>}</div>
      {form?.id === c.id && custodyForm()}
      {tonight && <p>{tr('custody.tonight', { home: homeName(c, tonight.place) })}{next && <> <b>{tr('custody.next', { date: day(next.date), home: homeName(c, next.to) })}</b>{(next.time || next.place) && ` (${[next.time, next.place].filter(Boolean).join(', ')})`}</>}</p>}
      <div className="income-month"><button type="button" className="icon-button" aria-label={tr('custody.previous')} title={tr('custody.previous')} onClick={() => { setNight(null); setMonth(m => addMonth(m, -1)); }}><ChevronLeft size={18} /></button><h4 aria-live="polite">{monthName}</h4><button type="button" className="icon-button" aria-label={tr('custody.following')} title={tr('custody.following')} onClick={() => { setNight(null); setMonth(m => addMonth(m, 1)); }}><ChevronRight size={18} /></button></div>
      <ul className="custody-key" aria-hidden="true">{['a', 'b'].map(p => <li key={p}><i className={`custody-${p}`} />{homeName(c, p)}</li>)}</ul>
      <table className="custody-month"><caption className="year-sr">{`${c.children}, ${monthName}`}</caption><thead><tr>{[0, 1, 2, 3, 4, 5, 6].map(i => <th key={i} scope="col"><span aria-hidden="true">{date(addDaysISO('2027-01-04', i), { weekday: 'narrow' })}</span><span className="year-sr">{weekdayName(i)}</span></th>)}</tr></thead><tbody>{grid.map((week, i) => <tr key={i}>{week.map((cell, k) => { if (!cell) return <td key={k} />; const name = cell.place ? homeName(c, cell.place) : '—', extra = `${cell.swap ? `, ${tr('custody.swapMark')}` : ''}${cell.change ? `, ${cell.change.note || tr('custody.changed')}` : ''}`, style = `custody-cell custody-${cell.place || 'none'}${cell.date === today ? ' custody-today' : ''}`;
        // Chi ascolta sente il giorno per intero e che cosa ha di diverso; a chi guarda bastano il numero e il nome.
        const content = <><small aria-hidden="true">{Number(cell.date.slice(8))}{cell.swap && <ArrowLeftRight size={10} />}{cell.change && '*'}</small><span className="year-sr">{day(cell.date)}: </span><span>{name}</span><span className="year-sr">{extra}{writable && cell.place ? `. ${tr('custody.changeNight')}` : ''}</span></>;
        return <td key={k}>{writable && cell.place ? <button type="button" className={style} onClick={() => { close(); setNight({ on: c.id, on_date: cell.date, until_on: '', place: cell.place === 'a' ? 'b' : 'a', note: cell.change?.note || '' }); }}>{content}</button> : <span className={style}>{content}</span>}</td>; })}</tr>)}</tbody></table>
      {night?.on === c.id && nightForm(c)}
      <p className="muted">{tr('custody.count', { a: `${c.home_a} ${nights.a}`, b: `${c.home_b} ${nights.b}` })} {tr('custody.legend')}</p>
      <button type="button" className="btn btn-soft" aria-label={tr('custody.shareMonthNamed', { name: c.children })} onClick={() => share(`${c.children}, ${monthName}`, [...monthPeriods(c, found.days, month).map(p => `${homeName(c, p.place)}: ${p.from === p.to ? short(p.from) : `${short(p.from)} – ${short(p.to)}`}`), ...(c.swap_time || c.swap_place ? [tr('custody.swapLine', { how: [c.swap_time && String(c.swap_time).slice(0, 5), c.swap_place].filter(Boolean).join(', ') })] : [])])}><Share2 size={15} /> {tr('custody.shareMonth')}</button>
      <h4>{tr('custody.costs')}</h4><p>{sum.cents > 0 ? <b>{tr('custody.owes', { from: homeName(c, sum.from), to: homeName(c, sum.to), amount: euro(sum.cents) })}</b> : tr(open.length ? 'custody.even' : 'custody.noCosts')}</p>
      {open.length > 0 && <ul className="price-history">{open.map(x => costRow(c, x))}</ul>}
      {writable && (cost && !cost.id && cost.on === c.id ? costForm(c) : <div className="extra-buttons cards-actions"><button type="button" className="btn btn-soft" onClick={() => { close(); setCost({ ...COST, on_date: today, on: c.id }); }}><Plus size={15} /> {tr('custody.addCost')}</button>{open.length > 0 && <button type="button" className="btn btn-soft" disabled={working} onClick={() => settle(open, today)}><Check size={15} /> {tr('custody.settleAll')}</button>}</div>)}
      {open.length > 0 && <button type="button" className="btn btn-soft" aria-label={tr('custody.shareCostsNamed', { name: c.children })} onClick={() => share(tr('custody.costsOf', { name: c.children }), [...open.map(x => `${full(x.on_date)} · ${x.title}: ${euro(x.amount_cents)} (${homeName(c, x.paid_by)})`), sum.cents > 0 ? tr('custody.owes', { from: homeName(c, sum.from), to: homeName(c, sum.to), amount: euro(sum.cents) }) : tr('custody.even')])}><Share2 size={15} /> {tr('custody.shareCosts')}</button>}
      {closed.length > 0 && <details className="cards-closed"><summary>{tr('custody.closed', { count: closed.length })}</summary><ul className="price-history">{(all === c.id ? closed : closed.slice(0, SHOWN)).map(x => costRow(c, x))}</ul>{closed.length > SHOWN && all !== c.id && <button type="button" className="btn btn-soft" onClick={() => setAll(c.id)}>{tr('custody.showAll')}</button>}</details>}</div>;
  };

  return <div className="extra-main"><div className="page-heading"><div><div className="eyebrow">{tr('custody.eyebrow')}</div><h1 id="custody-title">{tr('nav.custody')}</h1><p>{tr('custody.help')}</p></div></div>
    <section className="panel extra-panel custody" aria-labelledby="custody-title">
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('custody.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>{[...rows].sort((a, b) => a.children.localeCompare(b.children)).map(calendar)}
      {writable && (form && !form.id ? custodyForm() : <button type="button" className="btn btn-soft" onClick={() => { close(); setForm({ ...BLANK, children: rows.length ? '' : names.join(', ').slice(0, L.children), starts_on: mondayOf(today) }); }}><Plus size={16} /> {tr('custody.add')}</button>)}
      {rows.length > 0 && <p className="muted">{tr('custody.lawNote')}</p>}</>)}
    </section></div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.custody.json).
export default withSection('custody', CustodyPanel);
