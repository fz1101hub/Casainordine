'use client';
// Paghetta dei figli (scelta dell'utente del 24 dicembre 2026, giro 12), in «Risparmi e paghetta»: un
// salvadanaio per ogni figlio, anche senza account. La paghetta arriva da sola nel suo giorno
// (v89_allowance_credit, qui e nel lavoro giornaliero); le faccende dei turni che valgono qualcosa la
// aggiungono con «Fatto» (v80_chore_done). Obiettivi con i soldi messi da parte, movimenti con «Annulla».
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PiggyBank, Plus, Minus, Target, Pencil, Trash2, Info, PartyPopper, RotateCcw, ArrowDownToLine, ArrowUpFromLine } from 'lucide-react';
import { useLanguage, useSection, LoadProblem } from './LanguageProvider';
import { readFailed } from './read-state';
import { askConfirm } from './ConfirmDialog';
import DecimalInput from './DecimalInput';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { ALLOWANCE_LIMITS, allowanceSummary, nextAllowanceDay, normalizeAllowance, normalizeEntry, normalizeGoal } from '../lib/allowance.mjs';

const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const blank = () => ({ id: null, name: '', child_user: '', amount: '', every: 'week', day: 6, paused: false, notes: '' });
const shortName = email => String(email || '').split('@')[0].slice(0, ALLOWANCE_LIMITS.name);
const inEuro = cents => (cents ? (Number(cents) / 100).toFixed(2) : '');

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function AllowanceSection({ client, demo, user, homeId, canWrite, members = [], onNotify = () => {} }) {
  const { t: tr, date, money, locale } = useLanguage();
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), beginLoad = useLatestRequest();
  const [children, setChildren] = useState([]), [entries, setEntries] = useState([]), [goals, setGoals] = useState([]);
  const [loading, setLoading] = useState(!demo), [missing, setMissing] = useState(null), [working, setWorking] = useState(false);
  const [form, setForm] = useState(null), [move, setMove] = useState(null), [goalForm, setGoalForm] = useState(null), [full, setFull] = useState({});
  const today = todayRome(), writable = demo || canWrite;
  const euro = cents => money(Number(cents) / 100);
  const day = iso => (iso ? date(iso, { weekday: 'short', day: 'numeric', month: 'short' }) : '—');
  const weekday = useCallback(n => new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 11, 20 + n))), [locale]);

  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id) { setLoading(false); return; }
    setLoading(true);
    // Prima si segnano le paghette arrivate; chi legge soltanto non può, e le vede dopo il giro del mattino.
    if (canWrite) await client.rpc('v89_allowance_credit', { p_home: homeId || null });
    const scope = query => (homeId ? query.eq('home_id', homeId) : query.eq('user_id', user.id).is('home_id', null));
    const list = await scope(client.from('home_allowances').select('*')).order('name').order('id').limit(ALLOWANCE_LIMITS.children + 5);
    if (!fresh()) return;
    if (list.error) {
      setLoading(false);
      if (MISSING_TABLE.has(list.error.code)) setMissing(true); else { setMissing(readFailed); notifyNow(friendlyError(list.error, trNow), { error: true }); }
      return;
    }
    const ids = (list.data || []).map(a => a.id);
    const read = table => selectIn((part, count) => client.from(table).select('*', count ? { count: 'exact' } : undefined).in('allowance_id', part).order('allowance_id').order('id'), ids);
    const [moves, targets] = await Promise.all([read('home_allowance_entries'), read('home_allowance_goals')]);
    if (!fresh()) return;
    setLoading(false);
    // Senza tutti i movimenti il saldo sarebbe sbagliato: meglio dirlo che mostrarne uno a metà.
    if (moves.error || targets.error) { notifyNow(friendlyError(moves.error || targets.error, trNow), { error: true }); return; }
    setMissing(false); setChildren(list.data || []); setEntries(moves.data || []); setGoals(targets.data || []);
  }, [client, demo, homeId, user?.id, canWrite, beginLoad, notifyNow, trNow]);
  useEffect(() => { setMissing(null); setChildren([]); setEntries([]); setGoals([]); setForm(null); setMove(null); setGoalForm(null); setFull({}); load(); }, [load]);

  const cards = useMemo(() => [...children].sort((a, b) => a.name.localeCompare(b.name)).map(child => ({ child, sum: allowanceSummary(child, entries, goals, today) })), [children, entries, goals, today]);
  const failed = error => { if (error) onNotify(friendlyError(error, tr), { error: true }); return Boolean(error); };

  async function save(event) {
    event.preventDefault();
    if (!writable || !form) return;
    const current = form.id ? children.find(c => c.id === form.id) : null;
    const result = normalizeAllowance(form, { today, members, homeId, others: children, current });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && children.length >= ALLOWANCE_LIMITS.children) { onNotify(tr('allowance.error.limit'), { error: true }); return; }
    setWorking(true);
    try {
      if (demo) {
        // Come fa il database: se oggi è il giorno scelto la paghetta arriva subito e la prossima è la volta dopo.
        const child = { ...current, ...result.value, id: form.id || uid(), home_id: homeId || null };
        if (child.next_on && child.next_on <= today) {
          setEntries(list => [...list, { id: uid(), allowance_id: child.id, kind: 'allowance', amount_cents: child.amount_cents, on_date: today, note: '', goal_id: null }]);
          child.next_on = nextAllowanceDay(child.every, child.day, today);
        }
        setChildren(list => (form.id ? list.map(c => (c.id === form.id ? child : c)) : [...list, child]));
      } else {
        const { error } = form.id ? await client.from('home_allowances').update(result.value).eq('id', form.id)
          : await client.from('home_allowances').insert({ ...result.value, user_id: user.id, home_id: homeId || null });
        if (failed(error)) return;
        // Se oggi è il giorno scelto, la paghetta di oggi arriva subito.
        await load();
      }
      onNotify(tr(form.id ? 'allowance.updated' : 'allowance.saved', { name: result.value.name }));
      setForm(null);
    } finally { setWorking(false); }
  }

  async function remove(child, sum) {
    if (!writable || !(await askConfirm(tr('allowance.deleteConfirm', { name: child.name, amount: euro(sum.balance + sum.saved) }), { danger: true, confirmLabel: tr('allowance.delete') }))) return;
    if (!demo && failed((await client.from('home_allowances').delete().eq('id', child.id)).error)) return;
    const mine = { entries: entries.filter(e => e.allowance_id === child.id), goals: goals.filter(g => g.allowance_id === child.id) };
    setChildren(list => list.filter(c => c.id !== child.id)); setEntries(list => list.filter(e => e.allowance_id !== child.id)); setGoals(list => list.filter(g => g.allowance_id !== child.id));
    await notifyDeleted({ client, demo, table: 'home_allowances', id: child.id, title: child.name, message: tr('allowance.deleted', { name: child.name }), tr, onNotify, reload: load,
      restore: () => { setChildren(list => [...list, child]); setEntries(list => [...list, ...mine.entries]); setGoals(list => [...list, ...mine.goals]); } });
  }

  // Movimenti: altri soldi, una spesa, soldi messi da parte o ripresi da un obiettivo.
  const openMove = (child, kind, goal = null) => { setGoalForm(null); setMove(m => (m && m.child === child.id && m.kind === kind && m.goal_id === (goal?.id || null) ? null : { child: child.id, kind, goal_id: goal?.id || null, amount: '', on_date: today, note: '' })); };
  async function saveMove(event, child, sum) {
    event.preventDefault();
    const result = normalizeEntry(move, { today });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    const value = result.value, goal = goals.find(g => g.id === value.goal_id), after = sum.balance + value.amount_cents;
    if (move.kind === 'take' && value.amount_cents > (sum.open.find(g => g.id === value.goal_id)?.saved_cents || 0)) { onNotify(tr('allowance.error.goalEmpty', { title: goal?.title || '' }), { error: true }); return; }
    // Si può anticipare qualcosa, ma non per sbaglio; da parte si mettono solo soldi che ci sono.
    if (move.kind === 'save' && after < 0) { onNotify(tr('allowance.error.notEnough', { name: child.name, amount: euro(sum.balance) }), { error: true }); return; }
    if (after < 0 && value.amount_cents < 0 && !(await askConfirm(tr('allowance.overdraft', { name: child.name, amount: euro(after) }), { confirmLabel: tr('allowance.saveAnyway') }))) return;
    setWorking(true);
    try {
      let row = { ...value, id: uid(), allowance_id: child.id, created_at: new Date().toISOString() };
      if (!demo) {
        const { data, error } = await client.from('home_allowance_entries').insert({ ...value, allowance_id: child.id }).select('*').single();
        if (failed(error)) return;
        row = data;
      }
      setEntries(list => [...list, row]); setMove(null);
      onNotify(tr('allowance.move.' + move.kind + 'Done', { name: child.name, amount: euro(Math.abs(value.amount_cents)), title: goal?.title || '' }));
    } finally { setWorking(false); }
  }
  async function removeEntry(entry, child) {
    if (!writable || !(await askConfirm(tr('allowance.entryDeleteConfirm', { what: entryTitle(entry), amount: euro(entry.amount_cents) }), { danger: true, confirmLabel: tr('allowance.delete') }))) return;
    if (!demo && failed((await client.from('home_allowance_entries').delete().eq('id', entry.id)).error)) return;
    setEntries(list => list.filter(e => e.id !== entry.id));
    await notifyDeleted({ client, demo, table: 'home_allowance_entries', id: entry.id, title: entryTitle(entry), message: tr('allowance.entryDeleted', { name: child.name }), tr, onNotify, reload: load,
      restore: () => { setEntries(list => [...list, entry]); } });
  }

  // Obiettivi.
  async function saveGoal(event, child) {
    event.preventDefault();
    const result = normalizeGoal(goalForm);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!goalForm.id && goals.filter(g => g.allowance_id === child.id).length >= ALLOWANCE_LIMITS.goals) { onNotify(tr('allowance.error.goalLimit'), { error: true }); return; }
    setWorking(true);
    try {
      if (goalForm.id) {
        if (!demo && failed((await client.from('home_allowance_goals').update(result.value).eq('id', goalForm.id)).error)) return;
        setGoals(list => list.map(g => (g.id === goalForm.id ? { ...g, ...result.value } : g)));
      } else {
        let row = { ...result.value, id: uid(), allowance_id: child.id, done_on: null };
        if (!demo) {
          const { data, error } = await client.from('home_allowance_goals').insert({ ...result.value, allowance_id: child.id }).select('*').single();
          if (failed(error)) return;
          row = data;
        }
        setGoals(list => [...list, row]);
      }
      onNotify(tr(goalForm.id ? 'allowance.goalUpdated' : 'allowance.goalSaved', { title: result.value.title }));
      setGoalForm(null);
    } finally { setWorking(false); }
  }
  // «Comprato»: i soldi messi da parte sono spesi e l'obiettivo passa tra quelli raggiunti; si può riaprire.
  async function finishGoal(goal, on) {
    if (on && goal.missing_cents > 0 && !(await askConfirm(tr('allowance.boughtEarly', { title: goal.title, amount: euro(goal.missing_cents) }), { confirmLabel: tr('allowance.bought') }))) return;
    if (!demo && failed((await client.from('home_allowance_goals').update({ done_on: on }).eq('id', goal.id)).error)) return;
    setGoals(list => list.map(g => (g.id === goal.id ? { ...g, done_on: on } : g)));
    onNotify(tr(on ? 'allowance.boughtDone' : 'allowance.reopened', { title: goal.title }));
  }
  async function removeGoal(goal) {
    if (!(await askConfirm(tr(goal.saved_cents > 0 ? 'allowance.goalDeleteConfirmSaved' : 'allowance.goalDeleteConfirm', { title: goal.title, amount: euro(goal.saved_cents) }), { danger: true, confirmLabel: tr('allowance.delete') }))) return;
    if (!demo && failed((await client.from('home_allowance_goals').delete().eq('id', goal.id)).error)) return;
    const row = goals.find(g => g.id === goal.id), mine = entries.filter(e => e.goal_id === goal.id);
    setGoals(list => list.filter(g => g.id !== goal.id)); setEntries(list => list.filter(e => e.goal_id !== goal.id));
    await notifyDeleted({ client, demo, table: 'home_allowance_goals', id: goal.id, title: goal.title, message: tr('allowance.goalDeleted', { title: goal.title }), tr, onNotify, reload: load,
      restore: () => { setGoals(list => [...list, row]); setEntries(list => [...list, ...mine]); } });
  }

  const goalTitle = id => goals.find(g => g.id === id)?.title || '';
  const entryTitle = e => (e.kind === 'goal' ? tr(e.amount_cents < 0 ? 'allowance.entry.saved' : 'allowance.entry.taken', { title: goalTitle(e.goal_id) }) : e.note && e.kind !== 'allowance' ? e.note : tr('allowance.entry.' + e.kind));
  const schedule = child => (!child.amount_cents ? tr('allowance.onlyChores') : child.paused ? tr('allowance.paused', { amount: euro(child.amount_cents) })
    : child.every === 'week' ? tr('allowance.everyWeek', { amount: euro(child.amount_cents), day: weekday(Number(child.day)) }) : tr('allowance.everyMonth', { amount: euro(child.amount_cents), day: child.day }));
  const edit = child => { setMove(null); setGoalForm(null); setForm({ id: child.id, name: child.name, child_user: child.child_user || '', amount: inEuro(child.amount_cents), every: child.every, day: Number(child.day), paused: Boolean(child.paused), notes: child.notes || '' }); };
  const set = patch => setForm(f => ({ ...f, ...patch }));

  const moveForm = (child, sum) => <form className="extra-form allowance-inline" onSubmit={e => saveMove(e, child, sum)}>
    <h4>{tr('allowance.move.' + move.kind, { name: child.name, title: goalTitle(move.goal_id) })}</h4>
    <div className="extra-row">
      <Field label={tr('allowance.amount')}><DecimalInput required min="0.01" max={ALLOWANCE_LIMITS.maxEntryCents / 100} value={move.amount} onChange={e => setMove(m => ({ ...m, amount: e.target.value }))} /></Field>
      <Field label={tr('allowance.date')}><input type="date" required max={today} value={move.on_date} onChange={e => setMove(m => ({ ...m, on_date: e.target.value }))} /></Field>
    </div>
    {(move.kind === 'extra' || move.kind === 'spend') && <Field label={tr('allowance.note')}><input maxLength={ALLOWANCE_LIMITS.note} value={move.note} placeholder={tr('allowance.notePlaceholder.' + move.kind)} onChange={e => setMove(m => ({ ...m, note: e.target.value }))} /></Field>}
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('allowance.save')}</button><button type="button" className="btn btn-soft" onClick={() => setMove(null)}>{tr('allowance.cancel')}</button></div>
  </form>;
  const goalFields = child => <form className="extra-form allowance-inline" onSubmit={e => saveGoal(e, child)}>
    <h4>{tr(goalForm.id ? 'allowance.goalEdit' : 'allowance.goalAdd')}</h4>
    <div className="extra-row">
      <Field label={tr('allowance.goalTitle')}><input required minLength={2} maxLength={ALLOWANCE_LIMITS.title} value={goalForm.title} placeholder={tr('allowance.goalPlaceholder')} onChange={e => setGoalForm(f => ({ ...f, title: e.target.value }))} /></Field>
      <Field label={tr('allowance.goalTarget')}><DecimalInput required min="0.01" max={ALLOWANCE_LIMITS.maxEntryCents / 100} value={goalForm.target} onChange={e => setGoalForm(f => ({ ...f, target: e.target.value }))} /></Field>
    </div>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('allowance.save')}</button><button type="button" className="btn btn-soft" onClick={() => setGoalForm(null)}>{tr('allowance.cancel')}</button></div>
  </form>;

  return <section className="panel extra-panel allowance">
    <h2><PiggyBank size={19} /> {tr('allowance.title')}</h2>
    <p className="muted">{tr('allowance.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('allowance.migration')}</p></div>}
    {!missing && <>
      {loading ? <p className="muted">{tr('general.loading')}</p> : !cards.length ? !form && <p className="muted">{tr('allowance.empty')}</p> :
      <ul className="allowance-list">{cards.map(({ child, sum }) => <li key={child.id} className="allowance-card">
        <div className="allowance-head">
          <div><h3>{child.name}</h3>
            <small>{schedule(child)}</small>
            {child.next_on && <small>{tr('allowance.next', { date: day(child.next_on) })}</small>}
            {sum.chores > 0 && <small>{tr('allowance.choresMonth', { amount: euro(sum.chores) })}</small>}
            {child.notes && <small>{child.notes}</small>}</div>
          <p className="allowance-balance"><span>{tr('allowance.balance')}</span><strong className={sum.balance < 0 ? 'allowance-minus' : ''}>{euro(sum.balance)}</strong>
            {sum.saved > 0 && <small>{tr('allowance.setAside', { amount: euro(sum.saved) })}</small>}</p>
        </div>
        {writable && <div className="extra-buttons">
          <button type="button" className="btn btn-soft" aria-label={tr('allowance.addNamed', { name: child.name })} onClick={() => openMove(child, 'extra')}><Plus size={15} /> {tr('allowance.add')}</button>
          <button type="button" className="btn btn-soft" aria-label={tr('allowance.spentNamed', { name: child.name })} onClick={() => openMove(child, 'spend')}><Minus size={15} /> {tr('allowance.spent')}</button>
          <button type="button" className="btn btn-soft" aria-label={tr('allowance.goalAddNamed', { name: child.name })} onClick={() => { setMove(null); setGoalForm({ id: null, child: child.id, title: '', target: '' }); }}><Target size={15} /> {tr('allowance.goalAdd')}</button>
          <button type="button" className="icon-button" aria-label={tr('allowance.editNamed', { name: child.name })} title={tr('allowance.edit')} onClick={() => edit(child)}><Pencil size={16} /></button>
          <button type="button" className="icon-button danger" aria-label={tr('allowance.deleteNamed', { name: child.name })} title={tr('allowance.delete')} onClick={() => remove(child, sum)}><Trash2 size={16} /></button>
        </div>}
        {move?.child === child.id && !move.goal_id && moveForm(child, sum)}
        {goalForm?.child === child.id && goalFields(child)}
        {sum.open.length > 0 && <div className="allowance-goals"><h4>{tr('allowance.goals')}</h4><ul>{sum.open.map(goal => <li key={goal.id}>
          <div className="allowance-goal"><b>{goal.title}</b><span>{tr('allowance.goalProgress', { saved: euro(goal.saved_cents), target: euro(goal.target_cents), percent: goal.percent })}</span></div>
          <progress max="100" value={goal.percent} aria-label={tr('allowance.goalAria', { title: goal.title, percent: goal.percent })} />
          {writable && <div className="extra-buttons">
            <button type="button" className="btn btn-soft" aria-label={tr('allowance.saveForNamed', { title: goal.title })} onClick={() => openMove(child, 'save', goal)}><ArrowDownToLine size={15} /> {tr('allowance.saveFor')}</button>
            {goal.saved_cents > 0 && <button type="button" className="btn btn-soft" aria-label={tr('allowance.takeBackNamed', { title: goal.title })} onClick={() => openMove(child, 'take', goal)}><ArrowUpFromLine size={15} /> {tr('allowance.takeBack')}</button>}
            {goal.saved_cents > 0 && <button type="button" className="btn btn-soft" aria-label={tr('allowance.boughtNamed', { title: goal.title })} onClick={() => finishGoal(goal, today)}><PartyPopper size={15} /> {tr('allowance.bought')}</button>}
            <button type="button" className="icon-button" aria-label={tr('allowance.goalEditNamed', { title: goal.title })} title={tr('allowance.edit')} onClick={() => { setMove(null); setGoalForm({ id: goal.id, child: child.id, title: goal.title, target: inEuro(goal.target_cents) }); }}><Pencil size={15} /></button>
            <button type="button" className="icon-button danger" aria-label={tr('allowance.goalDeleteNamed', { title: goal.title })} title={tr('allowance.delete')} onClick={() => removeGoal(goal)}><Trash2 size={15} /></button>
          </div>}
          {move?.child === child.id && move.goal_id === goal.id && moveForm(child, sum)}
        </li>)}</ul></div>}
        {sum.done.length > 0 && <details className="allowance-done"><summary>{tr('allowance.goalsDone', { count: sum.done.length })}</summary><ul>{sum.done.map(goal => <li key={goal.id}>
          <span>{tr('allowance.goalDoneOn', { title: goal.title, amount: euro(goal.saved_cents), date: day(goal.done_on) })}</span>
          {writable && <button type="button" className="icon-button" aria-label={tr('allowance.reopenNamed', { title: goal.title })} title={tr('allowance.reopen')} onClick={() => finishGoal(goal, null)}><RotateCcw size={15} /></button>}
        </li>)}</ul></details>}
        {sum.entries.length > 0 && <div className="allowance-entries"><h4>{tr('allowance.moves')}</h4>
          <ul>{(full[child.id] ? sum.entries : sum.entries.slice(0, ALLOWANCE_LIMITS.shownEntries)).map(e => <li key={e.id}>
            <span><b>{entryTitle(e)}</b><small>{[day(e.on_date), e.kind === 'chore' ? tr('allowance.entry.chore') : ''].filter(Boolean).join(' · ')}</small></span>
            <strong className={e.amount_cents < 0 ? 'allowance-minus' : 'allowance-plus'}>{e.amount_cents > 0 ? '+' : ''}{euro(e.amount_cents)}</strong>
            {writable && <button type="button" className="icon-button danger" aria-label={tr('allowance.entryDeleteNamed', { what: entryTitle(e), date: day(e.on_date) })} title={tr('allowance.delete')} onClick={() => removeEntry(e, child)}><Trash2 size={14} /></button>}
          </li>)}</ul>
          {sum.entries.length > ALLOWANCE_LIMITS.shownEntries && <button type="button" className="btn btn-soft" aria-expanded={Boolean(full[child.id])} onClick={() => setFull(f => ({ ...f, [child.id]: !f[child.id] }))}>{full[child.id] ? tr('allowance.fewer') : tr('allowance.allMoves', { count: sum.entries.length })}</button>}
        </div>}
      </li>)}</ul>}
      {writable && !form && !loading && <button className="btn btn-soft" onClick={() => setForm(blank())}><Plus size={15} /> {tr('allowance.addChild')}</button>}
      {writable && form && <form className="extra-form" onSubmit={save}>
        <h3>{tr(form.id ? 'allowance.editTitle' : 'allowance.addChild')}</h3>
        <Field label={tr('allowance.childName')}><input required maxLength={ALLOWANCE_LIMITS.name} value={form.name} placeholder={tr('allowance.childPlaceholder')} onChange={e => set({ name: e.target.value })} /></Field>
        {homeId && members.length > 0 && <Field label={tr('allowance.account')}><select value={form.child_user} onChange={e => set({ child_user: e.target.value })}>
          <option value="">{tr('allowance.noAccount')}</option>{members.map(m => <option key={m.user_id} value={m.user_id}>{shortName(m.email)}</option>)}</select></Field>}
        <small className="muted">{tr('allowance.nameHelp')}</small>
        <div className="extra-row">
          <Field label={tr('allowance.weekly')}><DecimalInput min="0" max={ALLOWANCE_LIMITS.maxCents / 100} value={form.amount} onChange={e => set({ amount: e.target.value })} /></Field>
          <Field label={tr('allowance.every')}><select value={form.every} onChange={e => set({ every: e.target.value, day: e.target.value === 'week' ? 6 : 1 })}><option value="week">{tr('allowance.week')}</option><option value="month">{tr('allowance.month')}</option></select></Field>
          <Field label={tr('allowance.day')}><select value={String(form.day)} onChange={e => set({ day: Number(e.target.value) })}>
            {Array.from({ length: form.every === 'week' ? 7 : 31 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{form.every === 'week' ? weekday(n) : n}</option>)}</select></Field>
        </div>
        <small className="muted">{form.every === 'month' && Number(form.day) > 28 ? tr('allowance.lastDay') : tr('allowance.zeroHelp')}</small>
        <Field label={tr('allowance.notes')}><input maxLength={ALLOWANCE_LIMITS.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
        {form.id && <label className="extra-toggle"><input type="checkbox" checked={form.paused} onChange={e => set({ paused: e.target.checked })} />{tr('allowance.pause')}</label>}
        <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('allowance.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('allowance.cancel')}</button></div>
      </form>}
    </>}
  </section>;
}

// I testi arrivano quando si apre «Risparmi e paghetta» (lib/i18n-dicts/<lingua>.allowance.json).
export default function Allowance(props) {
  const { t } = useLanguage();
  const ready = useSection('allowance');
  return ready ? <AllowanceSection {...props} /> : <p className="import-progress" role="status">{t('general.loading')}</p>;
}
