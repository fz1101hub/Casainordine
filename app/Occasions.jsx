'use client';
// Compleanni e ricorrenze (scelta dell'utente del 24 dicembre 2026; migrate_v85): date che tornano ogni
// anno, con le idee regalo, i regali comprati e il budget. Se la ricorrenza riguarda una persona della casa,
// regali e budget sono nascosti a lei: lo fa il database, qui glielo si dice soltanto.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Cake, Gift, Heart, PartyPopper, Sparkles, Pencil, Trash2, Plus, Info, Check, Undo2, ExternalLink, EyeOff } from 'lucide-react';
import { useLanguage, LoadProblem, useSection, withSection } from './LanguageProvider';
import { showForm } from './form-focus';
import { readFailed } from './read-state';
import { askConfirm } from './ConfirmDialog';
import DecimalInput from './DecimalInput';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome, daysInMonth } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { OCCASION_KINDS, OCCASION_REMIND, OCCASION_LIMITS, upcomingOccasions, normalizeOccasion, normalizeGift, normalizeBudget, giftBoard, birthdaySuggestions, nameDays } from '../lib/occasions.mjs';
import { sizesFor } from '../lib/sizes.mjs';
import { numberFormat, dateFormat } from '../lib/formats.mjs';

const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const ICONS = { birthday: Cake, name_day: Sparkles, anniversary: Heart, other: PartyPopper };
const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const blank = () => ({ id: null, kind: 'birthday', name: '', month: '', day: '', since_year: '', about_user: '', remind_days: '7', notes: '' });
const blankGift = () => ({ title: '', price: '', link: '' });
const shortName = email => String(email || '').split('@')[0].slice(0, 40);

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function OccasionsSection({ client, demo, user, homeId, canWrite, members = [], onNotify = () => {} }) {
  const { t: tr, date, locale } = useLanguage();
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), beginLoad = useLatestRequest();
  const [occasions, setOccasions] = useState([]), [gifts, setGifts] = useState([]), [budgets, setBudgets] = useState([]), [people, setPeople] = useState([]), [sizes, setSizes] = useState([]);
  const [loading, setLoading] = useState(!demo), [missing, setMissing] = useState(null), [working, setWorking] = useState(false);
  const [form, setForm] = useState(blank()), [open, setOpen] = useState(null), [gift, setGift] = useState(blankGift()), [budget, setBudget] = useState('');
  const today = todayRome();
  const writable = demo || canWrite;
  const money = value => numberFormat(locale, { style: 'currency', currency: 'EUR' }).format((Number(value) || 0) / 100);
  const fullDay = iso => date(iso, { weekday: 'long', day: 'numeric', month: 'long', year: iso.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' });
  const dayMonth = (month, day) => date(`2028-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, { day: 'numeric', month: 'long' });
  const monthName = m => dateFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2028, m - 1, 1, 12)));
  const memberLabel = id => (id === user?.id ? tr('occasions.me') : shortName(members.find(m => m.user_id === id)?.email) || tr('occasions.someone'));

  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id) { setLoading(false); return; }
    setLoading(true);
    const scope = q => (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null));
    const [list, known, clothes] = await Promise.all([
      scope(client.from('home_occasions').select('*')).order('id').limit(OCCASION_LIMITS.occasions + 100),
      // Le persone della Salute con la data di nascita, da proporre (senza la sezione: nessuna proposta).
      scope(client.from('health_people').select('id,name,birth_on')).order('name').limit(200),
      // Le taglie, utili per i regali (27 dicembre 2026; migrate_v114). Senza la tabella non si vedono.
      scope(client.from('home_sizes').select('id,who,kind,size,note')).limit(300),
    ]);
    if (!fresh()) return;
    if (list.error) { setLoading(false); if (MISSING_TABLE.has(list.error.code)) setMissing(true); else { setMissing(readFailed); notifyNow(friendlyError(list.error, trNow), { error: true }); } return; }
    const ids = (list.data || []).map(o => o.id);
    try {
      const [g, b] = ids.length ? await Promise.all([
        selectIn(part => client.from('home_gifts').select('*').in('occasion_id', part).order('created_at').order('id'), ids),
        selectIn(part => client.from('home_gift_budgets').select('*').in('occasion_id', part).order('id'), ids),
      ]) : [{ data: [] }, { data: [] }];
      if (!fresh()) return;
      if (g.error || b.error) throw g.error || b.error;
      setGifts(g.data || []); setBudgets(b.data || []);
    } catch (error) { if (fresh()) notifyNow(friendlyError(error, trNow), { error: true }); }
    setMissing(false); setOccasions(list.data || []); setPeople(known.error ? [] : known.data || []); setSizes(clothes.error ? [] : clothes.data || []); setLoading(false);
  }, [client, demo, homeId, user?.id, beginLoad, notifyNow, trNow]);
  useEffect(() => { setMissing(null); setOccasions([]); setGifts([]); setBudgets([]); setPeople([]); setForm(blank()); setOpen(null); load(); }, [load]);

  const upcoming = useMemo(() => upcomingOccasions(occasions, today), [occasions, today]);
  const soon = upcoming.filter(x => x.days <= OCCASION_LIMITS.soonDays), later = upcoming.filter(x => x.days > OCCASION_LIMITS.soonDays);
  const suggestions = useMemo(() => birthdaySuggestions(people, occasions), [people, occasions]);
  const saints = form.kind === 'name_day' ? nameDays(form.name) : [];
  const set = patch => setForm(f => ({ ...f, ...patch }));
  const when = days => (days === 0 ? tr('occasions.today') : days === 1 ? tr('occasions.tomorrow') : tr('occasions.inDays', { count: days }));
  const yearsText = x => (!x.years ? '' : tr(x.occasion.kind === 'birthday' ? 'occasions.turns' : 'occasions.years', { count: x.years }));
  const aboutMe = o => Boolean(o.about_user) && o.about_user === user?.id;

  async function writeOccasion(value, id = null) {
    if (demo) {
      const row = id ? { ...occasions.find(o => o.id === id), ...value } : { ...value, id: uid(), home_id: homeId || null, user_id: user?.id };
      setOccasions(list => (id ? list.map(o => (o.id === id ? row : o)) : [...list, row]));
      return row;
    }
    const { data, error } = id
      ? await client.from('home_occasions').update(value).eq('id', id).select('*').single()
      : await client.from('home_occasions').insert({ ...value, user_id: user.id, home_id: homeId || null }).select('*').single();
    if (error) { onNotify(friendlyError(error, tr), { error: true }); return null; }
    setOccasions(list => (id ? list.map(o => (o.id === id ? data : o)) : [...list, data]));
    return data;
  }

  async function save(event) {
    event.preventDefault();
    if (!writable) return;
    const result = normalizeOccasion(form, { members, homeId, today });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && occasions.length >= OCCASION_LIMITS.occasions) { onNotify(tr('occasions.error.limit'), { error: true }); return; }
    const value = { ...result.value };
    // Il collegamento con chi scrive resta com'è: lo cambia un'altra persona della casa.
    if (form.id && aboutMe(occasions.find(o => o.id === form.id) || {})) delete value.about_user;
    setWorking(true);
    try {
      const row = await writeOccasion(value, form.id);
      if (!row) return;
      onNotify(tr(form.id ? 'occasions.updated' : 'occasions.saved', { name: row.name }));
      setForm(blank());
    } finally { setWorking(false); }
  }

  async function addSuggested(person) {
    if (!writable || working) return;
    setWorking(true);
    try {
      const { name, month, day, since_year } = person;
      const row = await writeOccasion({ kind: 'birthday', name, month, day, since_year, about_user: null, remind_days: 7, notes: '' });
      if (row) onNotify(tr('occasions.saved', { name: row.name }));
    } finally { setWorking(false); }
  }

  function edit(o) {
    setForm({ id: o.id, kind: o.kind, name: o.name, month: String(o.month), day: String(o.day), since_year: o.since_year ? String(o.since_year) : '', about_user: o.about_user || '', remind_days: o.remind_days === null || o.remind_days === undefined ? '' : String(o.remind_days), notes: o.notes || '' });
    showForm('occasion-form');
  }

  async function remove(o) {
    if (!writable || !(await askConfirm(tr('occasions.deleteConfirm', { name: o.name }), { danger: true, confirmLabel: tr('occasions.delete') }))) return;
    if (!demo) {
      const { error } = await client.from('home_occasions').delete().eq('id', o.id);
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
    }
    const mine = gifts.filter(g => g.occasion_id === o.id), money_ = budgets.filter(b => b.occasion_id === o.id);
    setOccasions(list => list.filter(x => x.id !== o.id)); setGifts(list => list.filter(g => g.occasion_id !== o.id)); setBudgets(list => list.filter(b => b.occasion_id !== o.id));
    if (form.id === o.id) setForm(blank());
    if (open === o.id) setOpen(null);
    await notifyDeleted({ client, demo, table: 'home_occasions', id: o.id, title: o.name, message: tr('occasions.deleted', { name: o.name }), tr, onNotify, reload: load,
      restore: () => { setOccasions(list => [...list, o]); setGifts(list => [...list, ...mine]); setBudgets(list => [...list, ...money_]); } });
  }

  // ===== Regali e budget =====
  function toggleGifts(o) {
    if (open === o.id) { setOpen(null); return; }
    const saved = budgets.find(b => b.occasion_id === o.id);
    setOpen(o.id); setGift(blankGift()); setBudget(saved ? (saved.budget_cents / 100).toFixed(2) : '');
  }
  async function addGift(event, o, year) {
    event.preventDefault();
    const result = normalizeGift(gift);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (gifts.filter(g => g.occasion_id === o.id).length >= OCCASION_LIMITS.gifts) { onNotify(tr('occasions.error.giftLimit'), { error: true }); return; }
    const bought = event.nativeEvent?.submitter?.value === 'bought';
    const value = { ...result.value, occasion_id: o.id, for_year: bought ? year : null };
    setWorking(true);
    try {
      let row;
      if (demo) row = { ...value, id: uid(), created_at: new Date().toISOString() };
      else {
        const { data, error } = await client.from('home_gifts').insert({ ...value, created_by: user.id }).select('*').single();
        if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
        row = data;
      }
      setGifts(list => [...list, row]); setGift(blankGift());
      onNotify(tr(bought ? 'occasions.giftBought' : 'occasions.giftSaved', { title: row.title }));
    } finally { setWorking(false); }
  }
  async function markGift(row, year) {
    if (!demo) {
      const { error } = await client.from('home_gifts').update({ for_year: year }).eq('id', row.id);
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
    }
    setGifts(list => list.map(g => (g.id === row.id ? { ...g, for_year: year } : g)));
    onNotify(tr(year ? 'occasions.giftBought' : 'occasions.giftBack', { title: row.title }));
  }
  async function removeGift(row) {
    if (!(await askConfirm(tr('occasions.giftDeleteConfirm', { title: row.title }), { danger: true, confirmLabel: tr('occasions.delete') }))) return;
    if (!demo) {
      const { error } = await client.from('home_gifts').delete().eq('id', row.id);
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
    }
    setGifts(list => list.filter(g => g.id !== row.id));
    await notifyDeleted({ client, demo, table: 'home_gifts', id: row.id, title: row.title, message: tr('occasions.giftDeleted', { title: row.title }), tr, onNotify, reload: load,
      restore: () => { setGifts(list => [...list, row]); } });
  }
  async function saveBudget(event, o) {
    event.preventDefault();
    const result = normalizeBudget(budget);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    const saved = budgets.find(b => b.occasion_id === o.id);
    if (!demo) {
      const query = result.value === null ? (saved ? client.from('home_gift_budgets').delete().eq('id', saved.id) : null)
        : saved ? client.from('home_gift_budgets').update({ budget_cents: result.value }).eq('id', saved.id)
          : client.from('home_gift_budgets').insert({ occasion_id: o.id, budget_cents: result.value, created_by: user.id }).select('*').single();
      const { data, error } = query ? await query : {};
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
      setBudgets(list => [...list.filter(b => b.occasion_id !== o.id), ...(result.value === null ? [] : [saved ? { ...saved, budget_cents: result.value } : data])]);
    } else setBudgets(list => [...list.filter(b => b.occasion_id !== o.id), ...(result.value === null ? [] : [{ id: saved?.id || uid(), occasion_id: o.id, budget_cents: result.value }])]);
    onNotify(tr(result.value === null ? 'occasions.budgetRemoved' : 'occasions.budgetSaved'));
  }

  const sizeTexts = useSection(sizes.length ? 'sizes' : null);
  const giftText = g => <span><b>{g.title}</b>{Number.isInteger(g.price_cents) ? ` · ${money(g.price_cents)}` : ''}{g.link && <> · <a href={g.link} target="_blank" rel="noopener noreferrer" aria-label={tr('occasions.linkNamed', { title: g.title })}>{tr('occasions.link')} <ExternalLink size={12} aria-hidden="true" /></a></>}</span>;

  function renderGifts({ occasion: o, date: next }) {
    const year = Number(next.slice(0, 4)), board = giftBoard(gifts.filter(g => g.occasion_id === o.id), year), limit = budgets.find(b => b.occasion_id === o.id), wears = sizesFor(sizes, o.name);
    return <div className="occasion-gifts" id={`gifts-${o.id}`}>
      <p className={limit && board.spentCents > limit.budget_cents ? 'occasion-over' : ''}>{limit ? tr(board.spentCents > limit.budget_cents ? 'occasions.spentOver' : 'occasions.spentOf', { spent: money(board.spentCents), budget: money(limit.budget_cents), over: money(board.spentCents - limit.budget_cents) })
        : board.spentCents ? tr('occasions.spent', { spent: money(board.spentCents) }) : tr('occasions.noBudget')}</p>
      {board.bought.length > 0 && <><h4>{tr('occasions.bought', { year })}</h4><ul>{board.bought.map(g => <li key={g.id}>{giftText(g)}
        {writable && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('occasions.backToIdeaNamed', { title: g.title })} title={tr('occasions.backToIdea')} onClick={() => markGift(g, null)}><Undo2 size={15} /></button>
          <button type="button" className="icon-button danger" aria-label={tr('occasions.giftDeleteNamed', { title: g.title })} title={tr('occasions.delete')} onClick={() => removeGift(g)}><Trash2 size={15} /></button></span>}</li>)}</ul></>}
      {sizeTexts && wears.length > 0 && <p>{tr('sizes.gift', { list: wears.map(r => `${tr('sizes.kind.' + r.kind).toLowerCase()} ${r.size}`).join(', ') })}</p>}
      <h4>{tr('occasions.ideas')}</h4>
      {board.ideas.length ? <ul>{board.ideas.map(g => <li key={g.id}>{giftText(g)}
        {writable && <span className="extra-buttons"><button type="button" className="btn btn-soft" aria-label={tr('occasions.markBoughtNamed', { title: g.title })} onClick={() => markGift(g, year)}><Check size={14} /> {tr('occasions.markBought')}</button>
          <button type="button" className="icon-button danger" aria-label={tr('occasions.giftDeleteNamed', { title: g.title })} title={tr('occasions.delete')} onClick={() => removeGift(g)}><Trash2 size={15} /></button></span>}</li>)}</ul> : <p className="muted">{tr('occasions.noIdeas')}</p>}
      {writable && <form className="extra-form" onSubmit={e => addGift(e, o, year)}>
        <Field label={tr('occasions.giftTitle')}><input required maxLength={OCCASION_LIMITS.title} value={gift.title} placeholder={tr('occasions.giftPlaceholder')} onChange={e => setGift(g => ({ ...g, title: e.target.value }))} /></Field>
        <div className="extra-row">
          <Field label={tr('occasions.price')}><DecimalInput decimals={2} min="0" value={gift.price} onChange={e => setGift(g => ({ ...g, price: e.target.value }))} /></Field>
          <Field label={tr('occasions.giftLink')}><input inputMode="url" maxLength={OCCASION_LIMITS.link} value={gift.link} placeholder={tr('occasions.linkPlaceholder')} onChange={e => setGift(g => ({ ...g, link: e.target.value }))} /></Field>
        </div>
        <div className="extra-buttons"><button className="btn btn-soft" value="idea" disabled={working}><Plus size={14} /> {tr('occasions.addIdea')}</button>
          <button className="btn btn-soft" value="bought" disabled={working}><Check size={14} /> {tr('occasions.addBought')}</button></div>
      </form>}
      {writable && <form className="extra-form occasion-budget" onSubmit={e => saveBudget(e, o)}>
        <Field label={tr('occasions.budget')}><DecimalInput decimals={2} min="0" value={budget} onChange={e => setBudget(e.target.value)} /></Field>
        <button className="btn btn-soft">{tr('occasions.saveBudget')}</button>
      </form>}
      {board.past.length > 0 && <details><summary>{tr('occasions.past', { count: board.past.length })}</summary><ul>{board.past.map(g => <li key={g.id}><span>{g.for_year}: {g.title}{Number.isInteger(g.price_cents) ? ` · ${money(g.price_cents)}` : ''}</span></li>)}</ul></details>}
    </div>;
  }

  const renderCard = x => {
    const o = x.occasion, Icon = ICONS[o.kind] || PartyPopper, hidden = aboutMe(o), count = gifts.filter(g => g.occasion_id === o.id).length;
    return <li key={o.id} className={`occasion-card${x.days === 0 ? ' occasion-today' : ''}`}>
      <div className="extra-item">
        <div><b><Icon size={16} aria-hidden="true" /> {o.name} <span className="extra-pill">{when(x.days)}</span></b>
          <small>{[tr('occasions.kind.' + o.kind), fullDay(x.date), yearsText(x)].filter(Boolean).join(' · ')}</small>
          {o.notes && <small>{o.notes}</small>}
          {(o.remind_days === null || o.remind_days === undefined) && <small>{tr('occasions.noReminder')}</small>}
          {hidden ? <small><EyeOff size={12} aria-hidden="true" /> {tr('occasions.hiddenFromYou')}</small> : o.about_user && <small><EyeOff size={12} aria-hidden="true" /> {tr('occasions.hiddenFrom', { name: memberLabel(o.about_user) })}</small>}
        </div>
        {writable && <div className="extra-buttons">
          <button className="icon-button" aria-label={tr('occasions.editAria', { name: o.name })} title={tr('occasions.edit')} onClick={() => edit(o)}><Pencil size={16} /></button>
          <button className="icon-button danger" aria-label={tr('occasions.deleteAria', { name: o.name })} title={tr('occasions.delete')} onClick={() => remove(o)}><Trash2 size={16} /></button>
        </div>}
      </div>
      {!hidden && <button type="button" className="btn btn-soft" aria-expanded={open === o.id} aria-controls={`gifts-${o.id}`} aria-label={tr('occasions.giftsAria', { count, name: o.name })} onClick={() => toggleGifts(o)}><Gift size={15} /> {tr('occasions.gifts', { count })}</button>}
      {open === o.id && !hidden && renderGifts(x)}
    </li>;
  };

  const editingMine = Boolean(form.id) && aboutMe(occasions.find(o => o.id === form.id) || {});
  return <div className="extra-main occasions">
    <div className="page-heading"><div><div className="eyebrow">{tr('occasions.eyebrow')}</div><h1>{tr('nav.occasions')}</h1><p>{tr('occasions.help')}</p></div></div>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('occasions.migration')}</p></div>}
    {demo && <div className="informative"><Info size={17} /><p>{tr('occasions.demo')}</p></div>}
    {!demo && !missing && !canWrite && <div className="informative"><Info size={17} /><p>{tr('occasions.readOnly')}</p></div>}
    {!missing && <div className="extra-layout">
      <section className="panel extra-panel">
        <h2><Cake size={19} /> {tr('occasions.soon')}</h2>
        {loading ? <p className="muted">{tr('general.loading')}</p> : !occasions.length ? <p className="muted">{tr('occasions.empty')}</p> : !soon.length ? <p className="muted">{tr('occasions.soonEmpty')}</p> : <ul className="occasion-list">{soon.map(renderCard)}</ul>}
        {later.length > 0 && <><h2>{tr('occasions.later')}</h2><ul className="occasion-list">{later.map(renderCard)}</ul></>}
      </section>
      <section className="panel extra-panel" id="occasion-form">
        <h2><Plus size={19} /> {tr(form.id ? 'occasions.editTitle' : 'occasions.add')}</h2>
        {!writable ? <p className="muted">{tr('occasions.readOnlyForm')}</p> : <form className="extra-form" onSubmit={save}>
          <Field label={tr('occasions.kindLabel')}><select value={form.kind} onChange={e => set({ kind: e.target.value })}>{OCCASION_KINDS.map(k => <option key={k} value={k}>{tr('occasions.kind.' + k)}</option>)}</select></Field>
          <Field label={tr(form.kind === 'anniversary' || form.kind === 'other' ? 'occasions.what' : 'occasions.who')}><input required maxLength={OCCASION_LIMITS.name} value={form.name} placeholder={tr('occasions.placeholder.' + form.kind)} onChange={e => set({ name: e.target.value })} /></Field>
          {saints.length > 0 && <div className="occasion-saints"><small>{tr('occasions.saints')}</small><div className="extra-buttons">{saints.map(d => <button type="button" key={`${d.month}-${d.day}`} className="btn btn-soft" aria-pressed={Number(form.month) === d.month && Number(form.day) === d.day} onClick={() => set({ month: String(d.month), day: String(d.day) })}>{dayMonth(d.month, d.day)}</button>)}</div></div>}
          <div className="extra-row">
            <Field label={tr('occasions.day')}><select required value={form.day} onChange={e => set({ day: e.target.value })}><option value="">—</option>{Array.from({ length: form.month ? daysInMonth(2028, Number(form.month)) : 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}</select></Field>
            <Field label={tr('occasions.month')}><select required value={form.month} onChange={e => set({ month: e.target.value, day: form.day && e.target.value && Number(form.day) > daysInMonth(2028, Number(e.target.value)) ? '' : form.day })}><option value="">—</option>{Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{monthName(i + 1)}</option>)}</select></Field>
            {form.kind !== 'name_day' && <Field label={tr(form.kind === 'birthday' ? 'occasions.birthYear' : 'occasions.sinceYear')}><input inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={form.since_year} onChange={e => set({ since_year: e.target.value })} /></Field>}
          </div>
          {Number(form.month) === 2 && Number(form.day) === 29 && <small className="muted">{tr('occasions.leap')}</small>}
          {homeId && members.length > 1 && <Field label={tr('occasions.about')}><select value={form.about_user} disabled={editingMine} onChange={e => set({ about_user: e.target.value })}><option value="">{tr('occasions.aboutNobody')}</option>{members.map(m => <option key={m.user_id} value={m.user_id}>{memberLabel(m.user_id)}</option>)}</select></Field>}
          {homeId && members.length > 1 && <small className="muted">{tr(editingMine ? 'occasions.aboutLocked' : 'occasions.aboutHelp')}</small>}
          <Field label={tr('occasions.remind')}><select value={form.remind_days} onChange={e => set({ remind_days: e.target.value })}><option value="">{tr('occasions.remindNone')}</option>
            {[...new Set([...OCCASION_REMIND.map(String), ...(form.remind_days ? [form.remind_days] : [])])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n === '0' ? tr('occasions.remindSameDay') : tr('occasions.remindDays', { count: Number(n) })}</option>)}</select></Field>
          <Field label={tr('occasions.notes')}><input maxLength={OCCASION_LIMITS.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
          <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr(form.id ? 'occasions.saveChanges' : 'occasions.save')}</button>
            {form.id && <button type="button" className="btn btn-soft" onClick={() => setForm(blank())}>{tr('occasions.cancel')}</button>}</div>
        </form>}
        {writable && suggestions.length > 0 && <div className="occasion-suggestions"><h3>{tr('occasions.suggestions')}</h3><p className="muted">{tr('occasions.suggestionsHelp')}</p>
          <ul>{suggestions.map(p => <li key={p.id}><span><b>{p.name}</b> · {dayMonth(p.month, p.day)} {p.since_year}</span>
            <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('occasions.addNamed', { name: p.name })} onClick={() => addSuggested(p)}><Plus size={14} /> {tr('occasions.addSuggested')}</button></li>)}</ul></div>}
      </section>
    </div>}
  </div>;
}

// I testi della sezione arrivano quando la si apre (lib/i18n-dicts/<lingua>.occasions.json).
export default withSection('occasions', OccasionsSection);
