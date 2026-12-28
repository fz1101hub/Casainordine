'use client';
// Colori, materiali e ricambi (scelta dell'utente del 28 dicembre 2026, giro 19; migrate_v120), in «Taglie, misure e ricambi»: le
// piastrelle, le lampadine e i filtri giusti, stanza per stanza, e quando si cambiano. Le regole sono in lib/materials.mjs.
import { useEffect, useMemo, useState } from 'react';
import { BrickWall, Info, Pencil, Plus, RefreshCw, ShoppingBasket, Trash2, TriangleAlert } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { useSpaceRows } from './use-space-rows';
import { todayRome } from '../lib/dates.mjs';
import { CHANGE_MONTHS, MATERIAL_KINDS, MATERIAL_LIMITS as L, materialPlaces, materialSpec, nextChange, normalizeMaterial, shoppingTitle } from '../lib/materials.mjs';

const BLANK = { id: null, place: '', kind: 'bulb', name: '', brand: '', code: '', spec: '', shop: '', leftover: '', change_months: '', changed_on: '', remind: true, notes: '' };
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function MaterialsSection({ client, demo, user, homeId, canWrite, places = [], onNotify = () => {} }) {
  const { t: tr, date } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_materials' });
  const [form, setForm] = useState(null), today = todayRome(), groups = useMemo(() => materialPlaces(rows), [rows]);
  useEffect(() => { setForm(null); }, [homeId, user?.id]);
  const full = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' }), set = patch => setForm(f => ({ ...f, ...patch })), known = [...new Set([...groups.map(g => g.place), ...places])];
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeMaterial(form, { today }); if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= L.perSpace) { onNotify(tr('materials.error.limit'), { error: true }); return; }
    if (await save(form.id, result.value)) { setForm(null); onNotify(tr('materials.saved', { name: result.value.name })); }
  }); };
  const changed = m => saving(async () => { if (!(await save(m.id, { changed_on: today }))) return;
    onNotify(tr('materials.changedDone', { name: m.name, date: full(nextChange({ ...m, changed_on: today }, today).on) }), { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: m.name }), run: () => saving(() => save(m.id, { changed_on: m.changed_on })) } }); });
  // Nella lista della spesa della casa, se non c'è già.
  const buy = m => saving(async () => {
    const title = shoppingTitle(m), { data, error } = await client.from('home_shopping').select('id').eq('home_id', homeId).eq('checked', false).eq('title', title).limit(1); if (failed(error)) return;
    if (data.length) { onNotify(tr('materials.already', { name: m.name })); return; }
    if (!failed((await client.from('home_shopping').insert({ home_id: homeId, title, quantity: '1' })).error)) onNotify(tr('materials.listed', { name: m.name }));
  });
  const materialForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'materials.editTitle' : 'materials.add')}</h3>
    <div className="extra-row"><Field label={tr('materials.name')}><input required maxLength={L.name} value={form.name} placeholder={tr('materials.nameExample')} onChange={e => set({ name: e.target.value })} /></Field><Field label={tr('materials.kind')}><select value={form.kind} onChange={e => set({ kind: e.target.value })}>{MATERIAL_KINDS.map(k => <option key={k} value={k}>{tr('materials.kind.' + k)}</option>)}</select></Field></div>
    <div className="extra-row"><Field label={tr('materials.place')}><input required maxLength={L.place} list="materials-places" autoComplete="off" value={form.place} placeholder={tr('materials.placeExample')} onChange={e => set({ place: e.target.value })} /></Field><Field label={tr('materials.brand')}><input maxLength={L.brand} value={form.brand} onChange={e => set({ brand: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('materials.code')}><input maxLength={L.code} autoComplete="off" spellCheck={false} value={form.code} onChange={e => set({ code: e.target.value })} /></Field><Field label={tr('materials.spec')}><input maxLength={L.spec} value={form.spec} placeholder={tr('materials.specExample')} onChange={e => set({ spec: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('materials.shop')}><input maxLength={L.shop} value={form.shop} onChange={e => set({ shop: e.target.value })} /></Field><Field label={tr('materials.leftover')}><input maxLength={L.leftover} value={form.leftover} placeholder={tr('materials.leftoverExample')} onChange={e => set({ leftover: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('materials.every')}><select value={form.change_months} onChange={e => set({ change_months: e.target.value, changed_on: e.target.value && !form.changed_on ? today : form.changed_on })}><option value="">{tr('materials.never')}</option>{[...new Set([...CHANGE_MONTHS, ...(form.change_months ? [Number(form.change_months)] : [])])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{tr('materials.months', { count: n })}</option>)}</select></Field>{form.change_months ? <Field label={tr('materials.lastChange')}><input type="date" required max={today} value={form.changed_on} onChange={e => set({ changed_on: e.target.value })} /></Field> : null}</div>
    {form.change_months ? <label className="extra-toggle"><input type="checkbox" checked={form.remind} onChange={e => set({ remind: e.target.checked })} /> {tr('materials.remind')}</label> : null}
    <Field label={tr('materials.notes')}><input maxLength={L.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('materials.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('materials.cancel')}</button></div></form>;
  const row = m => { const next = nextChange(m, today), spec = materialSpec(m), title = `${m.name}, ${m.place}`; return <li key={m.id}><span><span><b>{m.name}</b>{spec && ` · ${spec}`}</span>{(m.shop || m.leftover) && <small>{[m.shop && tr('materials.from', { shop: m.shop }), m.leftover && tr('materials.left', { what: m.leftover })].filter(Boolean).join(' · ')}</small>}{m.notes && <small>{m.notes}</small>}
        {next && (next.days <= L.soonDays ? <small className="size-old"><TriangleAlert size={13} aria-hidden="true" /> {tr(next.days < 0 ? 'materials.late' : 'materials.soon', { date: full(next.on) })}</small> : <small>{tr('materials.next', { date: full(next.on) })}</small>)}</span>
      {writable && <span className="extra-buttons">{next && <button type="button" className={`btn ${next.days <= L.soonDays ? 'btn-primary' : 'btn-soft'}`} disabled={working} aria-label={tr('materials.changedNamed', { name: title })} onClick={() => changed(m)}><RefreshCw size={14} /> {tr('materials.changed')}</button>}
        {homeId && !demo && <button type="button" className="icon-button" disabled={working} aria-label={tr('materials.buyNamed', { name: title })} title={tr('materials.buy')} onClick={() => buy(m)}><ShoppingBasket size={15} /></button>}
        <button type="button" className="icon-button" aria-label={tr('materials.editNamed', { name: title })} title={tr('materials.edit')} onClick={() => setForm({ ...BLANK, ...m, change_months: m.change_months || '', changed_on: m.changed_on || '' })}><Pencil size={15} /></button><button type="button" className="icon-button danger" aria-label={tr('materials.deleteNamed', { name: title })} title={tr('materials.delete')} onClick={() => remove(m, { title: m.name, message: tr('materials.deleted', { name: m.name }) })}><Trash2 size={15} /></button></span>}{form?.id === m.id && materialForm()}</li>; };

  return <section className="panel extra-panel materials" aria-labelledby="materials-title"><h2 id="materials-title"><BrickWall size={19} aria-hidden="true" /> {tr('materials.title')}</h2><p>{tr('materials.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('materials.migration')}</p></div>}
    <datalist id="materials-places">{known.map(p => <option key={p} value={p} />)}</datalist>
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>{groups.length ? groups.map(g => <div key={g.place} className="size-person"><h3>{g.place}</h3><ul className="price-history">{g.rows.map(row)}</ul></div>) : <p className="muted">{tr('materials.none')}</p>}
      {writable && (form && !form.id ? materialForm() : <button type="button" className={`btn ${rows.length ? 'btn-soft' : 'btn-primary'}`} onClick={() => setForm({ ...BLANK })}><Plus size={16} /> {tr('materials.add')}</button>)}</>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.materials.json).
export default withSection('materials', MaterialsSection);
