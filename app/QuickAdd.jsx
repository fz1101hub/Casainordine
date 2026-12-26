'use client';
// Aggiunta rapida (scelta dell'utente del 25 dicembre 2026, giro 14): si scrive o si detta una frase (con il
// microfono della tastiera: l'audio non passa dall'app) e lib/quick-add.mjs propone la voce giusta. Il tipo si
// cambia con un tocco, i campi si correggono, e si salva solo con il pulsante. Le bollette passano dal modulo di
// sempre, che controlla i doppioni. Si apre dalla Home e dalla ricerca.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CalendarHeart, ListChecks, MessageSquareText, Mic, ReceiptText, ShoppingBasket, X } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import DecimalInput from './DecimalInput';
import { askConfirm } from './ConfirmDialog';
import { useBackLayer } from './use-back';
import { inertOutside } from './inert-outside';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectAll } from '../lib/select-all.mjs';
import { BILL_CATEGORIES } from '../lib/bill-categories.mjs';
import { QUICK_LIMITS, QUICK_TYPES, fold, parseQuick } from '../lib/quick-add.mjs';
import { normalizeEvent } from '../lib/family-events.mjs';
import { normalizeNote } from '../lib/board.mjs';

const ICONS = { shopping: ShoppingBasket, task: ListChecks, event: CalendarHeart, bill: ReceiptText, note: MessageSquareText };

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function QuickForm({ client, demo, user, homeId, spaceName, initial = '', onClose, onTask, onBill, onAdded, onNotify, onOpen }) {
  const { t: tr, language } = useLanguage(), titleId = useId(), overlay = useRef(null), field = useRef(null);
  const [text, setText] = useState(initial), [chosen, setChosen] = useState(null), [edits, setEdits] = useState({}), [busy, setBusy] = useState(false);
  const today = todayRome(), parsed = useMemo(() => parseQuick(text, { today, language, home: Boolean(homeId) && !demo }), [text, today, language, homeId, demo]);
  // Nella prova restano solo attività e bollette; la lista della spesa è di una casa condivisa.
  const types = QUICK_TYPES.filter(t => (demo ? ['task', 'bill'].includes(t) : t !== 'shopping' || homeId)), type = types.includes(chosen) ? chosen : types.includes(parsed?.type) ? parsed.type : 'task';
  const value = key => edits[key] ?? parsed?.[key] ?? '', edit = patch => setEdits(e => ({ ...e, ...patch })), items = edits.items ?? parsed?.items ?? [];
  useEffect(() => {
    const release = inertOutside(overlay.current), before = document.activeElement;
    field.current?.focus();
    return () => { release(); setTimeout(() => { if (document.activeElement === document.body) before?.focus?.(); }, 0); };
  }, []);
  // Chiudere con una frase scritta si conferma, come ogni modulo (lib/unsaved.mjs). preventDefault: senza, il browser con lo stesso Esc chiude anche la domanda appena aperta.
  async function leave() { if (text.trim() && !busy && !(await askConfirm(tr('unsaved.modalConfirm'), { danger: true, confirmLabel: tr('unsaved.discard'), cancelLabel: tr('unsaved.stay') }))) { field.current?.focus(); return; } onClose(); }
  useBackLayer(true, leave);
  const write = next => { setText(next); setEdits({}); };
  const refuse = (key, params) => onNotify(tr(key, params), { error: true });
  const failed = error => { if (error) onNotify(friendlyError(error, tr), { error: true }); return Boolean(error); };
  function done(tab, message) { onAdded(tab); onNotify(message, { action: { text: tr('quick.open'), label: tr('quick.open'), run: () => onOpen(tab) } }); onClose(); }

  async function save() {
    const title = String(value('title')).trim();
    if (type === 'bill') { if (title.length < 2) return refuse('quick.error.title'); onClose(); onBill({ title, amount: value('amount'), category: value('category') || 'Altro', due_date: value('date') }); return undefined; }
    if (type === 'task') { if (!title) return refuse('quick.error.title'); if (await onTask({ title, due_date: value('date') || null })) done('tasks', tr('quick.done.task', { title })); return undefined; }
    const scope = { user_id: user.id, home_id: homeId || null };
    if (type === 'event') {
      const result = normalizeEvent({ title, on_date: value('date'), until_on: value('until'), at_time: value('time'), ends_time: value('time') ? value('ends') : '', repeats: 'none', remind_days: '1' });
      if (result.error) return refuse(result.error);
      if (!failed((await client.from('home_events').insert({ ...result.value, ...scope })).error)) done('board', tr('quick.done.event', { title: result.value.title }));
      return undefined;
    }
    if (type === 'note') {
      const result = normalizeNote({ body: value('body') }, { today });
      if (result.error) return refuse(result.error, { max: 600 });
      if (!failed((await client.from('home_notes').insert({ ...result.value, ...scope, author: user.id })).error)) done('board', tr('quick.done.note'));
      return undefined;
    }
    if (!items.length) return refuse('quick.error.items');
    // Quello che è già in lista, ancora da comprare, non si aggiunge due volte.
    const { data: listed, error } = await selectAll(count => client.from('home_shopping').select('title', count ? { count: 'exact' } : undefined).eq('home_id', homeId).eq('checked', false).order('id'));
    if (failed(error)) return undefined;
    const there = new Set((listed || []).map(x => fold(x.title).trim())), fresh = items.filter(i => !there.has(fold(i.title)));
    if (!fresh.length) return refuse('quick.already', { count: items.length });
    if (!failed((await client.from('home_shopping').insert(fresh.map(i => ({ home_id: homeId, title: i.title, quantity: i.quantity })))).error)) done('shopping', [tr('quick.done.shopping', { count: fresh.length }), fresh.length < items.length ? tr('quick.alreadySome', { count: items.length - fresh.length }) : ''].filter(Boolean).join(' '));
    return undefined;
  }
  const submit = async event => { event.preventDefault(); if (busy || !parsed) return; setBusy(true); try { await save(); } finally { setBusy(false); } };
  const input = (key, label, kind = 'text', more = {}) => <Field label={tr(label)}><input type={kind} value={value(key)} onChange={e => edit({ [key]: e.target.value })} {...more} /></Field>;
  const title = input('title', 'quick.title', 'text', { required: true, maxLength: QUICK_LIMITS.title });

  return <div ref={overlay} className="modal-overlay quick-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !text) onClose(); }} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); leave(); } }}>
    <form className="quick-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onSubmit={submit}>
      <div className="quick-head"><h2 id={titleId}>{tr('quick.heading')}</h2><button type="button" className="icon-button" aria-label={tr('quick.close')} title={tr('quick.close')} onClick={leave}><X size={20} /></button></div>
      <Field label={tr('quick.phrase')}><input ref={field} type="text" value={text} maxLength={QUICK_LIMITS.text} autoComplete="off" enterKeyHint="done" placeholder={tr('quick.placeholder')} onChange={e => write(e.target.value)} /></Field>
      <small className="muted">{!parsed ? <><Mic size={13} aria-hidden="true" /> {tr('quick.dictate')}</> : tr('quick.where', { space: spaceName })}</small>
      {!parsed ? <ul className="quick-examples">{['bill', 'event', 'task', ...(homeId && !demo ? ['shopping'] : [])].filter(t => types.includes(t)).map(t => <li key={t}><button type="button" className="btn btn-soft" onClick={() => { write(tr('quick.example.' + t)); field.current?.focus(); }}>{tr('quick.example.' + t)}</button></li>)}</ul> : <>
        <fieldset className="quick-types"><legend>{tr('quick.as')}</legend>{types.map(t => { const Icon = ICONS[t]; return <label key={t} className={t === type ? 'quick-type selected' : 'quick-type'}><input type="radio" name="quick-type" checked={t === type} onChange={() => setChosen(t)} /><Icon size={16} aria-hidden="true" /> {tr('quick.type.' + t)}</label>; })}</fieldset>
        {type === 'shopping' && (items.length ? <ul className="quick-items">{items.map(i => <li key={i.title}><span>{i.quantity !== '1' && <b>{i.quantity} </b>}{i.title}</span><button type="button" className="icon-button" aria-label={tr('quick.dropNamed', { title: i.title })} title={tr('quick.drop')} onClick={() => edit({ items: items.filter(x => x !== i) })}><X size={16} /></button></li>)}</ul> : <p className="muted">{tr('quick.error.items')}</p>)}
        {type === 'task' && <>{title}{input('date', 'quick.dueOptional', 'date')}</>}
        {type === 'event' && <>{title}<div className="extra-row">{input('date', 'quick.day', 'date', { required: true })}{value('until') && input('until', 'quick.until', 'date', { min: value('date') || undefined })}{input('time', 'quick.time', 'time')}{value('time') && input('ends', 'quick.ends', 'time')}</div></>}
        {type === 'bill' && <>{title}<div className="extra-row"><Field label={tr('quick.amount')}><DecimalInput min="0" value={value('amount')} onChange={e => edit({ amount: e.target.value })} /></Field>{input('date', 'quick.due', 'date')}</div>
          <Field label={tr('quick.category')}><select value={value('category') || 'Altro'} onChange={e => edit({ category: e.target.value })}>{BILL_CATEGORIES.map(c => <option key={c} value={c}>{tr('billCategory.' + c)}</option>)}</select></Field></>}
        {type === 'note' && <Field label={tr('quick.message')}><textarea rows={3} maxLength={600} required value={value('body')} onChange={e => edit({ body: e.target.value })} /></Field>}
        <button className="btn btn-primary" disabled={busy}>{tr('quick.save.' + type)}</button></>}
    </form></div>;
}

// I testi arrivano quando si apre la finestra (lib/i18n-dicts/<lingua>.quick.json).
// Senza rete la finestra si apre lo stesso e lo dice, invece di non fare niente.
function QuickProblem({ onClose }) {
  const { t } = useLanguage();
  return <div className="modal-overlay quick-overlay"><div className="quick-dialog"><LoadProblem /><button type="button" className="btn btn-soft" onClick={onClose}>{t('ui.close')}</button></div></div>;
}
export default withSection('quick', QuickForm, { loading: () => null, failed: QuickProblem });
