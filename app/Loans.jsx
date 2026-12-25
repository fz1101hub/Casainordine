'use client';
// Prestiti e chiavi (scelta dell'utente del 24 dicembre 2026, giro 12), in «Inventario, prestiti e chiavi»:
// che cosa si è prestato o preso in prestito, a chi, da quando e quando deve tornare; chi ha una copia delle
// chiavi. «Restituito» chiude la voce (con «Annulla»); l'avviso lo manda il lavoro giornaliero (lib/loan-alerts.mjs).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, ArrowDownLeft, KeyRound, Handshake, Plus, Pencil, Trash2, Check, Info, RotateCcw } from 'lucide-react';
import { useLanguage, useSection, LoadProblem } from './LanguageProvider';
import { readFailed } from './read-state';
import { askConfirm } from './ConfirmDialog';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectAll } from '../lib/select-all.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { LOAN_LIMITS, daysFrom, loanState, loanGroups, keysOut, normalizeLoan } from '../lib/loans.mjs';

const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const blank = (kind, today) => ({ id: null, kind, title: '', person: '', contact: '', copies: 1, since_on: today, due_on: '', remind: true, notes: '' });

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function LoansSection({ client, demo, user, homeId, canWrite, onNotify = () => {} }) {
  const { t: tr, date } = useLanguage();
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), beginLoad = useLatestRequest();
  const [loans, setLoans] = useState([]), [loading, setLoading] = useState(!demo), [missing, setMissing] = useState(null), [working, setWorking] = useState(false), [form, setForm] = useState(null);
  const today = todayRome(), writable = demo || canWrite;
  const day = iso => (iso ? date(iso, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id) { setLoading(false); return; }
    setLoading(true);
    const scope = query => (homeId ? query.eq('home_id', homeId) : query.eq('user_id', user.id).is('home_id', null));
    const { data, error } = await selectAll(count => scope(client.from('home_loans').select('*', count ? { count: 'exact' } : undefined)).order('id'));
    if (!fresh()) return;
    setLoading(false);
    if (error) { if (MISSING_TABLE.has(error.code)) setMissing(true); else { setMissing(readFailed); notifyNow(friendlyError(error, trNow), { error: true }); } return; }
    setMissing(false); setLoans(data || []);
  }, [client, demo, homeId, user?.id, beginLoad, notifyNow, trNow]);
  useEffect(() => { setMissing(null); setLoans([]); setForm(null); load(); }, [load]);

  const things = useMemo(() => loanGroups(loans, today, ['lent', 'borrowed']), [loans, today]), keys = useMemo(() => loanGroups(loans, today, ['key']), [loans, today]);
  const failed = error => { if (error) onNotify(friendlyError(error, tr), { error: true }); return Boolean(error); };

  async function save(event) {
    event.preventDefault();
    if (!writable || !form) return;
    const result = normalizeLoan(form, { today });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && loans.length >= LOAN_LIMITS.perSpace) { onNotify(tr('loans.error.limit'), { error: true }); return; }
    setWorking(true);
    try {
      let row = { ...loans.find(l => l.id === form.id), ...result.value };
      if (demo) row = { ...row, id: form.id || uid(), returned_on: row.returned_on || null };
      else {
        const { data, error } = form.id ? await client.from('home_loans').update(result.value).eq('id', form.id).select('*').single()
          : await client.from('home_loans').insert({ ...result.value, user_id: user.id, home_id: homeId || null }).select('*').single();
        if (failed(error)) return;
        row = data;
      }
      setLoans(list => (form.id ? list.map(l => (l.id === form.id ? row : l)) : [...list, row]));
      onNotify(tr(form.id ? 'loans.updated' : 'loans.saved', { title: row.title }));
      setForm(null);
    } finally { setWorking(false); }
  }

  // «Restituito»: la voce passa tra quelle chiuse; «Annulla» (o «Riapri») la rimette tra quelle fuori.
  async function setReturned(loan, on, undoing = false) {
    if (!writable) return;
    if (!demo && failed((await client.from('home_loans').update({ returned_on: on }).eq('id', loan.id)).error)) return;
    setLoans(list => list.map(l => (l.id === loan.id ? { ...l, returned_on: on } : l)));
    if (!on) { onNotify(tr('loans.reopened', { title: loan.title })); return; }
    onNotify(tr('loans.returnedDone', { title: loan.title }), undoing ? undefined : { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: loan.title }), run: () => setReturned(loan, null) } });
  }

  async function remove(loan) {
    if (!writable || !(await askConfirm(tr('loans.deleteConfirm', { title: loan.title, person: loan.person }), { danger: true, confirmLabel: tr('loans.delete') }))) return;
    if (!demo && failed((await client.from('home_loans').delete().eq('id', loan.id)).error)) return;
    setLoans(list => list.filter(l => l.id !== loan.id));
    if (form?.id === loan.id) setForm(null);
    await notifyDeleted({ client, demo, table: 'home_loans', id: loan.id, title: loan.title, message: tr('loans.deleted', { title: loan.title }), tr, onNotify, reload: load,
      restore: () => { setLoans(list => [...list, loan]); } });
  }

  const set = patch => setForm(f => ({ ...f, ...patch }));
  const edit = loan => setForm({ id: loan.id, kind: loan.kind, title: loan.title, person: loan.person, contact: loan.contact || '', copies: Number(loan.copies) || 1, since_on: loan.since_on || '', due_on: loan.due_on || '', remind: loan.remind !== false, notes: loan.notes || '' });
  const when = loan => {
    const state = loanState(loan, today);
    if (state === 'late') return tr('loans.late', { count: daysFrom(loan.due_on, today) });
    if (state === 'today') return tr(loan.kind === 'borrowed' ? 'loans.giveToday' : 'loans.getToday');
    return loan.due_on ? tr('loans.due', { date: day(loan.due_on) }) : '';
  };
  const since = loan => (loan.since_on ? tr('loans.since', { date: day(loan.since_on) }) : '');
  const formFor = key => <form className="extra-form loan-form" onSubmit={save}>
    <h4>{tr(form.id ? 'loans.editTitle' : key ? 'loans.addKeys' : 'loans.add')}</h4>
    {!key && <fieldset className="loan-kind"><legend>{tr('loans.kind')}</legend>
      {['lent', 'borrowed'].map(k => <label key={k} className="extra-toggle"><input type="radio" name="loan-kind" value={k} checked={form.kind === k} onChange={() => set({ kind: k })} />{tr('loans.kind.' + k)}</label>)}</fieldset>}
    <Field label={tr(key ? 'loans.keysTitle' : 'loans.what')}><input required minLength={2} maxLength={LOAN_LIMITS.title} value={form.title} placeholder={tr(key ? 'loans.keysPlaceholder' : 'loans.whatPlaceholder')} onChange={e => set({ title: e.target.value })} /></Field>
    <div className="extra-row">
      <Field label={tr(key ? 'loans.holder' : form.kind === 'borrowed' ? 'loans.from' : 'loans.to')}><input required maxLength={LOAN_LIMITS.person} value={form.person} placeholder={tr(key ? 'loans.holderPlaceholder' : 'loans.personPlaceholder')} onChange={e => set({ person: e.target.value })} /></Field>
      <Field label={tr('loans.contact')}><input maxLength={LOAN_LIMITS.contact} value={form.contact} onChange={e => set({ contact: e.target.value })} /></Field>
      {key && <Field label={tr('loans.copies')}><input type="number" inputMode="numeric" min="1" max={LOAN_LIMITS.copies} step="1" required value={form.copies} onChange={e => set({ copies: e.target.value })} /></Field>}
    </div>
    <div className="extra-row">
      <Field label={tr('loans.sinceLabel')}><input type="date" max={today} value={form.since_on} onChange={e => set({ since_on: e.target.value })} /></Field>
      <Field label={tr('loans.dueLabel')}><input type="date" value={form.due_on} onChange={e => set({ due_on: e.target.value })} /></Field>
    </div>
    <small className="muted">{tr(key ? 'loans.keysDueHelp' : 'loans.dueHelp')}</small>
    <Field label={tr('loans.notes')}><input maxLength={LOAN_LIMITS.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
    {form.due_on && <label className="extra-toggle"><input type="checkbox" checked={form.remind} onChange={e => set({ remind: e.target.checked })} />{tr('loans.remind')}</label>}
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('loans.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('loans.cancel')}</button></div>
  </form>;
  const row = loan => {
    const state = loanState(loan, today), Icon = loan.kind === 'key' ? KeyRound : loan.kind === 'borrowed' ? ArrowDownLeft : ArrowUpRight;
    return <li key={loan.id} className={`loan loan-${state}`}>
      <div className="loan-main"><Icon size={17} aria-hidden="true" /><div>
        <b>{loan.title}{loan.kind === 'key' && loan.copies > 1 ? ` × ${loan.copies}` : ''}</b>
        <span>{tr('loans.who.' + loan.kind, { person: loan.person })}{loan.contact ? ` · ${loan.contact}` : ''}</span>
        <small>{state !== 'out' && <><span className={`extra-pill loan-pill-${state}`}>{when(loan)}</span> </>}{[since(loan), state === 'out' ? when(loan) : '', loan.due_on && !loan.remind ? tr('loans.noReminder') : ''].filter(Boolean).join(' · ')}</small>
        {loan.notes && <small>{loan.notes}</small>}</div></div>
      {writable && <div className="extra-buttons">
        <button type="button" className="btn btn-soft" aria-label={tr('loans.returnedNamed', { title: loan.title })} onClick={() => setReturned(loan, today)}><Check size={15} /> {tr('loans.returned')}</button>
        <button type="button" className="icon-button" aria-label={tr('loans.editNamed', { title: loan.title })} title={tr('loans.edit')} onClick={() => edit(loan)}><Pencil size={16} /></button>
        <button type="button" className="icon-button danger" aria-label={tr('loans.deleteNamed', { title: loan.title })} title={tr('loans.delete')} onClick={() => remove(loan)}><Trash2 size={16} /></button>
      </div>}
      {form?.id === loan.id && formFor(loan.kind === 'key')}
    </li>;
  };
  const closedList = list => list.length > 0 && <details className="loan-closed"><summary>{tr('loans.closed', { count: list.length })}</summary><ul>{list.map(loan => <li key={loan.id}>
    <span>{tr('loans.closedRow', { title: loan.title, person: loan.person, date: day(loan.returned_on) })}</span>
    {writable && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('loans.reopenNamed', { title: loan.title })} title={tr('loans.reopen')} onClick={() => setReturned(loan, null)}><RotateCcw size={15} /></button>
      <button type="button" className="icon-button danger" aria-label={tr('loans.deleteNamed', { title: loan.title })} title={tr('loans.delete')} onClick={() => remove(loan)}><Trash2 size={15} /></button></span>}
  </li>)}</ul></details>;
  const copies = keysOut(loans);

  return <div className="extra-layout loans">
    {missing === 'failed' ? <LoadProblem text="general.readFailed" onRetry={load} /> : missing ? <section className="panel extra-panel"><h2><Handshake size={19} /> {tr('loans.title')}</h2><div className="informative"><Info size={17} /><p>{tr('loans.migration')}</p></div></section> : <>
      <section className="panel extra-panel" aria-labelledby="loans-things"><h2 id="loans-things"><Handshake size={19} /> {tr('loans.title')}</h2>
        <p className="muted">{tr('loans.help')}</p>
        {loading ? <p className="muted">{tr('general.loading')}</p> : !things.open.length ? <p className="muted">{tr('loans.empty')}</p> : <ul className="loan-list">{things.open.map(row)}</ul>}
        {closedList(things.closed)}
        {writable && !loading && !(form && !form.id && form.kind !== 'key') && <button type="button" className="btn btn-soft" onClick={() => setForm(blank('lent', today))}><Plus size={15} /> {tr('loans.add')}</button>}
        {writable && form && !form.id && form.kind !== 'key' && formFor(false)}
      </section>
      <section className="panel extra-panel" aria-labelledby="loans-keys"><h2 id="loans-keys"><KeyRound size={19} /> {tr('loans.keys')}</h2>
        <p className="muted">{tr('loans.keysHelp')}</p>
        {loading ? <p className="muted">{tr('general.loading')}</p> : !keys.open.length ? <p className="muted">{tr('loans.keysEmpty')}</p> : <><p className="loan-count"><b>{tr('loans.copiesOut', { count: copies })}</b></p><ul className="loan-list">{keys.open.map(row)}</ul></>}
        {closedList(keys.closed)}
        {writable && !loading && !(form && !form.id && form.kind === 'key') && <button type="button" className="btn btn-soft" onClick={() => setForm(blank('key', today))}><Plus size={15} /> {tr('loans.addKeys')}</button>}
        {writable && form && !form.id && form.kind === 'key' && formFor(true)}
      </section></>}
  </div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.loans.json).
export default function Loans(props) {
  const { t } = useLanguage();
  const ready = useSection('loans');
  return ready ? <LoansSection {...props} /> : <p className="import-progress" role="status">{t('general.loading')}</p>;
}
