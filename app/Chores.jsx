'use client';
// Turni delle faccende (scelta dell'utente del 24 dicembre 2026), in «Attività casa»: le faccende che si
// ripetono girano a turno tra le persone della casa, anche i bambini senza account. «Fatto» passa il
// turno al prossimo (v80_chore_done, con «Annulla»); «Scambia con…» scambia di posto chi tocca e la
// persona scelta; il conto degli ultimi 30 giorni dice chi l'ha fatta quante volte. L'avviso del
// mattino lo manda il lavoro giornaliero (lib/chore-alerts.mjs).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Repeat, Check, ArrowLeftRight, BriefcaseBusiness, Pencil, Trash2, Plus, Info, ArrowUp, X } from 'lucide-react';
import { Stickies, useStickies } from './Stickies';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { readFailed } from './read-state';
import { askConfirm } from './ConfirmDialog';
import DecimalInput from './DecimalInput';
import { friendlyError } from '../lib/friendly-error.mjs';
import { changedFields } from '../lib/changed-fields.mjs';
import { todayRome, addDaysISO } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { markChoreDone, undoChoreDone } from '../lib/chore-actions.mjs';
import { useFamilyDay } from './use-family-day';
import { choreHint } from '../lib/family-day.mjs';
import { CHORE_EVERY, CHORE_LIMITS, turnOf, upcomingOrder, choreState, swapWith, doneCounts, nextAfterDone, normalizeChore } from '../lib/chores.mjs';

const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const blank = today => ({ id: null, title: '', every_days: 7, next_on: today, people: [], turn: 0, remind: true, notes: '', reward: '' });
const shortName = email => String(email || '').split('@')[0].slice(0, CHORE_LIMITS.name);

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function ChoresSection({ client, demo, user, homeId, canWrite, members = [], former = [], onNotify = () => {} }) {
  const { t: tr, date, money } = useLanguage();
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), beginLoad = useLatestRequest();
  const [chores, setChores] = useState([]), [log, setLog] = useState([]);
  const [loading, setLoading] = useState(!demo), [missing, setMissing] = useState(null), [working, setWorking] = useState(false);
  const today = todayRome();
  const [form, setForm] = useState(null), [guest, setGuest] = useState(''), [swap, setSwap] = useState(null);
  const writable = demo || canWrite;
  // Foglietti attaccati a una faccenda (app/Stickies.jsx).
  const stickies = useStickies({ client, demo, user, homeId, canWrite, members, former, about: 'chore', onNotify });
  const since = addDaysISO(today, -CHORE_LIMITS.statsDays);
  const day = iso => (iso ? date(iso, { weekday: 'short', day: 'numeric', month: 'short' }) : '—');
  // Chi può entrare nel turno con il suo account: i membri della casa, o nello spazio personale solo tu.
  const people = useMemo(() => (homeId ? members : user?.id ? [{ user_id: user.id, email: user.email }] : [])
    .map(m => ({ user_id: m.user_id, name: shortName(m.email) || tr('chores.me') })), [homeId, members, user?.id, user?.email, tr]);

  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id) { setLoading(false); return; }
    setLoading(true);
    const scope = query => (homeId ? query.eq('home_id', homeId) : query.eq('user_id', user.id).is('home_id', null));
    const list = await scope(client.from('home_chores').select('*')).order('next_on').order('id').limit(CHORE_LIMITS.chores + 10);
    if (!fresh()) return;
    if (list.error) {
      setLoading(false);
      if (MISSING_TABLE.has(list.error.code)) setMissing(true); else { setMissing(readFailed); notifyNow(friendlyError(list.error, trNow), { error: true }); }
      return;
    }
    const ids = (list.data || []).map(c => c.id);
    const done = await selectIn((part, count) => client.from('home_chore_log').select('*', count ? { count: 'exact' } : undefined).in('chore_id', part)
      .gte('done_on', addDaysISO(todayRome(), -CHORE_LIMITS.statsDays)).order('done_on', { ascending: false }).order('id'), ids);
    if (!fresh()) return;
    setLoading(false);
    if (done.error) { notifyNow(friendlyError(done.error, trNow), { error: true }); return; }
    setMissing(false); setChores(list.data || []); setLog(done.data || []);
  }, [client, demo, homeId, user?.id, beginLoad, notifyNow, trNow]);
  useEffect(() => { setMissing(null); setChores([]); setLog([]); setForm(null); setSwap(null); load(); }, [load]);

  // Turni di lavoro e figli con due case (giro 21): a chi tocca può essere al lavoro, o dall'altro genitore.
  const family = useFamilyDay({ client, demo, userId: user?.id, homeId, from: today, to: addDaysISO(today, 1) });
  const sorted = useMemo(() => [...chores].sort((a, b) => a.next_on.localeCompare(b.next_on) || a.title.localeCompare(b.title)), [chores]);
  const everyLabel = n => (CHORE_EVERY.includes(Number(n)) ? tr(`chores.every.${n}`) : tr('chores.everyDays', { days: Number(n) }));
  const when = chore => {
    const state = choreState(chore, today);
    return state === 'late' ? tr('chores.late', { date: day(chore.next_on) }) : state === 'today' ? tr('chores.today') : state === 'tomorrow' ? tr('chores.tomorrow') : day(chore.next_on);
  };

  async function save(event) {
    event.preventDefault();
    if (!writable || !form) return;
    // Un nome scritto ma non ancora «aggiunto» conta: prima si perdeva senza dirlo.
    const pending = guest.replace(/\s+/g, ' ').trim().slice(0, CHORE_LIMITS.name);
    const people = pending && !form.people.some(p => p.name.toLocaleLowerCase() === pending.toLocaleLowerCase()) ? [...form.people, { name: pending }] : form.people;
    const result = normalizeChore({ ...form, people }, { members, homeId, userId: user?.id });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && chores.length >= CHORE_LIMITS.chores) { onNotify(tr('chores.error.limit'), { error: true }); return; }
    setWorking(true);
    try {
      if (form.id) {
        if (!demo) {
          // Solo ciò che è cambiato qui; turno, data e persone solo se nessuno li ha cambiati nel frattempo.
          const was = form.original, patch = changedFields(was, result.value);
          if (Object.keys(patch).length) {
            let q = client.from('home_chores').update(patch).eq('id', form.id);
            if (['turn', 'next_on', 'people'].some(k => k in patch)) q = q.eq('turn', was.turn).eq('next_on', was.next_on);
            const { data, error } = await q.select('*');
            if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
            if (!data?.length) { onNotify(tr('v32.flow.changedByOther'), { error: true }); await load(); setForm(null); return; }
            setChores(list => list.map(c => (c.id === form.id ? { ...c, ...data[0] } : c)));
          }
        } else setChores(list => list.map(c => (c.id === form.id ? { ...c, ...result.value } : c)));
        onNotify(tr('chores.updated', { title: result.value.title }));
      } else {
        let row;
        if (demo) row = { ...result.value, id: uid(), home_id: homeId || null };
        else {
          const { data, error } = await client.from('home_chores').insert({ ...result.value, user_id: user.id, home_id: homeId || null }).select('*').single();
          if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
          row = data;
        }
        setChores(list => [...list, row]);
        onNotify(tr('chores.saved', { title: row.title }));
      }
      setForm(null); setGuest('');
    } finally { setWorking(false); }
  }

  async function remove(chore) {
    if (!writable || !(await askConfirm(tr('chores.deleteConfirm', { title: chore.title }), { danger: true, confirmLabel: tr('chores.delete') }))) return;
    if (!demo) {
      const { error } = await client.from('home_chores').delete().eq('id', chore.id);
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
    }
    const done = log.filter(l => l.chore_id === chore.id);
    setChores(list => list.filter(c => c.id !== chore.id));
    setLog(list => list.filter(l => l.chore_id !== chore.id));
    await notifyDeleted({ client, demo, table: 'home_chores', id: chore.id, title: chore.title, message: tr('chores.deleted', { title: chore.title }), tr, onNotify, reload: load,
      restore: () => { setChores(list => [...list, chore]); setLog(list => [...done, ...list]); } });
  }

  // «Fatto»: registro, turno al prossimo e nuova data in un passo; poi «Annulla» per qualche secondo.
  async function done(chore) {
    if (!writable || working) return;
    const who = turnOf(chore);
    // Già fatta oggi e il prossimo turno è più avanti: il pulsante è nello stesso posto e un secondo tocco segnava anche
    // la persona dopo, con il suo compenso (audit del 25 dicembre 2026). Si chiede.
    if (chore.next_on > today && log.some(l => l.chore_id === chore.id && l.done_on === today)
      && !(await askConfirm(tr('chores.againConfirm', { title: chore.title, name: who.name, date: day(chore.next_on) }), { confirmLabel: tr('chores.againButton') }))) return;
    setWorking(true);
    try {
      let result;
      if (demo) result = { log_id: uid(), turn: (Number(chore.turn) + 1) % chore.people.length, next_on: nextAfterDone(chore, today), previous_turn: chore.turn, previous_next_on: chore.next_on };
      else {
        const { data, error } = await markChoreDone(client, chore.id, today, chore.next_on);
        if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
        if (data?.already) { onNotify(tr('chores.already', { title: chore.title, name: data.by || '—' })); await load(); return; }
        result = data;
      }
      setChores(list => list.map(c => (c.id === chore.id ? { ...c, turn: result.turn, next_on: result.next_on } : c)));
      setLog(list => [{ id: result.log_id, chore_id: chore.id, done_on: today, done_by_name: who.name, done_by_user: who.user_id || null }, ...list]);
      const next = chore.people[result.turn]?.name || '';
      onNotify([tr('chores.doneSaved', { title: chore.title, name: who.name, next, date: day(result.next_on) }), result.reward ? tr('home.today.reward', { name: result.reward.name, amount: money(result.reward.cents / 100) }) : ''].filter(Boolean).join(' '), {
        action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: chore.title }), run: () => undo(chore, result) } });
    } finally { setWorking(false); }
  }

  async function undo(chore, result) {
    if (!demo) {
      const back = await undoChoreDone(client, chore.id, result);
      if (back.error) { onNotify(friendlyError(back.error, tr), { error: true }); return; }
      if (back.late) { onNotify(tr('chores.undoLate'), { error: true }); return; }
    }
    setChores(list => list.map(c => (c.id === chore.id ? { ...c, turn: result.previous_turn, next_on: result.previous_next_on } : c)));
    setLog(list => list.filter(l => l.id !== result.log_id));
    onNotify(tr('chores.undone', { title: chore.title }));
  }

  async function confirmSwap(chore, index = Number(swap?.index)) {
    const reordered = swapWith(chore, index);
    if (!writable || !reordered) return;
    const was = turnOf(chore)?.name, now = chore.people[index]?.name;
    if (!demo) {
      const { error } = await client.from('home_chores').update({ people: reordered }).eq('id', chore.id);
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
    }
    setChores(list => list.map(c => (c.id === chore.id ? { ...c, people: reordered } : c)));
    setSwap(null);
    onNotify(tr('chores.swapped', { title: chore.title, now, was }));
  }

  // Persone del modulo: con l'account (spunta) o senza (nome scritto), nell'ordine del turno.
  const chosen = form?.people || [];
  const toggleMember = person => setForm(f => ({ ...f, people: f.people.some(p => p.user_id === person.user_id) ? f.people.filter(p => p.user_id !== person.user_id) : [...f.people, person] }));
  const addGuest = () => {
    const name = guest.replace(/\s+/g, ' ').trim().slice(0, CHORE_LIMITS.name);
    if (!name) return;
    if (chosen.some(p => p.name.toLocaleLowerCase() === name.toLocaleLowerCase())) { onNotify(tr('chores.error.duplicate'), { error: true }); return; }
    setForm(f => ({ ...f, people: [...f.people, { name }] })); setGuest('');
  };
  const moveUp = i => setForm(f => { const list = [...f.people]; [list[i - 1], list[i]] = [list[i], list[i - 1]]; return { ...f, people: list, turn: 0 }; });
  const drop = i => setForm(f => ({ ...f, people: f.people.filter((_, n) => n !== i), turn: 0 }));

  return <section className="panel extra-panel chores">
    <h2><Repeat size={19} /> {tr('chores.title')}</h2>
    <p className="muted">{tr('chores.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('chores.migration')}</p></div>}
    {!missing && <>
      {loading ? <p className="muted">{tr('general.loading')}</p> : !sorted.length ? <p className="muted">{tr('chores.empty')}</p> :
      <ul className="chore-list">{sorted.map(chore => {
        const who = turnOf(chore), state = choreState(chore, today), order = upcomingOrder(chore).slice(1);
        const counts = doneCounts(chore, log, since), hint = choreHint(chore, family, today);
        return <li key={chore.id} className={`chore chore-${state}`}>
          <div className="chore-head">
            <div><b>{chore.title}</b>
              <span className="chore-turn">{tr('chores.turnOf', { name: who?.name || '—' })}</span>
              <small><span className={`extra-pill chore-pill-${state}`}>{when(chore)}</span> {everyLabel(chore.every_days)}{chore.remind ? '' : ` · ${tr('chores.noReminder')}`}</small>
              {order.length > 0 && <small>{tr('chores.then', { names: order.map(p => p.name).join(' → ') })}</small>}
              <small>{tr('chores.stats', { list: counts.map(c => `${c.name} ${c.count}`).join(' · ') })}</small>
              {chore.reward_cents > 0 && <small>{tr('chores.worth', { amount: money(chore.reward_cents / 100) })}</small>}
              {chore.notes && <small>{chore.notes}</small>}</div>
            {writable && <div className="extra-buttons">
              <button className="btn btn-primary" disabled={working} aria-label={tr('chores.doneAria', { title: chore.title, name: who?.name || '' })} onClick={() => done(chore)}><Check size={15} /> {tr('chores.done')}</button>
              {chore.people.length > 1 && <button className="btn btn-soft" aria-label={tr('chores.swapAria', { title: chore.title })} onClick={() => setSwap(s => (s?.id === chore.id ? null : { id: chore.id, index: '' }))}><ArrowLeftRight size={15} /> {tr('chores.swap')}</button>}
              <button className="icon-button" aria-label={tr('chores.editAria', { title: chore.title })} title={tr('chores.edit')} onClick={() => { setForm({ ...blank(today), ...chore, original: chore, reward: chore.reward_cents ? (chore.reward_cents / 100).toFixed(2) : '', people: chore.people.map(p => ({ ...p })) }); setSwap(null); }}><Pencil size={16} /></button>
              <button className="icon-button danger" aria-label={tr('chores.deleteAria', { title: chore.title })} title={tr('chores.delete')} onClick={() => remove(chore)}><Trash2 size={16} /></button>
            </div>}
          </div>
          {hint && swap?.id !== chore.id && <div className="chore-hint"><p><BriefcaseBusiness size={14} aria-hidden="true" /> {tr(`chores.hint.${hint.why}`, { name: hint.name })}</p>{hint.swap && writable && <button type="button" className="btn btn-soft" disabled={working} aria-label={`${tr('chores.hintSwap', { name: hint.swap.name })}: ${chore.title}`} onClick={() => confirmSwap(chore, hint.swap.index)}><ArrowLeftRight size={15} /> {tr('chores.hintSwap', { name: hint.swap.name })}</button>}</div>}
          {swap?.id === chore.id && <div className="chore-swap">
            <Field label={tr('chores.swapWith', { name: who?.name || '' })}><select value={swap.index} onChange={e => setSwap({ id: chore.id, index: e.target.value })}>
              <option value="">{tr('chores.choosePerson')}</option>
              {chore.people.map((p, i) => (i === Number(chore.turn) ? null : <option key={p.name} value={i}>{p.name}</option>))}</select></Field>
            <div className="extra-buttons"><button className="btn btn-primary" disabled={swap.index === ''} onClick={() => confirmSwap(chore)}>{tr('chores.swapConfirm')}</button>
              <button className="btn btn-soft" onClick={() => setSwap(null)}>{tr('chores.cancel')}</button></div>
            <small className="muted">{tr('chores.swapHelp')}</small>
          </div>}
          <Stickies stickies={stickies} about="chore" id={chore.id} label={chore.title} name={chore.title} />
        </li>;
      })}</ul>}
      {writable && !form && <button className="btn btn-soft" onClick={() => setForm(blank(today))}><Plus size={15} /> {tr('chores.add')}</button>}
      {writable && form && <form className="extra-form" onSubmit={save}>
        <h3>{tr(form.id ? 'chores.editTitle' : 'chores.add')}</h3>
        <Field label={tr('chores.name')}><input required minLength={2} maxLength={CHORE_LIMITS.title} value={form.title} placeholder={tr('chores.namePlaceholder')} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} /></Field>
        <div className="extra-row">
          <Field label={tr('chores.everyLabel')}><select value={String(form.every_days)} onChange={e => setForm(f => ({ ...f, every_days: Number(e.target.value) }))}>
            {(CHORE_EVERY.includes(Number(form.every_days)) ? CHORE_EVERY : [...CHORE_EVERY, Number(form.every_days)].sort((a, b) => a - b)).map(n => <option key={n} value={n}>{everyLabel(n)}</option>)}</select></Field>
          <Field label={tr(form.id ? 'chores.nextOn' : 'chores.firstOn')}><input type="date" required value={form.next_on} onChange={e => setForm(f => ({ ...f, next_on: e.target.value }))} /></Field>
        </div>
        <fieldset className="chore-people"><legend>{tr('chores.people')}</legend>
          {people.map(p => <label key={p.user_id} className="extra-toggle"><input type="checkbox" checked={chosen.some(c => c.user_id === p.user_id)} onChange={() => toggleMember(p)} />{p.name}</label>)}
          <div className="chore-guest">
            <Field label={tr('chores.guest')}><input maxLength={CHORE_LIMITS.name} value={guest} placeholder={tr('chores.guestPlaceholder')} onChange={e => setGuest(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addGuest(); } }} /></Field>
            <button type="button" className="btn btn-soft" onClick={addGuest}><Plus size={15} /> {tr('chores.addGuest')}</button>
          </div>
        </fieldset>
        {chosen.length > 0 && <div>
          <h4 className="chore-order-title">{tr('chores.order')}</h4>
          <ol className="chore-order">{chosen.map((p, i) => <li key={p.name}><span>{p.name}{p.user_id ? '' : ` · ${tr('chores.noAccount')}`}</span>
            <span className="extra-buttons">
              {i > 0 && <button type="button" className="icon-button" aria-label={tr('chores.moveUp', { name: p.name })} title={tr('chores.moveUp', { name: p.name })} onClick={() => moveUp(i)}><ArrowUp size={15} /></button>}
              <button type="button" className="icon-button danger" aria-label={tr('chores.removePerson', { name: p.name })} title={tr('chores.removePerson', { name: p.name })} onClick={() => drop(i)}><X size={15} /></button>
            </span></li>)}</ol>
          <small className="muted">{tr('chores.orderHelp')}</small>
        </div>}
        <Field label={tr('chores.reward')}><DecimalInput min="0.01" max={CHORE_LIMITS.maxRewardCents / 100} value={form.reward} onChange={e => setForm(f => ({ ...f, reward: e.target.value }))} /></Field>
        <small className="muted">{tr('chores.rewardHelp')}</small>
        <Field label={tr('chores.notes')}><input maxLength={CHORE_LIMITS.notes} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} /></Field>
        <label className="extra-toggle"><input type="checkbox" checked={form.remind !== false} onChange={e => setForm(f => ({ ...f, remind: e.target.checked }))} />{tr('chores.remind')}</label>
        <div className="extra-buttons">
          <button className="btn btn-primary" disabled={working}>{tr(form.id ? 'chores.saveChanges' : 'chores.save')}</button>
          <button type="button" className="btn btn-soft" onClick={() => { setForm(null); setGuest(''); }}>{tr('chores.cancel')}</button>
        </div>
      </form>}
    </>}
  </section>;
}

// I testi arrivano quando si apre «Attività casa» (lib/i18n-dicts/<lingua>.chores.json).
export default withSection('chores', ChoresSection);
