'use client';
// Taglie e misure (scelta dell'utente del 27 dicembre 2026, giro 18; migrate_v114): le taglie di ognuno, le misure di casa,
// i colori delle pareti e «ci sta?», da guardare in negozio. I conti sono in lib/sizes.mjs.
import { useEffect, useMemo, useState } from 'react';
import { Check, CircleHelp, Copy, Info, PaintBucket, Pencil, Plus, Ruler, Shirt, Trash2, X } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { useSpaceRows } from './use-space-rows';
import DecimalInput from './DecimalInput';
import { lazyPart } from './lazy-part';
import { todayRome } from '../lib/dates.mjs';
import { SIZE_KINDS, SIZE_LIMITS as L, SPACE_KINDS, normalizeSize, normalizeSpace, peopleSizes, placeSpaces, roomNumbers, whereItFits } from '../lib/sizes.mjs';
import { numberFormat } from '../lib/formats.mjs';

// Piastrelle, lampadine, filtri: app/Materials.jsx (migrate_v120).
const Materials = lazyPart(() => import('./Materials'));
const SIZE = { id: null, who: '', kind: 'top', size: '', note: '', growing: false, measured_on: '' };
const SPACE = { id: null, place: '', kind: 'gap', name: '', width: '', depth: '', height: '', paint_code: '', paint_hex: '', notes: '' };
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function SizesPage({ client, demo, user, homeId, canWrite, onNotify = () => {} }) {
  const { t: tr, date, locale } = useLanguage();
  const sizes = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_sizes' }), spaces = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_spaces' });
  const [form, setForm] = useState(null), [room, setRoom] = useState(null), [item, setItem] = useState({ width: '', depth: '', height: '' });
  const today = todayRome(), writable = sizes.writable;
  useEffect(() => { setForm(null); setRoom(null); }, [homeId, user?.id]);
  const people = useMemo(() => peopleSizes(sizes.rows, today), [sizes.rows, today]), places = useMemo(() => placeSpaces(spaces.rows), [spaces.rows]), fits = useMemo(() => whereItFits(spaces.rows, item), [spaces.rows, item]);
  const number = value => numberFormat(locale, { maximumFractionDigits: 1 }).format(value), set = patch => setForm(f => ({ ...f, ...patch })), setR = patch => setRoom(f => ({ ...f, ...patch }));
  const dims = s => [[s.width_cm, 'sizes.w'], [s.depth_cm, 'sizes.d'], [s.height_cm, 'sizes.h']].filter(([v]) => v !== null && v !== undefined).map(([v, key]) => tr(key, { cm: number(v) })).join(' × ');
  const spaceName = s => [s.name || (s.kind === 'paint' ? '' : tr('sizes.space.' + s.kind)), s.place].filter(Boolean).join(', ');

  const submitSize = event => { event.preventDefault(); sizes.saving(async () => {
    const result = normalizeSize(form, { today });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && sizes.rows.length >= L.sizes) { onNotify(tr('sizes.error.limit'), { error: true }); return; }
    if (await sizes.save(form.id, result.value)) { setForm(null); onNotify(tr('sizes.saved', { name: `${result.value.who}: ${result.value.size}` })); }
  }); };
  const submitSpace = event => { event.preventDefault(); spaces.saving(async () => {
    const result = normalizeSpace(room);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!room.id && spaces.rows.length >= L.spaces) { onNotify(tr('sizes.error.limit'), { error: true }); return; }
    if (await spaces.save(room.id, result.value)) { setRoom(null); onNotify(tr('sizes.saved', { name: result.value.name || result.value.place })); }
  }); };
  const dropSize = r => { const title = `${r.who}, ${tr('sizes.kind.' + r.kind)}`; return sizes.remove(r, { title, message: tr('sizes.deleted', { name: title }) }); };
  const dropSpace = s => { const title = spaceName(s); return spaces.remove(s, { title, message: tr('sizes.deleted', { name: title }) }); };
  // Le taglie di una persona da mandare ai nonni: il menu «Condividi» del telefono, altrimenti si copiano.
  const share = async person => {
    const text = `${tr('sizes.of', { name: person.who })}\n${person.rows.map(r => `${tr('sizes.kind.' + r.kind)}: ${r.size}${r.note ? ` (${r.note})` : ''}`).join('\n')}`;
    try { if (navigator.share) { await navigator.share({ text }); return; } await navigator.clipboard.writeText(text); onNotify(tr('sizes.copied')); } catch (error) { if (error?.name !== 'AbortError') onNotify(tr('sizes.copyFailed'), { error: true }); }
  };

  const buttons = (working, close) => <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('sizes.save')}</button><button type="button" className="btn btn-soft" onClick={close}>{tr('sizes.cancel')}</button></div>;
  const sizeForm = () => <form className="extra-form cards-form" onSubmit={submitSize}><h3>{tr(form.id ? 'sizes.editSize' : 'sizes.addSize')}</h3>
    <div className="extra-row"><Field label={tr('sizes.who')}><input required maxLength={L.who} list="sizes-people" autoComplete="off" value={form.who} onChange={e => set({ who: e.target.value })} /></Field><Field label={tr('sizes.what')}><select value={form.kind} onChange={e => set({ kind: e.target.value })}>{SIZE_KINDS.map(k => <option key={k} value={k}>{tr('sizes.kind.' + k)}</option>)}</select></Field></div>
    <div className="extra-row"><Field label={tr('sizes.size')}><input required maxLength={L.size} value={form.size} placeholder={tr('sizes.sizeExample')} onChange={e => set({ size: e.target.value })} /></Field><Field label={tr('sizes.note')}><input maxLength={L.note} value={form.note} placeholder={tr('sizes.noteExample')} onChange={e => set({ note: e.target.value })} /></Field></div>
    <label className="extra-toggle"><input type="checkbox" checked={form.growing} onChange={e => set({ growing: e.target.checked })} /> {tr('sizes.growing')}</label>{buttons(sizes.working, () => setForm(null))}</form>;
  const spaceForm = () => <form className="extra-form cards-form" onSubmit={submitSpace}><h3>{tr(room.id ? 'sizes.editSpace' : 'sizes.addSpace')}</h3>
    <div className="extra-row"><Field label={tr('sizes.place')}><input required maxLength={L.place} list="sizes-places" autoComplete="off" value={room.place} placeholder={tr('sizes.placeExample')} onChange={e => setR({ place: e.target.value })} /></Field><Field label={tr('sizes.spaceKind')}><select value={room.kind} onChange={e => setR({ kind: e.target.value })}>{SPACE_KINDS.map(k => <option key={k} value={k}>{tr('sizes.space.' + k)}</option>)}</select></Field></div>
    <Field label={tr(room.kind === 'paint' ? 'sizes.paintWhere' : 'sizes.name')}><input maxLength={L.name} value={room.name} placeholder={tr(room.kind === 'paint' ? 'sizes.paintWhereExample' : 'sizes.nameExample')} onChange={e => setR({ name: e.target.value })} /></Field>
    {room.kind === 'paint' ? <div className="extra-row"><Field label={tr('sizes.paintCode')}><input maxLength={L.paint} value={room.paint_code} placeholder={tr('sizes.paintExample')} onChange={e => setR({ paint_code: e.target.value })} /></Field><Field label={tr('sizes.paintTint')}><input type="color" value={room.paint_hex || '#ffffff'} onChange={e => setR({ paint_hex: e.target.value })} /></Field></div>
      : <div className="extra-row">{['width', 'depth', 'height'].map(k => <Field key={k} label={tr('sizes.' + k)}><DecimalInput decimals={1} min="0.1" max={L.maxCm} value={room[k]} onChange={e => setR({ [k]: e.target.value })} /></Field>)}</div>}
    <Field label={tr('sizes.notes')}><input maxLength={L.notes} value={room.notes} onChange={e => setR({ notes: e.target.value })} /></Field>{buttons(spaces.working, () => setRoom(null))}</form>;
  const tools = (name, edit, drop) => writable && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('sizes.editNamed', { name })} title={tr('sizes.edit')} onClick={edit}><Pencil size={15} /></button><button type="button" className="icon-button danger" aria-label={tr('sizes.deleteNamed', { name })} title={tr('sizes.delete')} onClick={drop}><Trash2 size={15} /></button></span>;
  const spaceRow = s => { const now = roomNumbers(s); return <li key={s.id}><span className="size-line">{s.paint_hex && <span className="size-tint" style={{ background: s.paint_hex }} aria-hidden="true" />}<span>{s.kind === 'paint' ? <><b>{s.paint_code || s.paint_hex}</b>{s.name && ` · ${s.name}`}{s.paint_code && s.paint_hex ? ` · ${s.paint_hex}` : ''}</> : <><b>{s.name || tr('sizes.space.' + s.kind)}</b> · {dims(s)}</>}
        {now && <small>{[tr('sizes.floor', { m2: number(now.floor) }), tr('sizes.around', { m: number(now.around) }), now.walls && tr('sizes.walls', { m2: number(now.walls), litres: number(now.litres) })].filter(Boolean).join(' · ')}</small>}{s.notes && <small>{s.notes}</small>}</span></span>
      {tools(spaceName(s), () => { setRoom({ ...SPACE, ...s, width: s.width_cm ?? '', depth: s.depth_cm ?? '', height: s.height_cm ?? '', paint_hex: s.paint_hex || '' }); }, () => dropSpace(s))}{room?.id === s.id && spaceForm()}</li>; };
  const state = x => (x.loading ? <p className="muted">{tr('general.loading')}</p> : null), problem = x => (x.missing === 'failed' ? <LoadProblem text="general.readFailed" onRetry={x.load} /> : null);

  return <div className="extra-main sizes">
    <div className="page-heading"><div><div className="eyebrow">{tr('sizes.eyebrow')}</div><h1>{tr('nav.sizes')}</h1><p>{tr('sizes.help')}</p></div></div>
    {sizes.missing === true && <div className="informative"><Info size={17} /><p>{tr('sizes.migration')}</p></div>}
    {demo && <div className="informative"><Info size={17} /><p>{tr('sizes.demo')}</p></div>}
    <datalist id="sizes-people">{people.map(p => <option key={p.who} value={p.who} />)}</datalist><datalist id="sizes-places">{places.map(p => <option key={p.place} value={p.place} />)}</datalist>
    {!sizes.missing && <section className="panel extra-panel sizes-people" aria-labelledby="sizes-people-title"><h2 id="sizes-people-title"><Shirt size={19} aria-hidden="true" /> {tr('sizes.people')}</h2>
      {state(sizes) || <>{people.length ? people.map(p => <div key={p.who} className="size-person"><div className="cards-head"><h3>{p.who}</h3><button type="button" className="btn btn-soft" aria-label={tr('sizes.shareNamed', { name: p.who })} onClick={() => share(p)}><Copy size={15} /> {tr('sizes.share')}</button></div>
          {p.check && <p className="garden-warning">{tr('sizes.check')}</p>}
          <ul className="price-history">{p.rows.map(r => <li key={r.id}><span>{tr('sizes.kind.' + r.kind)}: <b>{r.size}</b>{r.note ? ` · ${r.note}` : ''}{r.old && <small className="size-old">{tr('sizes.old', { date: date(r.measured_on, { month: 'long', year: 'numeric' }) })}</small>}</span>{tools(`${r.who}, ${tr('sizes.kind.' + r.kind)}`, () => setForm({ ...SIZE, ...r, measured_on: today }), () => dropSize(r))}{form?.id === r.id && sizeForm()}</li>)}</ul></div>) : <p className="muted">{tr('sizes.nonePeople')}</p>}
        {writable && (form && !form.id ? sizeForm() : <button type="button" className={`btn ${people.length ? 'btn-soft' : 'btn-primary'}`} onClick={() => setForm({ ...SIZE, who: people.length === 1 ? people[0].who : '' })}><Plus size={16} /> {tr('sizes.addSize')}</button>)}</>}</section>}
    {problem(sizes)}{problem(spaces)}
    {!spaces.missing && <section className="panel extra-panel sizes-home" aria-labelledby="sizes-home-title"><h2 id="sizes-home-title"><Ruler size={19} aria-hidden="true" /> {tr('sizes.home')}</h2>
      {state(spaces) || <>{spaces.rows.some(s => ['gap', 'door', 'room'].includes(s.kind)) && <div className="size-fit"><h3>{tr('sizes.fit')}</h3><p>{tr('sizes.fitHelp')}</p><div className="extra-row">{['width', 'depth', 'height'].map(k => <Field key={k} label={tr('sizes.' + k)}><DecimalInput decimals={1} min="0.1" max={L.maxCm} value={item[k]} onChange={e => setItem({ ...item, [k]: e.target.value })} /></Field>)}</div>
          <div aria-live="polite">{fits.length > 0 && <ul className="price-history">{fits.map(f => { const Icon = f.fits ? Check : f.fits === null ? CircleHelp : X; return <li key={f.space.id} className={`fit-${f.fits}`}><span><Icon size={15} aria-hidden="true" /> <b>{tr(f.fits ? (f.space.kind === 'door' ? 'sizes.passes' : 'sizes.fits') : f.fits === null ? 'sizes.unknown' : f.space.kind === 'door' ? 'sizes.blocked' : 'sizes.tight')}</b> · {spaceName(f.space)}{f.turned && f.fits ? ` · ${tr('sizes.turned')}` : ''}<small>{dims(f.space)}</small></span></li>; })}</ul>}</div></div>}
        {places.length ? places.map(p => <div key={p.place} className="size-person"><h3>{p.rows.every(s => s.kind === 'paint') ? <PaintBucket size={16} aria-hidden="true" /> : null} {p.place}</h3><ul className="price-history">{p.rows.map(spaceRow)}</ul></div>) : <p className="muted">{tr('sizes.noneHome')}</p>}
        {writable && (room && !room.id ? spaceForm() : <button type="button" className={`btn ${places.length ? 'btn-soft' : 'btn-primary'}`} onClick={() => setRoom({ ...SPACE })}><Plus size={16} /> {tr('sizes.addSpace')}</button>)}
        {spaces.rows.some(s => roomNumbers(s)?.litres) && <p className="muted">{tr('sizes.paintNote')}</p>}</>}</section>}
    <Materials client={client} demo={demo} user={user} homeId={homeId} canWrite={canWrite} places={places.map(p => p.place)} onNotify={onNotify} />
  </div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.sizes.json).
export default withSection('sizes', SizesPage);
