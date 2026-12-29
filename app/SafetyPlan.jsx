'use client';
// Piano per le emergenze (scelta dell'utente del 28 dicembre 2026, giro 21; migrate_v129), nella pagina SOS: dove ci si ritrova, chi
// si chiama, che cosa si chiude in casa, il kit con le scadenze, che cosa fare, e il foglio da appendere. La logica è in
// lib/safety.mjs. In chiaro come il resto della casa: codici e password stanno nelle schede SOS protette, e la pagina lo dice.
import { useEffect, useMemo, useState } from 'react';
import { Backpack, Check, CircleAlert, Info, LifeBuoy, MapPin, Pencil, Phone, Plus, Printer, RefreshCw, ShoppingBasket, Trash2 } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { useSpaceRows } from './use-space-rows';
import { todayRome } from '../lib/dates.mjs';
import { friendlyError } from '../lib/friendly-error.mjs';
import { KIT_KINDS, PLAN_TEXTS, SAFETY_LIMITS as L, SCENARIOS, checkOn, kitView, litres, normalizeItem, normalizePlan, planGaps } from '../lib/safety.mjs';

const BLANK_PLAN = { meet_near: '', meet_far: '', wait_area: '', contact_name: '', contact_phone: '', gas_off: '', water_off: '', power_off: '', helpers: '', people: '', notes: '', remind: true };
const BLANK_ITEM = { id: null, kind: 'other', name: '', qty: '', place: '', expires_on: '', ready: true, notes: '', remind: true };
const OFFICIAL = 'https://www.protezionecivile.gov.it/';
const same = (a, b) => a.trim().toLocaleLowerCase('it') === b.trim().toLocaleLowerCase('it');
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function SafetySection({ client, demo, user, homeId, homeName = '', canWrite, onNotify = () => {} }) {
  const { t: tr, date } = useLanguage(), plans = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_safety_plans' }), kit = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_safety_items' });
  const { writable } = plans, plan = plans.rows[0] || null, today = todayRome(), [form, setForm] = useState(null), [item, setItem] = useState(null), [contacts, setContacts] = useState([]), [listed, setListed] = useState([]), [printing, setPrinting] = useState(false), [ideas, setIdeas] = useState(null);
  useEffect(() => { setForm(null); setItem(null); setListed([]); setIdeas(null); }, [homeId, user?.id]);
  // La rubrica della casa, per scegliere chi chiamare.
  useEffect(() => { setContacts([]); if (demo || !client || !user?.id) return undefined; let live = true; const q = client.from('home_contacts').select('name,phone,phone2'); (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)).order('name').limit(200).then(({ data }) => { if (live) setContacts((data || []).filter(c => c.phone || c.phone2)); }, () => {}); return () => { live = false; }; }, [client, demo, homeId, user?.id]);
  useEffect(() => { if (!printing) return undefined; const done = () => setPrinting(false), timer = setTimeout(() => window.print(), 120); window.addEventListener('afterprint', done); return () => { clearTimeout(timer); window.removeEventListener('afterprint', done); }; }, [printing]);
  const view = useMemo(() => kitView(kit.rows, today), [kit.rows, today]), gaps = planGaps(plan), nextCheck = checkOn(plan), day = iso => date(iso, { day: 'numeric', month: 'long', year: 'numeric' }), people = plan?.people || 1;
  const setPlan = patch => setForm(f => ({ ...f, ...patch })), setThing = patch => setItem(f => ({ ...f, ...patch })), kindName = k => tr('safety.kind.' + k), hint = k => tr('safety.hint.' + k, { litres: litres(people), limit: people });
  const chooseContact = name => { const found = contacts.find(c => same(c.name, name)); setPlan(found && !form.contact_phone ? { contact_name: name, contact_phone: found.phone || found.phone2 } : { contact_name: name }); };
  const submitPlan = event => { event.preventDefault(); plans.saving(async () => { const result = normalizePlan(form); if (result.error) { onNotify(tr(result.error), { error: true }); return; } if (await plans.save(plan?.id || null, result.value)) { setForm(null); onNotify(tr('safety.planSaved')); } }); };
  const submitItem = event => { event.preventDefault(); kit.saving(async () => { const result = normalizeItem(item); if (result.error) { onNotify(tr(result.error), { error: true }); return; } if (!item.id && kit.rows.length >= L.items) { onNotify(tr('safety.error.limit'), { error: true }); return; } if (await kit.save(item.id, result.value)) { setItem(null); onNotify(tr('safety.itemSaved', { name: result.value.name })); } }); };
  const openItem = (row, patch = {}) => setItem({ ...BLANK_ITEM, ...(row ? Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v ?? ''])) : {}), ready: row ? row.ready !== false : true, remind: row ? row.remind !== false : true, ...patch });
  const checked = () => plans.saving(async () => { const before = plan?.checked_on ?? null; const row = await plans.save(plan?.id || null, { checked_on: today }); if (row) onNotify(tr('safety.checkedDone', { date: day(checkOn(row)) }), { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: tr('safety.checked') }), run: () => plans.saving(() => plans.save(row.id, { checked_on: before })) } }); });
  const toList = row => kit.saving(async () => {
    const { data } = await client.from('home_shopping').select('title').eq('home_id', homeId).eq('checked', false).limit(300);
    if (!(data || []).some(x => same(x.title, row.name))) { const { error } = await client.from('home_shopping').insert({ home_id: homeId, title: row.name, quantity: row.qty || '1' }); if (error) { onNotify(friendlyError(error, tr), { error: true }); return; } }
    setListed(all => [...all, row.id]); onNotify(tr('safety.listed', { name: row.name }));
  });
  const drop = row => kit.remove(row, { title: row.name, message: tr('safety.deleted', { name: row.name }) }), dropPlan = () => plans.remove(plan, { title: tr('safety.plan'), message: tr('safety.planDeleted') });

  const area = (key, rows = 2) => <Field label={tr('safety.' + key)}><textarea rows={rows} maxLength={PLAN_TEXTS[key]} value={form[key]} onChange={e => setPlan({ [key]: e.target.value })} /></Field>, line = (key, more = {}) => <Field label={tr('safety.' + key)}><input maxLength={PLAN_TEXTS[key]} value={form[key]} placeholder={tr('safety.example.' + key)} onChange={e => setPlan({ [key]: e.target.value })} {...more} /></Field>;
  const planForm = () => <form className="extra-form cards-form" onSubmit={submitPlan}><p className="muted">{tr('safety.noSecrets')}</p>
    <div className="extra-row">{line('meet_near')}{line('meet_far')}</div><div className="extra-row">{line('wait_area')}<Field label={tr('safety.people')}><input type="number" min={1} max={L.people} value={form.people} onChange={e => setPlan({ people: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('safety.contact_name')}><input maxLength={PLAN_TEXTS.contact_name} list="safety-contacts" autoComplete="off" value={form.contact_name} placeholder={tr('safety.example.contact_name')} onChange={e => chooseContact(e.target.value)} /></Field><Field label={tr('safety.contact_phone')}><input type="tel" maxLength={PLAN_TEXTS.contact_phone} autoComplete="off" value={form.contact_phone} onChange={e => setPlan({ contact_phone: e.target.value })} /></Field></div><datalist id="safety-contacts">{contacts.map((c, i) => <option key={i} value={c.name} />)}</datalist>
    <div className="extra-row">{line('gas_off')}{line('water_off')}</div><div className="extra-row">{line('power_off')}</div>{area('helpers')}{area('notes')}
    <label className="extra-toggle"><input type="checkbox" checked={form.remind} onChange={e => setPlan({ remind: e.target.checked })} /> {tr('safety.remindCheck')}</label>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={plans.working}>{tr('safety.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('safety.cancel')}</button></div></form>;
  const itemForm = () => <form className="extra-form cards-form" onSubmit={submitItem}><h4>{tr(item.id ? 'safety.editItem' : 'safety.addItem')}</h4>
    <div className="extra-row"><Field label={tr('safety.name')}><input required maxLength={L.name} value={item.name} onChange={e => setThing({ name: e.target.value })} /></Field><Field label={tr('safety.kind')}><select value={item.kind} onChange={e => setThing({ kind: e.target.value })}>{KIT_KINDS.map(k => <option key={k} value={k}>{kindName(k)}</option>)}</select></Field></div>{item.kind !== 'other' && <p className="muted">{hint(item.kind)}</p>}
    <div className="extra-row"><Field label={tr('safety.qty')}><input maxLength={L.qty} value={item.qty} onChange={e => setThing({ qty: e.target.value })} /></Field><Field label={tr('safety.place')}><input maxLength={L.place} value={item.place} placeholder={tr('safety.example.place')} onChange={e => setThing({ place: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('safety.expires')}><input type="date" value={item.expires_on} onChange={e => setThing({ expires_on: e.target.value })} /></Field><Field label={tr('safety.itemNotes')}><input maxLength={L.notes} value={item.notes} onChange={e => setThing({ notes: e.target.value })} /></Field></div>
    <label className="extra-toggle"><input type="checkbox" checked={item.ready} onChange={e => setThing({ ready: e.target.checked })} /> {tr('safety.ready')}</label><label className="extra-toggle"><input type="checkbox" checked={item.remind} onChange={e => setThing({ remind: e.target.checked })} /> {tr('safety.remindItem', { limit: L.remindDays })}</label>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={kit.working}>{tr('safety.save')}</button><button type="button" className="btn btn-soft" onClick={() => setItem(null)}>{tr('safety.cancel')}</button></div></form>;
  const facts = [['meet_near', plan?.meet_near], ['meet_far', plan?.meet_far], ['wait_area', plan?.wait_area], ['gas_off', plan?.gas_off], ['water_off', plan?.water_off], ['power_off', plan?.power_off], ['helpers', plan?.helpers], ['notes', plan?.notes]].filter(([, v]) => v), tel = String(plan?.contact_phone || '').replace(/[^+0-9]/g, '');
  const stateLine = ({ item: i, state }) => (state === 'missing' ? tr('safety.state.missing') : state === 'expired' ? tr('safety.state.expired', { date: day(i.expires_on) }) : i.expires_on ? tr('safety.state.until', { date: day(i.expires_on) }) : '');
  const itemRow = r => { const { item: i, state } = r; return <li key={i.id} className="safety-item"><div><b>{i.name}</b>{i.qty && ` · ${i.qty}`}<small>{[i.place, i.notes].filter(Boolean).join(' · ')}</small>{stateLine(r) && <small className={state === 'ok' ? '' : 'safety-warn'}>{state !== 'ok' && <CircleAlert size={13} aria-hidden="true" />} {stateLine(r)}</small>}</div>
    {writable && <div className="extra-buttons">{state === 'missing' && <button type="button" className="btn btn-soft" disabled={kit.working} aria-label={tr('safety.gotNamed', { name: i.name })} onClick={() => kit.saving(async () => { if (await kit.save(i.id, { ready: true })) onNotify(tr('safety.itemSaved', { name: i.name })); })}><Check size={15} aria-hidden="true" /> {tr('safety.got')}</button>}
      {(state === 'expired' || state === 'soon') && <button type="button" className="btn btn-soft" aria-label={tr('safety.replacedNamed', { name: i.name })} onClick={() => openItem(i, { expires_on: '', ready: true })}><RefreshCw size={15} aria-hidden="true" /> {tr('safety.replaced')}</button>}
      {state !== 'ok' && homeId && !demo && (listed.includes(i.id) ? <span className="muted">{tr('safety.inList')}</span> : <button type="button" className="btn btn-soft" disabled={kit.working} aria-label={tr('safety.toListNamed', { name: i.name })} onClick={() => toList(i)}><ShoppingBasket size={15} aria-hidden="true" /> {tr('safety.toList')}</button>)}
      <button type="button" className="icon-button" aria-label={tr('safety.editNamed', { name: i.name })} title={tr('safety.edit')} onClick={() => openItem(i)}><Pencil size={16} /></button><button type="button" className="icon-button danger" aria-label={tr('safety.deleteNamed', { name: i.name })} title={tr('safety.delete')} onClick={() => drop(i)}><Trash2 size={16} /></button></div>}{item?.id === i.id && itemForm()}</li>; };
  const missing = plans.missing || kit.missing, loading = plans.loading || kit.loading, retry = () => { plans.load(); kit.load(); };

  return <section className="panel extra-panel safety" aria-labelledby="safety-title"><h2 id="safety-title"><LifeBuoy size={19} aria-hidden="true" /> {tr('safety.title')}</h2><p>{tr('safety.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={retry} />}{missing === true && <div className="informative"><Info size={17} /><p>{tr('safety.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      <h3><MapPin size={16} aria-hidden="true" /> {tr('safety.plan')}</h3>
      {plan && gaps.length > 0 && !form && <p className="garden-warning"><CircleAlert size={15} aria-hidden="true" /> <span>{tr('safety.gaps', { list: gaps.map(k => tr('safety.' + k)).join(', ') })}</span></p>}
      {(facts.length > 0 || plan?.contact_name || tel) && !form && <dl className="safety-facts">{(plan.contact_name || tel) && <div><dt>{tr('safety.contact')}</dt><dd>{plan.contact_name} {tel && <a href={`tel:${tel}`} aria-label={tr('safety.callNamed', { name: plan.contact_name || plan.contact_phone, phone: plan.contact_phone })}><Phone size={14} aria-hidden="true" /> {plan.contact_phone}</a>}</dd></div>}{facts.map(([k, v]) => <div key={k}><dt>{tr('safety.' + k)}</dt><dd>{v}</dd></div>)}</dl>}
      {form ? planForm() : writable && <div className="extra-buttons"><button type="button" className={`btn ${plan ? 'btn-soft' : 'btn-primary'}`} onClick={() => setForm({ ...BLANK_PLAN, ...Object.fromEntries(Object.entries(plan || {}).map(([k, v]) => [k, v ?? ''])), remind: plan?.remind !== false })}><Pencil size={15} aria-hidden="true" /> {tr(plan ? 'safety.editPlan' : 'safety.writePlan')}</button>{plan && <button type="button" className="btn btn-soft" onClick={dropPlan}><Trash2 size={15} aria-hidden="true" /> {tr('safety.deletePlan')}</button>}</div>}

      <h3><Backpack size={16} aria-hidden="true" /> {tr('safety.kit')}</h3><p>{tr('safety.kitReady', { ready: view.ready, total: view.needed })}</p>
      {view.rows.length > 0 && <ul className="safety-kit">{view.rows.map(itemRow)}</ul>}
      {writable && (item && !item.id ? itemForm() : <button type="button" className="btn btn-soft" onClick={() => openItem(null)}><Plus size={16} aria-hidden="true" /> {tr('safety.addItem')}</button>)}
      {view.missing.length > 0 && <details className="safety-ideas" open={ideas ?? !kit.rows.length} onToggle={e => setIdeas(e.currentTarget.open)}><summary>{tr('safety.ideas', { list: view.missing.length })}</summary><ul>{view.missing.map(k => <li key={k}><div><b>{kindName(k)}</b><small>{hint(k)}</small></div>{writable && <button type="button" className="btn btn-soft" aria-label={tr('safety.addNamed', { name: kindName(k) })} onClick={() => openItem(null, { kind: k, name: kindName(k), qty: k === 'water' ? tr('safety.litres', { litres: litres(people) }) : '' })}><Plus size={15} aria-hidden="true" /> {tr('safety.addShort')}</button>}</li>)}</ul></details>}

      <h3>{tr('safety.check')}</h3><p className={nextCheck && nextCheck <= today ? 'garden-warning' : ''}>{nextCheck ? <span>{tr('safety.lastCheck', { date: day(plan.checked_on), next: day(nextCheck) })}</span> : tr('safety.neverChecked')}</p>{writable && <button type="button" className="btn btn-soft" disabled={plans.working} onClick={checked}><Check size={15} aria-hidden="true" /> {tr('safety.checked')}</button>}
      <details className="safety-what"><summary>{tr('safety.what')}</summary><dl className="safety-facts">{SCENARIOS.map(s => <div key={s}><dt>{tr(`safety.case.${s}`)}</dt><dd>{tr(`safety.do.${s}`)}</dd></div>)}</dl><p><a href={OFFICIAL} target="_blank" rel="noreferrer">{tr('safety.official')}</a></p></details>
      <button type="button" className="btn btn-soft" onClick={() => setPrinting(true)}><Printer size={15} aria-hidden="true" /> {tr('safety.print')}</button></>)}
    {printing && <SafetySheet plan={plan} facts={facts} rows={view.rows} homeName={homeName} today={today} stateLine={stateLine} />}
  </section>;
}

// Il foglio da appendere: si vede solo mentre si stampa.
function SafetySheet({ plan, facts, rows, homeName, today, stateLine }) {
  const { t: tr, date } = useLanguage();
  return <div className="extra-print-only safety-sheet"><h1>{tr('safety.title')}{homeName && ` · ${homeName}`}</h1><p className="safety-number"><b>112</b> {tr('safety.number')}</p>
    <dl>{plan?.contact_phone && <div><dt>{tr('safety.contact')}</dt><dd>{[plan.contact_name, plan.contact_phone].filter(Boolean).join(' · ')}</dd></div>}{facts.map(([k, v]) => <div key={k}><dt>{tr('safety.' + k)}</dt><dd>{v}</dd></div>)}</dl>
    <h2>{tr('safety.what')}</h2><dl>{SCENARIOS.map(s => <div key={s}><dt>{tr(`safety.case.${s}`)}</dt><dd>{tr(`safety.do.${s}`)}</dd></div>)}</dl>
    {rows.length > 0 && <><h2>{tr('safety.kit')}</h2><ul>{rows.map(r => <li key={r.item.id}><b>{r.item.name}</b>{[r.item.qty, r.item.place, stateLine(r)].filter(Boolean).map(x => ` · ${x}`)}</li>)}</ul></>}
    <p className="safety-made">{tr('safety.made', { date: date(today, { day: 'numeric', month: 'long', year: 'numeric' }) })}</p></div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.safety.json).
export default withSection('safety', SafetySection);
