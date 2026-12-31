'use client';
// Menu della settimana (scelta dell'utente del 24 dicembre 2026), sotto la lista della spesa: pasti per
// giorno e momento con gli ingredienti; i piatti già fatti si riusano con i loro ingredienti; la
// settimana prima si copia. Gli ingredienti dei pasti da oggi in poi si confrontano con la lista e con
// le Scorte: quelli da comprare si aggiungono alla lista solo dopo la conferma (lib/meals.mjs).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { UtensilsCrossed, CalendarClock, BriefcaseBusiness, House, ChevronLeft, ChevronRight, Plus, Pencil, Trash2, Copy, ShoppingBasket, X, Info } from 'lucide-react';
import { useLanguage, useSection, LoadProblem, withSection } from './LanguageProvider';
import { readFailed } from './read-state';
import { askConfirm } from './ConfirmDialog';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome, addDaysISO } from '../lib/dates.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { titleKey } from '../lib/stock.mjs';
import { foodForWeek } from '../lib/food.mjs';
import { useFamilyDay } from './use-family-day';
import { Stickies, StickyAction, hasStickies, useStickies } from './Stickies';
import { hasFamilyDay, tableOn } from '../lib/family-day.mjs';
import { MEAL_SLOTS, MEAL_LIMITS, weekStart, weekDays, mealsOfDay, shoppingNeeds, quantityText, copyWeek, recentDishes, normalizeMeal } from '../lib/meals.mjs';
import { numberFormat } from '../lib/formats.mjs';
import { recipeLink } from '../lib/recipes.mjs';

const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const blank = (day, slot = 'dinner') => ({ id: null, on_date: day, slot, title: '', ingredients: [{ name: '', qty: '' }], notes: '' });

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function MealPlanSection({ client, demo, user, homeId, canWrite, members = [], former = [], shopping = [], onShoppingChanged = () => {}, onNavigate = null, onNotify = () => {} }) {
  const { t: tr, date, locale } = useLanguage();
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), beginLoad = useLatestRequest();
  // Foglietti attaccati a un pasto (app/Stickies.jsx): «tira fuori il ragù dal freezer».
  const stickies = useStickies({ client, demo, user, homeId, canWrite, members, former, about: 'meal', onNotify });
  const today = todayRome();
  const [monday, setMonday] = useState(() => weekStart(todayRome()));
  const [meals, setMeals] = useState([]), [stock, setStock] = useState([]), [recipes, setRecipes] = useState([]);
  const [loading, setLoading] = useState(!demo), [missing, setMissing] = useState(null), [working, setWorking] = useState(false);
  const [form, setForm] = useState(null), [skip, setSkip] = useState({});
  const writable = demo || canWrite;
  const days = useMemo(() => weekDays(monday), [monday]);
  const day = iso => date(iso, { weekday: 'short', day: 'numeric', month: 'short' });
  const range = `${date(days[0], { day: 'numeric', month: 'short' })} – ${date(days[6], { day: 'numeric', month: 'short', year: 'numeric' })}`;

  // Pasti da 9 settimane prima a quella dopo: bastano per i piatti già fatti e per copiare la settimana prima.
  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id || !homeId) { setLoading(false); return; }
    setLoading(true);
    const [m, s, r] = await Promise.all([
      client.from('home_meals').select('*').eq('home_id', homeId).gte('on_date', addDaysISO(monday, -63)).lte('on_date', addDaysISO(monday, 13)).order('on_date').order('id').limit(1000),
      // Tutte le colonne: le scadenze ci sono dalla v84, prima il menu funziona senza.
      client.from('home_stock_items').select('*').eq('home_id', homeId).order('name').limit(500),
      // Il ricettario (dalla v136): le ricette si scelgono come i piatti già fatti.
      client.from('home_recipes').select('id,title,ingredients').eq('home_id', homeId).order('title').limit(1000),
    ]);
    if (!fresh()) return;
    setLoading(false);
    if (m.error) { if (MISSING_TABLE.has(m.error.code)) setMissing(true); else { setMissing(readFailed); notifyNow(friendlyError(m.error, trNow), { error: true }); } return; }
    setMissing(false); setMeals(m.data || []); setStock(s.error ? [] : s.data || []); setRecipes(r.error ? [] : r.data || []);
  }, [client, demo, homeId, user?.id, monday, beginLoad, notifyNow, trNow]);
  useEffect(() => { setMissing(null); load(); }, [load]);
  useEffect(() => { setForm(null); setSkip({}); }, [homeId]);

  // Chi manca a tavola per il turno, e se i figli sono qui o dall'altro genitore (giro 21).
  const family = useFamilyDay({ client, demo, userId: user?.id, homeId, from: days[0], to: days[6] }), table = useMemo(() => (hasFamilyDay(family) ? new Map(days.map(iso => [iso, tableOn(family, iso)])) : null), [family, days]);
  const weekMeals = useMemo(() => meals.filter(m => days.includes(m.on_date)), [meals, days]);
  const previousWeek = useMemo(() => meals.filter(m => weekDays(addDaysISO(monday, -7)).includes(m.on_date)), [meals, monday]);
  // Prima le ricette: hanno gli ingredienti giusti anche se l'ultima volta il piatto si era fatto diverso.
  const dishes = useMemo(() => { const own = recipes.map(r => ({ ...r, recipe_id: r.id })), names = new Set(own.map(r => titleKey(r.title))); return [...own, ...recentDishes(meals).filter(d => !names.has(titleKey(d.title)))]; }, [meals, recipes]);
  const openTitles = useMemo(() => shopping.filter(s => !s.checked).map(s => s.title), [shopping]);
  const needs = useMemo(() => shoppingNeeds(weekMeals.filter(m => m.on_date >= today), openTitles, stock), [weekMeals, today, openTitles, stock]);
  const toBuy = needs.filter(n => n.status === 'buy' && !skip[n.key]);
  // Alimenti delle Scorte che scadono in questa settimana, con il pasto che già li usa; le unità di misura
  // sono nel dizionario delle Scorte, scaricato solo se servono.
  const soon = useMemo(() => foodForWeek(stock, meals, monday, today), [stock, meals, monday, today]);
  const stockTexts = useSection(soon.length ? 'stock' : null);
  const soonAmount = entry => (stockTexts ? `${numberFormat(locale, { maximumFractionDigits: 2 }).format(entry.qty)} ${tr((entry.qty === 1 ? 'stock.unitOne.' : 'stock.unit.') + entry.item.unit)}` : '');
  const openForm = value => setForm({ ...value, at: value.on_date });
  function cookWith(entry) {
    openForm({ ...blank(entry.day, mealsOfDay(weekMeals, entry.day).some(m => m.slot === 'dinner') ? 'lunch' : 'dinner'),
      ingredients: [{ name: entry.item.name, qty: soonAmount(entry).slice(0, MEAL_LIMITS.qty) }, { name: '', qty: '' }] });
  }
  const ingredientsText = meal => (meal.ingredients || []).map(i => (i.qty ? `${i.name} (${i.qty})` : i.name)).join(', ');

  function setTitle(title) {
    setForm(f => {
      const empty = !f.ingredients.some(i => i.name.trim());
      const same = dishes.find(d => titleKey(d.title) === titleKey(title)), known = empty && same;
      return { ...f, title, recipe_id: same?.recipe_id || null, ...(known && known.ingredients?.length ? { ingredients: known.ingredients.map(i => ({ name: i.name, qty: i.qty || '' })) } : {}) };
    });
  }
  const setIngredient = (i, patch) => setForm(f => ({ ...f, ingredients: f.ingredients.map((x, n) => (n === i ? { ...x, ...patch } : x)) }));

  async function save(event) {
    event.preventDefault();
    if (!writable || !form) return;
    const result = normalizeMeal(form);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (form.recipe_id || form.id && meals.find(m => m.id === form.id)?.recipe_id) result.value.recipe_id = form.recipe_id || null;
    setWorking(true);
    try {
      if (form.id) {
        if (!demo) {
          const { error } = await client.from('home_meals').update(result.value).eq('id', form.id);
          if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
        }
        setMeals(list => list.map(m => (m.id === form.id ? { ...m, ...result.value } : m)));
        onNotify(tr('meals.updated', { title: result.value.title }));
      } else {
        let row;
        if (demo) row = { ...result.value, id: uid(), home_id: homeId, created_at: new Date().toISOString() };
        else {
          const { data, error } = await client.from('home_meals').insert({ ...result.value, user_id: user.id, home_id: homeId }).select('*').single();
          if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
          row = data;
        }
        setMeals(list => [...list, row]);
        onNotify(tr('meals.saved', { title: row.title, day: day(row.on_date) }));
      }
      setForm(null);
    } finally { setWorking(false); }
  }

  async function remove(meal) {
    if (!writable || !(await askConfirm(tr('meals.deleteConfirm', { title: meal.title, day: day(meal.on_date) }), { danger: true, confirmLabel: tr('meals.delete') }))) return;
    if (!demo) {
      const { error } = await client.from('home_meals').delete().eq('id', meal.id);
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
    }
    setMeals(list => list.filter(m => m.id !== meal.id));
    await notifyDeleted({ client, demo, table: 'home_meals', id: meal.id, title: meal.title, message: tr('meals.deleted', { title: meal.title }), tr, onNotify, reload: load,
      restore: () => setMeals(list => [...list, meal]) });
  }

  async function copyPrevious() {
    const rows = copyWeek(previousWeek, addDaysISO(monday, -7), monday);
    if (!writable || !rows.length || !(await askConfirm(tr('meals.copyConfirm', { count: rows.length }), { confirmLabel: tr('meals.copy') }))) return;
    setWorking(true);
    try {
      let made;
      if (demo) made = rows.map(r => ({ ...r, id: uid(), home_id: homeId }));
      else {
        const { data, error } = await client.from('home_meals').insert(rows.map(r => ({ ...r, user_id: user.id, home_id: homeId }))).select('*');
        if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
        made = data || [];
      }
      setMeals(list => [...list, ...made]);
      onNotify(tr('meals.copied', { count: made.length }));
    } finally { setWorking(false); }
  }

  // Ingredienti da comprare → lista della spesa, dopo la conferma (mai in automatico).
  async function addToList() {
    if (!writable || !toBuy.length) return;
    const names = toBuy.map(n => n.name).join(', ');
    if (!(await askConfirm(tr('meals.addConfirm', { count: toBuy.length, names }), { confirmLabel: tr('meals.addConfirmButton') }))) return;
    if (demo) { onNotify(tr('meals.added', { count: toBuy.length })); return; }
    setWorking(true);
    try {
      const { error } = await client.from('home_shopping').insert(toBuy.map(n => ({ home_id: homeId, title: n.name, quantity: quantityText(n.qtys) })));
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
      onNotify(tr('meals.added', { count: toBuy.length }));
      onShoppingChanged();
    } finally { setWorking(false); }
  }

  const statusText = n => (n.status === 'list' ? tr('meals.status.list') : n.status === 'stock' ? tr('meals.status.stock') : n.low ? tr('meals.status.low') : tr('meals.status.buy'));

  // Il modulo resta nel giorno in cui si è aperto (form.at) finché non si salva o si annulla: seguiva il campo della data,
  // e mentre la si scriveva da tastiera spariva con tutto quello che c'era dentro (audit del 25 dicembre 2026).
  const mealForm = form && <form className="extra-form meal-form" onSubmit={save}>
    <h3>{tr(form.id ? 'meals.editTitle' : 'meals.newTitle', { day: day(form.on_date || form.at) })}</h3>
    <div className="extra-row">
      <Field label={tr('meals.slotLabel')}><select value={form.slot} onChange={e => setForm(f => ({ ...f, slot: e.target.value }))}>{MEAL_SLOTS.map(s => <option key={s} value={s}>{tr('meals.slot.' + s)}</option>)}</select></Field>
      <Field label={tr('meals.day')}><input type="date" required value={form.on_date} onChange={e => setForm(f => ({ ...f, on_date: e.target.value }))} /></Field>
    </div>
    <Field label={tr('meals.dish')}><input required minLength={2} maxLength={MEAL_LIMITS.title} list="meal-dishes" value={form.title} placeholder={tr('meals.dishPlaceholder')} onChange={e => setTitle(e.target.value)} /></Field>
    <datalist id="meal-dishes">{dishes.map(d => <option key={d.id} value={d.title} />)}</datalist>
    <fieldset className="meal-ingredients"><legend>{tr('meals.ingredients')}</legend>
      {form.ingredients.map((item, i) => <div key={i} className="meal-ingredient">
        <Field label={tr('meals.ingredientName', { number: i + 1 })}><input maxLength={MEAL_LIMITS.name} value={item.name} onChange={e => setIngredient(i, { name: e.target.value })} /></Field>
        <Field label={tr('meals.ingredientQty', { number: i + 1 })}><input maxLength={MEAL_LIMITS.qty} value={item.qty} placeholder={tr('meals.qtyPlaceholder')} onChange={e => setIngredient(i, { qty: e.target.value })} /></Field>
        {form.ingredients.length > 1 && <button type="button" className="icon-button danger" aria-label={tr('meals.removeIngredient', { number: i + 1 })} title={tr('meals.removeIngredient', { number: i + 1 })} onClick={() => setForm(f => ({ ...f, ingredients: f.ingredients.filter((_, n) => n !== i) }))}><X size={15} /></button>}
      </div>)}
      {form.ingredients.length < MEAL_LIMITS.ingredients && <button type="button" className="btn btn-soft" onClick={() => setForm(f => ({ ...f, ingredients: [...f.ingredients, { name: '', qty: '' }] }))}><Plus size={14} /> {tr('meals.addIngredient')}</button>}
      <small className="muted">{tr('meals.ingredientsHelp')}</small>
    </fieldset>
    <Field label={tr('meals.notes')}><input maxLength={MEAL_LIMITS.notes} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} /></Field>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr(form.id ? 'meals.saveChanges' : 'meals.save')}</button>
      <button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('meals.cancel')}</button></div>
  </form>;

  return <section className="panel hub-panel meal-plan">
    <h2><UtensilsCrossed size={19} /> {tr('meals.title')}</h2>
    <p className="muted">{tr('meals.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('meals.migration')}</p></div>}
    {!missing && <>
      <div className="meal-week">
        <button type="button" className="icon-button" aria-label={tr('meals.previousWeek')} title={tr('meals.previousWeek')} onClick={() => setMonday(m => addDaysISO(m, -7))}><ChevronLeft size={18} /></button>
        <b aria-live="polite">{tr('meals.week', { range })}</b>
        <button type="button" className="icon-button" aria-label={tr('meals.nextWeek')} title={tr('meals.nextWeek')} onClick={() => setMonday(m => addDaysISO(m, 7))}><ChevronRight size={18} /></button>
        {monday !== weekStart(today) && <button type="button" className="btn btn-soft" onClick={() => setMonday(weekStart(today))}>{tr('meals.thisWeek')}</button>}
      </div>
      {loading ? <p className="muted">{tr('general.loading')}</p> : <>
        {writable && !weekMeals.length && previousWeek.length > 0 && <button type="button" className="btn btn-soft" disabled={working} onClick={copyPrevious}><Copy size={15} /> {tr('meals.copyPrevious', { count: previousWeek.length })}</button>}
        {soon.length > 0 && <div className="meal-soon">
          <h3><CalendarClock size={16} /> {tr('meals.soonTitle')}</h3>
          <ul>{soon.map(entry => <li key={entry.item.id}>
            <span><b>{entry.item.name}</b>{stockTexts ? ` · ${soonAmount(entry)}` : ''} <small>{tr('meals.soonBy', { day: day(entry.on) })}{entry.meal ? ' · ' + tr('meals.soonPlanned', { title: entry.meal.title, day: day(entry.meal.on_date) }) : ''}</small></span>
            {writable && !entry.meal && <button type="button" className="btn btn-soft" aria-label={tr('meals.soonUseAria', { name: entry.item.name, day: day(entry.day) })} onClick={() => cookWith(entry)}><Plus size={14} /> {tr('meals.soonUse')}</button>}
          </li>)}</ul>
        </div>}
        <ol className="meal-days">{days.map(iso => {
          const list = mealsOfDay(weekMeals, iso), who = table?.get(iso);
          return <li key={iso} className={iso === today ? 'meal-today' : ''}>
            <div className="meal-day-head"><b>{day(iso)}{iso === today ? ` · ${tr('meals.today')}` : ''}</b>
              {writable && <button type="button" className="btn btn-soft" aria-label={tr('meals.addAria', { day: day(iso) })} onClick={() => openForm(blank(iso, list.some(m => m.slot === 'dinner') ? 'lunch' : 'dinner'))}><Plus size={14} /> {tr('meals.add')}</button>}</div>
            {who && (who.lunch.length > 0 || who.dinner.length > 0 || who.here.length > 0 || who.away.length > 0) && <ul className="meal-table">{who.lunch.length > 0 && <li><BriefcaseBusiness size={13} aria-hidden="true" /> {tr('meals.awayLunch', { names: who.lunch.join(', ') })}</li>}{who.dinner.length > 0 && <li><BriefcaseBusiness size={13} aria-hidden="true" /> {tr('meals.awayDinner', { names: who.dinner.join(', ') })}</li>}{who.here.length > 0 && <li><House size={13} aria-hidden="true" /> {tr('meals.kidsHere', { names: who.here.join(', ') })}</li>}{who.away.length > 0 && <li><House size={13} aria-hidden="true" /> {tr('meals.kidsAway', { names: who.away.join(', ') })}</li>}</ul>}
            {!list.length ? <small className="muted">{tr('meals.dayEmpty')}</small> : <ul>{list.map(meal => <li key={meal.id}>
              <div><span className="meal-slot">{tr('meals.slot.' + meal.slot)}</span> <b>{meal.title}</b>
                {meal.ingredients?.length > 0 && <small>{ingredientsText(meal)}</small>}
                {meal.notes && <small>{meal.notes}</small>}
                {meal.recipe_id && onNavigate && recipes.some(r => r.id === meal.recipe_id) && <button type="button" className="text-link meal-recipe" aria-label={`${tr('meals.openRecipe')}: ${meal.title}`} onClick={() => { recipeLink.id = meal.recipe_id; onNavigate('recipes'); }}>{tr('meals.openRecipe')}</button>}
                {hasStickies(stickies, { about: 'meal', id: meal.id }) && <Stickies stickies={stickies} about="meal" id={meal.id} label={meal.title} name={meal.title} button={false} />}</div>
              {writable && <span className="extra-buttons">
                <StickyAction stickies={stickies} about="meal" id={meal.id} name={`${meal.title}, ${day(meal.on_date)}`} className="icon-button" />
                <button type="button" className="icon-button" aria-label={tr('meals.editAria', { title: meal.title, day: day(meal.on_date) })} title={tr('meals.edit')} onClick={() => openForm({ ...meal, ingredients: [...(meal.ingredients || []).map(i => ({ name: i.name, qty: i.qty || '' })), { name: '', qty: '' }] })}><Pencil size={15} /></button>
                <button type="button" className="icon-button danger" aria-label={tr('meals.deleteAria', { title: meal.title, day: day(meal.on_date) })} title={tr('meals.delete')} onClick={() => remove(meal)}><Trash2 size={15} /></button>
              </span>}
            </li>)}</ul>}
            {form && form.at === iso && mealForm}
          </li>;
        })}</ol>
        {form && !days.includes(form.at) && <><p className="muted">{tr('meals.formOtherWeek')}</p>{mealForm}</>}
        <div className="meal-shopping">
          <h3><ShoppingBasket size={16} /> {tr('meals.shoppingTitle')}</h3>
          {!needs.length ? <p className="muted">{tr('meals.shoppingEmpty')}</p> : <>
            <ul>{needs.map(n => <li key={n.key} className={`meal-need meal-need-${n.status}`}>
              {n.status === 'buy' && writable ? <label className="extra-toggle"><input type="checkbox" checked={!skip[n.key]} onChange={e => setSkip(s => ({ ...s, [n.key]: !e.target.checked }))} />
                <span><b>{n.name}</b>{n.qtys.length ? ` · ${quantityText(n.qtys)}` : ''} <small>{statusText(n)} · {n.dishes.join(', ')}</small></span></label>
                : <span><b>{n.name}</b>{n.qtys.length ? ` · ${quantityText(n.qtys)}` : ''} <small>{statusText(n)} · {n.dishes.join(', ')}</small></span>}
            </li>)}</ul>
            {writable && <button type="button" className="btn btn-primary" disabled={working || !toBuy.length} onClick={addToList}><ShoppingBasket size={15} /> {tr('meals.addToList', { count: toBuy.length })}</button>}
            <small className="muted">{tr('meals.shoppingHelp')}</small>
          </>}
        </div>
      </>}
    </>}
  </section>;
}

// I testi arrivano quando si apre la lista della spesa (lib/i18n-dicts/<lingua>.meals.json).
export default withSection('meals', MealPlanSection);
