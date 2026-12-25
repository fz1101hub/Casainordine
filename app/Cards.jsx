'use client';
// Tessere e buoni (scelta dell'utente del 25 dicembre 2026, giro 14; migrate_v95): tessere fedeltà con il codice
// a tutto schermo per la cassa, carte regalo con il saldo che scala e buoni con la scadenza. I codici si
// disegnano nel telefono (lib/barcode.mjs, qrcode); l'avviso lo manda lib/voucher-alerts.mjs.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, CreditCard, Info, Pencil, Plus, QrCode, RotateCcw, Ticket, Trash2, X } from 'lucide-react';
import { useLanguage, useSection, LoadProblem } from './LanguageProvider';
import { readFailed } from './read-state';
import { askConfirm } from './ConfirmDialog';
import DecimalInput from './DecimalInput';
import { useBackLayer } from './use-back';
import { inertOutside } from './inert-outside';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectAll, selectIn } from '../lib/select-all.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { CODE_FORMATS, barcodeBars, barcodeModules } from '../lib/barcode.mjs';
import { CARD_KINDS, CARD_LIMITS, CARD_REMIND, DETECTOR_FORMATS, balanceOf, cardGroups, cardState, daysTo, normalizeCard, normalizeUse } from '../lib/cards.mjs';

const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const EMPTY = { cards: [], uses: [] };

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }
// Il codice, sempre nero su bianco anche con il tema scuro: i lettori delle casse vogliono contrasto e margini.
function Code({ code, format, label }) {
  const [image, setImage] = useState('');
  const modules = useMemo(() => barcodeModules(code, format), [code, format]);
  useEffect(() => {
    let live = true;
    setImage('');
    if (format === 'qr') import('qrcode').then(m => m.default.toDataURL(code, { errorCorrectionLevel: 'M', width: 640, margin: 3 })).then(data => { if (live) setImage(data); }).catch(() => {});
    return () => { live = false; };
  }, [code, format]);
  if (format === 'qr') return image ? <img className="card-qr" src={image} width={300} height={300} alt={label} /> : null;
  if (!modules) return null;
  const width = modules.length + 24;
  return <svg className="card-barcode" viewBox={`0 0 ${width} ${Math.round(width * 0.42)}`} role="img" aria-label={label} shapeRendering="crispEdges" preserveAspectRatio="none">
    <rect width="100%" height="100%" fill="white" />{barcodeBars(modules).map(([x, w]) => <rect key={x} x={x + 12} y="6" width={w} height={Math.round(width * 0.42) - 12} fill="black" />)}</svg>;
}
// A tutto schermo per la cassa; lo schermo resta acceso finché è aperto (dove il telefono lo permette).
function CodeDialog({ card, tr, onClose }) {
  const overlay = useRef(null), close = useRef(null);
  useBackLayer(true, onClose);
  useEffect(() => {
    const release = inertOutside(overlay.current), before = document.activeElement;
    close.current?.focus();
    let lock = null, open = true;
    navigator.wakeLock?.request('screen').then(l => { if (open) lock = l; else l.release(); }).catch(() => {});
    return () => { open = false; release(); lock?.release().catch(() => {}); setTimeout(() => before?.focus?.(), 0); };
  }, []);
  return <div ref={overlay} className="modal-overlay card-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
    <div className="card-dialog" role="dialog" aria-modal="true" aria-label={tr('cards.codeOf', { title: card.title })}>
      <div className="card-dialog-head"><h2>{card.title}</h2><button ref={close} type="button" className="icon-button" aria-label={tr('cards.close')} title={tr('cards.close')} onClick={onClose}><X size={20} /></button></div>
      {card.holder && <p>{card.holder}</p>}
      <div className="card-code" style={{ background: 'white', color: 'black' }}><Code code={card.code} format={card.code_format} label={tr('cards.codeOf', { title: card.title })} /><p className="card-number">{card.code}</p></div></div></div>;
}

function CardsSection({ client, demo, user, homeId, canWrite, onNotify = () => {} }) {
  const { t: tr, date, money } = useLanguage();
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), beginLoad = useLatestRequest();
  const [data, setData] = useState(EMPTY), [loading, setLoading] = useState(!demo), [missing, setMissing] = useState(null), [working, setWorking] = useState(false);
  const [form, setForm] = useState(null), [use, setUse] = useState(null), [open, setOpen] = useState(null), [canScan, setCanScan] = useState(false);
  const today = todayRome(), writable = demo || canWrite, euro = value => money((Number(value) || 0) / 100);
  const day = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' });
  useEffect(() => { setCanScan(typeof window.BarcodeDetector !== 'undefined'); }, []);

  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id) { setLoading(false); return; }
    setLoading(true);
    const cards = await selectAll(count => { const q = client.from('home_cards').select('*', count ? { count: 'exact' } : undefined); return (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)).order('id'); });
    const gifts = (cards.data || []).filter(c => c.kind === 'gift').map(c => c.id);
    const uses = gifts.length ? await selectIn((part, count) => client.from('home_card_uses').select('*', count ? { count: 'exact' } : undefined).in('card_id', part).order('id'), gifts) : { data: [] };
    if (!fresh()) return;
    setLoading(false);
    const error = cards.error || uses.error;
    if (error) { if (MISSING_TABLE.has(error.code)) setMissing(true); else { setMissing(readFailed); notifyNow(friendlyError(error, trNow), { error: true }); } return; }
    setMissing(false); setData({ cards: cards.data || [], uses: uses.data || [] });
  }, [client, demo, homeId, user?.id, beginLoad, notifyNow, trNow]);
  useEffect(() => { setMissing(null); setData(EMPTY); setForm(null); setUse(null); setOpen(null); load(); }, [load]);

  const groups = useMemo(() => cardGroups(data.cards, data.uses, today), [data, today]);
  const failed = error => { if (error) onNotify(friendlyError(error, tr), { error: true }); return Boolean(error); };
  const put = (key, row) => setData(d => ({ ...d, [key]: d[key].some(x => x.id === row.id) ? d[key].map(x => (x.id === row.id ? row : x)) : [...d[key], row] }));
  async function saving(work) { if (!writable || working) return; setWorking(true); try { await work(); } finally { setWorking(false); } }
  async function write(table, key, id, value, extra = {}) {
    if (demo) return { data: { created_at: new Date().toISOString(), used_on: null, ...(id ? data[key].find(r => r.id === id) : { id: uid() }), ...extra, ...value } };
    return id ? client.from(table).update(value).eq('id', id).select('*').single() : client.from(table).insert({ ...value, ...extra }).select('*').single();
  }
  const saveCard = event => { event.preventDefault(); saving(async () => {
    const result = normalizeCard(form);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && data.cards.length >= CARD_LIMITS.perSpace) { onNotify(tr('cards.error.limit'), { error: true }); return; }
    const { data: row, error } = await write('home_cards', 'cards', form.id, result.value, form.id ? {} : { user_id: user?.id, home_id: homeId || null });
    if (failed(error)) return;
    put('cards', row); setForm(null); onNotify(tr('cards.saved', { title: row.title }));
  }); };
  const saveUse = (event, card) => { event.preventDefault(); saving(async () => {
    const balance = balanceOf(card, data.uses), result = normalizeUse(use, { balance, today });
    if (result.error) { onNotify(tr(result.error, { amount: euro(balance) }), { error: true }); return; }
    const { data: row, error } = await write('home_card_uses', 'uses', null, result.value, { card_id: card.id });
    // Un altro può averla usata intanto: si rilegge il saldo vero.
    if (failed(error)) { load(); return; }
    put('uses', row); setUse(null); onNotify(tr('cards.useSaved', { title: card.title, amount: euro(balance - row.amount_cents) }));
  }); };
  const setUsed = (card, on, undoing = false) => saving(async () => {
    const { data: row, error } = await write('home_cards', 'cards', card.id, { used_on: on });
    if (failed(error)) return;
    put('cards', row);
    onNotify(tr(on ? 'cards.usedDone' : 'cards.reopened', { title: card.title }), on && !undoing ? { action: { text: tr('undo.action'), label: tr('undo.action'), run: () => setUsed(card, null, true) } } : undefined);
  });
  async function remove(table, key, row, title, question) {
    if (!writable || !(await askConfirm(question, { danger: true, confirmLabel: tr('cards.delete') }))) return;
    if (!demo && failed((await client.from(table).delete().eq('id', row.id)).error)) return;
    const before = data;
    setData(d => ({ cards: d.cards.filter(c => c.id !== row.id), uses: d.uses.filter(u => u.id !== row.id && u.card_id !== row.id) })); setForm(null);
    await notifyDeleted({ client, demo, table, id: row.id, title, message: tr('cards.deleted', { title }), tr, onNotify, reload: load, restore: () => setData(before) });
  }
  // Il codice da una foto della tessera: solo dove il browser sa leggerli; la foto non si salva e non si manda.
  async function scan(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    try {
      const supported = (await window.BarcodeDetector.getSupportedFormats?.()) || Object.keys(DETECTOR_FORMATS), detector = new window.BarcodeDetector({ formats: Object.keys(DETECTOR_FORMATS).filter(f => supported.includes(f)) });
      const image = await createImageBitmap(file), found = (await detector.detect(image)).find(c => DETECTOR_FORMATS[c.format] && c.rawValue);
      image.close?.();
      if (!found) { onNotify(tr('cards.scanNone'), { error: true }); return; }
      setForm(f => (f ? { ...f, code: found.rawValue, code_format: DETECTOR_FORMATS[found.format] } : f)); onNotify(tr('cards.scanDone'));
    } catch { onNotify(tr('cards.scanNone'), { error: true }); }
  }

  const set = patch => setForm(f => ({ ...f, ...patch }));
  const edit = card => { setUse(null); setForm({ id: card.id, kind: card.kind, title: card.title, holder: card.holder || '', code: card.code || '', code_format: card.code_format || '', amount: card.amount_cents ? card.amount_cents / 100 : '', expires_on: card.expires_on || '', remind_days: card.remind_days === null ? '' : String(card.remind_days), notes: card.notes || '' }); };
  const add = kind => { setUse(null); setForm({ id: null, kind, title: '', holder: '', code: '', code_format: '', amount: '', expires_on: '', remind_days: '14', notes: '' }); };
  const cardForm = () => <form className="extra-form cards-form" onSubmit={saveCard}><h3>{tr(form.id ? 'cards.editTitle' : form.kind === 'loyalty' ? 'cards.addLoyalty' : 'cards.addVoucher')}</h3>
    {(form.kind !== 'loyalty' || form.id) && <Field label={tr('cards.kind')}><select value={form.kind} onChange={e => set({ kind: e.target.value })}>{CARD_KINDS.filter(k => k !== 'loyalty' || form.kind === 'loyalty' || form.id).map(k => <option key={k} value={k}>{tr('cards.kind.' + k)}</option>)}</select></Field>}
    <Field label={tr('cards.title')}><input required minLength={2} maxLength={CARD_LIMITS.title} value={form.title} placeholder={tr('cards.titlePlaceholder.' + form.kind)} onChange={e => set({ title: e.target.value })} /></Field>
    {form.kind === 'loyalty' && <Field label={tr('cards.holder')}><input maxLength={CARD_LIMITS.holder} value={form.holder} onChange={e => set({ holder: e.target.value })} /></Field>}
    <div className="extra-row"><Field label={tr('cards.code')}><input maxLength={300} autoComplete="off" autoCapitalize="none" spellCheck={false} value={form.code} onChange={e => set({ code: e.target.value })} /></Field>
      <Field label={tr('cards.format')}><select value={form.code_format} onChange={e => set({ code_format: e.target.value })}><option value="">{tr('cards.format.auto')}</option>{CODE_FORMATS.map(f => <option key={f} value={f}>{tr('cards.format.' + f)}</option>)}</select></Field></div>
    {canScan && <label className="btn btn-soft cards-scan"><Camera size={15} /> {tr('cards.scan')}<input type="file" accept="image/*" className="cards-file" onChange={scan} /></label>}
    <small className="muted">{tr('cards.codeHelp')}</small>
    {form.kind !== 'loyalty' && <Field label={tr(form.kind === 'gift' ? 'cards.amount' : 'cards.amountOptional')}><DecimalInput required={form.kind === 'gift'} min="0.01" max={CARD_LIMITS.maxCents / 100} value={form.amount} onChange={e => set({ amount: e.target.value })} /></Field>}
    <div className="extra-row"><Field label={tr('cards.expires')}><input type="date" value={form.expires_on} onChange={e => set({ expires_on: e.target.value })} /></Field>
      {form.expires_on && <Field label={tr('cards.remind')}><select value={form.remind_days} onChange={e => set({ remind_days: e.target.value })}><option value="">{tr('cards.remind.none')}</option>{CARD_REMIND.map(n => <option key={n} value={String(n)}>{tr('cards.remind.days', { count: n })}</option>)}</select></Field>}</div>
    <Field label={tr('cards.notes')}><input maxLength={CARD_LIMITS.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('cards.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('cards.cancel')}</button></div></form>;
  const manage = card => writable && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('cards.editNamed', { title: card.title })} title={tr('cards.edit')} onClick={() => edit(card)}><Pencil size={16} /></button>
    <button type="button" className="icon-button danger" aria-label={tr('cards.deleteNamed', { title: card.title })} title={tr('cards.delete')} onClick={() => remove('home_cards', 'cards', card, card.title, tr('cards.deleteConfirm', { title: card.title }))}><Trash2 size={16} /></button></div>;
  const show = card => card.code && <button type="button" className="btn btn-primary cards-show" aria-label={tr('cards.showNamed', { title: card.title })} onClick={() => setOpen(card)}><QrCode size={16} /> {tr('cards.show')}</button>;
  const expiry = card => { const state = cardState(card, data.uses, today), days = card.expires_on ? daysTo(today, card.expires_on) : null; return !card.expires_on ? '' : state === 'expired' ? tr('cards.expiredOn', { date: day(card.expires_on) }) : days === 0 ? tr('cards.expiresToday') : days <= CARD_LIMITS.soonDays ? tr('cards.expiresIn', { count: days }) : tr('cards.expiresOn', { date: day(card.expires_on) }); };
  const row = card => {
    const state = cardState(card, data.uses, today), balance = balanceOf(card, data.uses), uses = data.uses.filter(u => u.card_id === card.id).sort((a, b) => b.on_date.localeCompare(a.on_date) || String(b.created_at).localeCompare(String(a.created_at))), closed = ['used', 'expired'].includes(state);
    return <li key={card.id} className="cards-row"><div className="cards-head"><div><b>{card.title}</b>
      <small>{[card.holder, card.kind !== 'loyalty' ? tr('cards.kind.' + card.kind) : '', card.kind === 'voucher' && card.amount_cents ? euro(card.amount_cents) : ''].filter(Boolean).join(' · ')}</small>
      {card.kind === 'gift' && <span className="cards-balance">{tr('cards.balance', { amount: euro(balance), total: euro(card.amount_cents) })}</span>}
      {card.expires_on && <small><span className={state === 'soon' || state === 'expired' ? 'extra-pill cards-soon' : ''}>{expiry(card)}</span></small>}
      {card.used_on && <small>{tr('cards.usedOn', { date: day(card.used_on) })}</small>}{card.notes && <small>{card.notes}</small>}</div>{manage(card)}</div>
      <div className="extra-buttons cards-actions">{!closed && show(card)}
        {writable && !closed && card.kind === 'gift' && use?.id !== card.id && <button type="button" className="btn btn-soft" aria-label={tr('cards.useNamed', { title: card.title })} onClick={() => { setForm(null); setUse({ id: card.id, amount: '', on_date: today, note: '' }); }}>{tr('cards.use')}</button>}
        {writable && !closed && card.kind === 'voucher' && <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('cards.usedNamed', { title: card.title })} onClick={() => setUsed(card, today)}><Check size={15} /> {tr('cards.used')}</button>}
        {writable && card.used_on && <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('cards.reopenNamed', { title: card.title })} onClick={() => setUsed(card, null)}><RotateCcw size={15} /> {tr('cards.reopen')}</button>}</div>
      {use?.id === card.id && <form className="extra-form cards-form" onSubmit={e => saveUse(e, card)}><div className="extra-row"><Field label={tr('cards.useAmount')}><DecimalInput required min="0.01" max={balance / 100} value={use.amount} onChange={e => setUse(u => ({ ...u, amount: e.target.value }))} /></Field>
        <Field label={tr('cards.useDate')}><input type="date" required max={today} value={use.on_date} onChange={e => setUse(u => ({ ...u, on_date: e.target.value }))} /></Field></div>
        <Field label={tr('cards.useNote')}><input maxLength={CARD_LIMITS.note} value={use.note} onChange={e => setUse(u => ({ ...u, note: e.target.value }))} /></Field>
        <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('cards.save')}</button><button type="button" className="btn btn-soft" onClick={() => setUse(null)}>{tr('cards.cancel')}</button></div></form>}
      {uses.length > 0 && <details className="cards-uses"><summary>{tr('cards.uses', { count: uses.length })}</summary><ul>{uses.map(u => { const title = `${euro(u.amount_cents)}, ${day(u.on_date)}`; return <li key={u.id}><span>{euro(u.amount_cents)} · {day(u.on_date)}{u.note ? ` · ${u.note}` : ''}</span>{writable && <button type="button" className="icon-button danger" aria-label={tr('cards.deleteNamed', { title })} title={tr('cards.delete')} onClick={() => remove('home_card_uses', 'uses', u, title, tr('cards.deleteUseConfirm', { title }))}><Trash2 size={15} /></button>}</li>; })}</ul></details>}
      {form?.id === card.id && cardForm()}</li>;
  };

  return <div className="extra-main cards">
    <div className="page-heading"><div><div className="eyebrow">{tr('cards.eyebrow')}</div><h1>{tr('nav.cards')}</h1><p>{tr('cards.help')}</p></div></div>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('cards.migration')}</p></div>}
    {demo && <div className="informative"><Info size={17} /><p>{tr('cards.demo')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <div className="extra-layout">
      <section className="panel extra-panel" aria-labelledby="cards-loyalty"><h2 id="cards-loyalty"><CreditCard size={19} /> {tr('cards.loyalty')}</h2>
        {groups.loyalty.length ? <ul className="cards-list">{groups.loyalty.map(row)}</ul> : <p className="muted">{tr('cards.noLoyalty')}</p>}
        {writable && (form && !form.id && form.kind === 'loyalty' ? cardForm() : <button type="button" className="btn btn-soft" onClick={() => add('loyalty')}><Plus size={15} /> {tr('cards.addLoyalty')}</button>)}</section>
      <section className="panel extra-panel" aria-labelledby="cards-vouchers"><h2 id="cards-vouchers"><Ticket size={19} /> {tr('cards.vouchers')}</h2>
        {groups.vouchers.length ? <ul className="cards-list">{groups.vouchers.map(row)}</ul> : <p className="muted">{tr('cards.noVouchers')}</p>}
        {writable && (form && !form.id && form.kind !== 'loyalty' ? cardForm() : <button type="button" className="btn btn-soft" onClick={() => add('gift')}><Plus size={15} /> {tr('cards.addVoucher')}</button>)}
        {groups.closed.length > 0 && <details className="cards-closed"><summary>{tr('cards.closed', { count: groups.closed.length })}</summary><ul className="cards-list">{groups.closed.map(row)}</ul></details>}</section>
    </div>)}
    {open && <CodeDialog card={open} tr={tr} onClose={() => setOpen(null)} />}
  </div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.cards.json).
export default function Cards(props) {
  const { t } = useLanguage();
  return useSection('cards') ? <CardsSection {...props} /> : <p className="import-progress" role="status">{t('general.loading')}</p>;
}
