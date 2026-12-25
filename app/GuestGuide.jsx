'use client';
// Guida per gli ospiti (scelta dell'utente del 25 dicembre 2026, giro 13; migrate_v93): Wi-Fi con il codice da
// inquadrare, istruzioni della casa, numeri utili, foglio da stampare e link a scadenza per gli ospiti o per
// chi bada alla casa. La pagina che si apre dal link è app/ospiti/[token]/page.jsx.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, BookOpenText, Copy, Eye, EyeOff, Info, KeyRound, Link2, MapPin, Pencil, Phone, Plus, Printer, Share2, Trash2, Wifi, X } from 'lucide-react';
import { useLanguage, useSection, LoadProblem } from './LanguageProvider';
import { readFailed } from './read-state';
import { askConfirm } from './ConfirmDialog';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectAll, selectIn } from '../lib/select-all.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { GUIDE_LIMITS, LINK_DAYS, TOPICS, WIFI_SECURITY, dialable, guestUrl, guideParts, linkState, moveItem, nextPosition, normalizeGuide, normalizeGuideItem, normalizeWifi, wifiCode } from '../lib/guest-guide.mjs';

const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const LINK_COLUMNS = 'id,guide_id,created_by,label,sitter,expires_at,revoked_at,created_at';
const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const EMPTY = { guides: [], items: [], links: [] };

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }
// Il codice da inquadrare: si disegna nel telefono, il contenuto non va da nessuna parte.
function QrCode({ text, label, size = 200 }) {
  const [image, setImage] = useState('');
  useEffect(() => {
    let live = true;
    setImage('');
    if (text) import('qrcode').then(m => m.default.toDataURL(text, { errorCorrectionLevel: 'M', width: size * 2, margin: 2 })).then(data => { if (live) setImage(data); }).catch(() => {});
    return () => { live = false; };
  }, [text, size]);
  return image ? <img className="guide-qr" width={size} height={size} src={image} alt={label} /> : null;
}
const Lines = ({ text }) => <p className="guide-text">{text}</p>;

function GuideSection({ client, demo, user, homeId, homeName, canWrite, onNotify = () => {} }) {
  const { t: tr, date } = useLanguage();
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), beginLoad = useLatestRequest();
  const [data, setData] = useState(EMPTY), [loading, setLoading] = useState(!demo), [missing, setMissing] = useState(null), [working, setWorking] = useState(false);
  const [selected, setSelected] = useState(''), [form, setForm] = useState(null), [shown, setShown] = useState(false), [made, setMade] = useState(null), [printing, setPrinting] = useState(false);
  const writable = demo || canWrite;

  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id) { setLoading(false); return; }
    setLoading(true);
    const scope = query => (homeId ? query.eq('home_id', homeId) : query.eq('user_id', user.id).is('home_id', null));
    const guides = await selectAll(count => scope(client.from('home_guides').select('*', count ? { count: 'exact' } : undefined)).order('created_at').order('id'));
    const ids = (guides.data || []).map(g => g.id), read = (table, columns) => (ids.length ? selectIn((part, count) => client.from(table).select(columns, count ? { count: 'exact' } : undefined).in('guide_id', part).order('id'), ids) : { data: [] });
    const [items, links] = guides.error ? [{}, {}] : await Promise.all([read('home_guide_items', '*'), canWrite ? read('home_guide_links', LINK_COLUMNS) : { data: [] }]);
    if (!fresh()) return;
    setLoading(false);
    const error = guides.error || items.error || links.error;
    if (error) { if (MISSING_TABLE.has(error.code)) setMissing(true); else { setMissing(readFailed); notifyNow(friendlyError(error, trNow), { error: true }); } return; }
    setMissing(false); setData({ guides: guides.data || [], items: items.data || [], links: links.data || [] });
  }, [client, demo, homeId, user?.id, canWrite, beginLoad, notifyNow, trNow]);
  useEffect(() => { setMissing(null); setData(EMPTY); setForm(null); setSelected(''); setMade(null); setShown(false); load(); }, [load]);
  // Il foglio da stampare compare solo per la stampa.
  useEffect(() => {
    if (!printing) return undefined;
    const done = () => setPrinting(false), timer = setTimeout(() => window.print(), 400);
    window.addEventListener('afterprint', done);
    return () => { clearTimeout(timer); window.removeEventListener('afterprint', done); };
  }, [printing]);

  const guide = data.guides.find(g => g.id === selected) || data.guides[0] || null;
  const items = useMemo(() => data.items.filter(i => i.guide_id === guide?.id), [data.items, guide?.id]);
  const parts = useMemo(() => guideParts(items), [items]);
  const links = useMemo(() => data.links.filter(l => l.guide_id === guide?.id).sort((a, b) => b.created_at.localeCompare(a.created_at)), [data.links, guide?.id]);
  const failed = error => { if (error) onNotify(friendlyError(error, tr), { error: true }); return Boolean(error); };
  const put = (key, rows) => setData(d => ({ ...d, [key]: [...d[key].map(x => rows.find(r => r.id === x.id) || x), ...rows.filter(r => !d[key].some(x => x.id === r.id))] }));
  const set = patch => setForm(f => ({ ...f, ...patch }));
  const refuse = key => { onNotify(tr(key), { error: true }); };
  async function saving(work) { if (!writable || working) return; setWorking(true); try { await work(); } finally { setWorking(false); } }
  async function write(table, key, id, value, extra = {}) {
    if (demo) return { data: { created_at: new Date().toISOString(), ...(id ? data[key].find(r => r.id === id) : { id: uid() }), ...extra, ...value } };
    return id ? client.from(table).update(value).eq('id', id).select('*').single() : client.from(table).insert({ ...value, ...extra }).select('*').single();
  }

  const saveGuide = event => { event.preventDefault(); saving(async () => {
    const result = normalizeGuide(form);
    if (result.error) return refuse(result.error);
    if (!form.id && data.guides.length >= GUIDE_LIMITS.guides) return refuse('guide.error.limit');
    const { data: row, error } = await write('home_guides', 'guides', form.id, result.value, { user_id: user?.id, home_id: homeId || null, ...(demo && !form.id ? { wifi_name: '', wifi_password: '', wifi_security: 'WPA', wifi_hidden: false } : {}) });
    if (failed(error)) return undefined;
    put('guides', [row]); setSelected(row.id); setForm(null); onNotify(tr('guide.saved', { title: row.name })); return undefined;
  }); };
  const saveWifi = event => { event.preventDefault(); saving(async () => {
    const result = normalizeWifi(form);
    if (result.error) return refuse(result.error);
    const { data: row, error } = await write('home_guides', 'guides', guide.id, result.value);
    if (failed(error)) return undefined;
    put('guides', [row]); setForm(null); onNotify(tr('guide.saved', { title: tr('guide.wifi') })); return undefined;
  }); };
  const saveItem = event => { event.preventDefault(); saving(async () => {
    const result = normalizeGuideItem(form);
    if (result.error) return refuse(result.error);
    if (!form.id && items.length >= GUIDE_LIMITS.items) return refuse('guide.error.limit');
    const { data: row, error } = await write('home_guide_items', 'items', form.id, result.value, form.id ? {} : { guide_id: guide.id, kind: form.kind, position: nextPosition(items) });
    if (failed(error)) return undefined;
    put('items', [row]); setForm(null); onNotify(tr('guide.saved', { title: row.title })); return undefined;
  }); };
  const move = (item, direction) => saving(async () => {
    const changed = moveItem(items, item.id, direction);
    for (const row of changed) if (!demo && failed((await client.from('home_guide_items').update({ position: row.position }).eq('id', row.id)).error)) { load(); return; }
    put('items', changed);
  });
  const createLink = event => { event.preventDefault(); saving(async () => {
    if (demo) return refuse('guide.demoLink');
    const { data: row, error } = await client.rpc('v93_guide_link', { p_guide: guide.id, p_label: form.label.trim(), p_sitter: form.sitter, p_days: Number(form.days) });
    if (failed(error)) return undefined;
    const { token, ...link } = row;
    put('links', [link]); setForm(null); setMade({ id: link.id, url: guestUrl(window.location.origin, token), blocked: false });
    onNotify(tr('guide.linkCreated'));
    // La pagina del link la prepara il server: se gli manca la chiave del database, lo si dice subito.
    try {
      const { data: { session } } = await client.auth.getSession(), res = await fetch('/api/status', { headers: { Authorization: `Bearer ${session?.access_token || ''}` } });
      const database = res.ok ? (await res.json()).items?.find(i => i.key === 'database') : null;
      if (database && database.state !== 'ok') setMade(m => (m?.id === link.id ? { ...m, blocked: true } : m));
    } catch { /* senza risposta non si dice niente */ }
    return undefined;
  }); };
  async function revoke(link) {
    if (!(await askConfirm(tr('guide.revokeConfirm', { title: linkName(link) }), { danger: true, confirmLabel: tr('guide.revoke') }))) return;
    saving(async () => {
      if (failed((await client.rpc('v93_guide_link_revoke', { target: link.id })).error)) return;
      put('links', [{ ...link, revoked_at: new Date().toISOString() }]);
      if (made?.id === link.id) setMade(null);
      onNotify(tr('guide.revoked', { title: linkName(link) }));
    });
  }
  async function remove(table, row, title, question) {
    if (!writable || !(await askConfirm(question, { danger: true, confirmLabel: tr('guide.delete') }))) return;
    if (!demo && failed((await client.from(table).delete().eq('id', row.id)).error)) return;
    const before = { ...data, links: table === 'home_guides' ? data.links.filter(l => l.guide_id !== row.id) : data.links }, gone = x => x.id === row.id || x.guide_id === row.id;
    setData(d => ({ guides: d.guides.filter(x => !gone(x)), items: d.items.filter(x => !gone(x)), links: d.links.filter(x => !gone(x)) }));
    setForm(null); if (table === 'home_guides') { setSelected(''); setMade(null); }
    await notifyDeleted({ client, demo, table, id: row.id, title, message: tr('guide.deleted', { title }), tr, onNotify, reload: load, restore: () => setData(before) });
  }
  async function copy(text) { try { await navigator.clipboard.writeText(text); onNotify(tr('guide.copied')); } catch { onNotify(tr('guide.copyFailed'), { error: true }); } }
  async function share(url) { try { await navigator.share({ title: guide.name, url }); } catch (error) { if (error?.name !== 'AbortError') copy(url); } }

  const linkName = link => link.label || tr(link.sitter ? 'guide.forSitter' : 'guide.forGuests');
  const day = stamp => date(todayRome(new Date(stamp)), { day: 'numeric', month: 'long', year: 'numeric' }), is = (type, id = null) => form?.type === type && (form.id || null) === id;
  const buttons = <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('guide.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('guide.cancel')}</button></div>;
  const text = (key, label, max, more = {}) => <Field label={tr(label)}><input maxLength={max} value={form[key]} onChange={e => set({ [key]: e.target.value })} {...more} /></Field>;
  const area = (key, label, max, more = {}) => <Field label={tr(label)}><textarea rows={4} maxLength={max} value={form[key]} onChange={e => set({ [key]: e.target.value })} {...more} /></Field>;
  const check = (key, label) => <label className="extra-toggle"><input type="checkbox" checked={form[key]} onChange={e => set({ [key]: e.target.checked })} />{tr(label)}</label>;

  const guideForm = () => <form className="extra-form guide-form" onSubmit={saveGuide}><h3>{tr(form.id ? 'guide.editGuide' : 'guide.newGuide')}</h3>
    {text('name', 'guide.name', GUIDE_LIMITS.name, { required: true, placeholder: tr('guide.namePlaceholder') })}{area('welcome', 'guide.welcome', GUIDE_LIMITS.welcome, { placeholder: tr('guide.welcomePlaceholder') })}{text('address', 'guide.address', GUIDE_LIMITS.address)}{buttons}</form>;
  const wifiForm = () => <form className="extra-form guide-form" onSubmit={saveWifi}>
    {text('wifi_name', 'guide.wifiName', 32, { autoComplete: 'off', autoCapitalize: 'none', spellCheck: false })}
    <Field label={tr('guide.security')}><select value={form.wifi_security} onChange={e => set({ wifi_security: e.target.value })}>{WIFI_SECURITY.map(s => <option key={s} value={s}>{tr('guide.security.' + s)}</option>)}</select></Field>
    {form.wifi_security !== 'nopass' && text('wifi_password', 'guide.wifiPassword', GUIDE_LIMITS.wifiPassword, { autoComplete: 'off', autoCapitalize: 'none', spellCheck: false })}
    {check('wifi_hidden', 'guide.wifiHidden')}<small className="muted">{tr('guide.wifiHelp')}</small>{buttons}</form>;
  const itemForm = () => { const phone = form.kind === 'phone'; return <form className="extra-form guide-form" onSubmit={saveItem}><h3>{tr(form.id ? 'guide.editItem' : phone ? 'guide.addPhone' : 'guide.addInfo')}</h3>
    {!phone && !form.id && <div className="guide-topics" role="group" aria-label={tr('guide.topics')}>{TOPICS.map(topic => <button key={topic} type="button" className="btn btn-soft" onClick={() => set({ title: tr('guide.topic.' + topic) })}>{tr('guide.topic.' + topic)}</button>)}</div>}
    {text('title', phone ? 'guide.who' : 'guide.title', GUIDE_LIMITS.title, { required: true, minLength: 2 })}
    {phone && text('phone', 'guide.phone', GUIDE_LIMITS.phone, { required: true, type: 'tel' })}
    {phone ? text('body', 'guide.phoneNote', 200) : area('body', 'guide.body', GUIDE_LIMITS.body, { required: true })}
    {check('sitter_only', 'guide.sitterOnly')}{buttons}</form>; };
  const newItem = kind => setForm({ type: 'item', id: null, kind, title: '', body: '', phone: '', sitter_only: false });
  const itemRow = (item, n, list) => <li key={item.id} className="guide-item"><div className="guide-item-head"><div><b>{item.title}</b>{item.sitter_only && <> <span className="extra-pill">{tr('guide.forSitter')}</span></>}
      {item.kind === 'phone' && <a className="guide-phone" href={`tel:${dialable(item.phone)}`}><Phone size={14} aria-hidden="true" /> {item.phone}</a>}</div>
    {writable && <div className="extra-buttons">
      {list.length > 1 && <><button type="button" className="icon-button" disabled={working || n === 0} aria-label={tr('guide.upNamed', { title: item.title })} title={tr('guide.up')} onClick={() => move(item, -1)}><ArrowUp size={16} /></button>
        <button type="button" className="icon-button" disabled={working || n === list.length - 1} aria-label={tr('guide.downNamed', { title: item.title })} title={tr('guide.down')} onClick={() => move(item, 1)}><ArrowDown size={16} /></button></>}
      <button type="button" className="icon-button" aria-label={tr('guide.editNamed', { title: item.title })} title={tr('guide.edit')} onClick={() => setForm({ type: 'item', id: item.id, kind: item.kind, title: item.title, body: item.body || '', phone: item.phone || '', sitter_only: Boolean(item.sitter_only) })}><Pencil size={16} /></button>
      <button type="button" className="icon-button danger" aria-label={tr('guide.deleteNamed', { title: item.title })} title={tr('guide.delete')} onClick={() => remove('home_guide_items', item, item.title, tr('guide.deleteConfirm', { title: item.title }))}><Trash2 size={16} /></button></div>}</div>
    {item.body && <Lines text={item.body} />}{is('item', item.id) && itemForm()}</li>;
  const itemsPanel = (kind, list, Icon) => <section className="panel extra-panel" aria-labelledby={`guide-${kind}`}><h2 id={`guide-${kind}`}><Icon size={19} /> {tr(kind === 'phone' ? 'guide.phones' : 'guide.infos')}</h2>
    {list.length ? <ul className="guide-list">{list.map(itemRow)}</ul> : <p className="muted">{tr(kind === 'phone' ? 'guide.noPhones' : 'guide.noInfos')}</p>}
    {is('item') && form.kind === kind ? itemForm() : writable && <button type="button" className="btn btn-soft" onClick={() => newItem(kind)}><Plus size={15} /> {tr(kind === 'phone' ? 'guide.addPhone' : 'guide.addInfo')}</button>}</section>;
  const linkRow = link => { const state = linkState(link); return <li key={link.id} className="guide-item"><div className="guide-item-head"><div><b>{linkName(link)}</b> {link.label && <span className="extra-pill">{tr(link.sitter ? 'guide.forSitter' : 'guide.forGuests')}</span>}
      <small>{tr(state === 'active' ? 'guide.validUntil' : state === 'expired' ? 'guide.expiredOn' : 'guide.revokedOn', { date: day(state === 'revoked' ? link.revoked_at : link.expires_at) })}</small></div>
    {state === 'active' && <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('guide.revokeNamed', { title: linkName(link) })} onClick={() => revoke(link)}><X size={15} /> {tr('guide.revoke')}</button>}</div></li>; };
  const active = links.filter(l => linkState(l) === 'active'), ended = links.filter(l => linkState(l) !== 'active');

  return <div className={`extra-main guide${printing ? ' guide-printing' : ''}`}>
    <div className="page-heading"><div><div className="eyebrow">{tr('guide.eyebrow')}</div><h1>{tr('nav.guide')}</h1><p>{tr('guide.help')}</p></div></div>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('guide.migration')}</p></div>}
    {demo && <div className="informative"><Info size={17} /><p>{tr('guide.demo')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {data.guides.length > 1 && <Field label={tr('guide.choose')}><select value={guide.id} onChange={e => { setSelected(e.target.value); setForm(null); setMade(null); setShown(false); }}>{data.guides.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>}
      {!guide && <section className="panel extra-panel"><h2><BookOpenText size={19} /> {tr('guide.first')}</h2><p className="muted">{tr(writable ? 'guide.firstHelp' : 'guide.empty')}</p>
        {writable && (is('guide') ? guideForm() : <button type="button" className="btn btn-primary" onClick={() => setForm({ type: 'guide', id: null, name: homeName || '', welcome: '', address: '' })}><Plus size={15} /> {tr('guide.create')}</button>)}</section>}
      {guide && <div className="extra-layout">
        <section className="panel extra-panel" aria-labelledby="guide-name"><div className="guide-item-head"><h2 id="guide-name"><BookOpenText size={19} /> {guide.name}</h2>
          {writable && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('guide.editNamed', { title: guide.name })} title={tr('guide.edit')} onClick={() => setForm({ type: 'guide', id: guide.id, name: guide.name, welcome: guide.welcome || '', address: guide.address || '' })}><Pencil size={16} /></button>
            <button type="button" className="icon-button danger" aria-label={tr('guide.deleteNamed', { title: guide.name })} title={tr('guide.delete')} onClick={() => remove('home_guides', guide, guide.name, tr('guide.deleteGuideConfirm', { name: guide.name }))}><Trash2 size={16} /></button></div>}</div>
          {guide.welcome ? <Lines text={guide.welcome} /> : <p className="muted">{tr('guide.noWelcome')}</p>}{guide.address && <p><MapPin size={14} aria-hidden="true" /> {guide.address}</p>}
          {is('guide', guide.id) && guideForm()}
          <div className="extra-buttons guide-actions"><button type="button" className="btn btn-soft" onClick={() => setPrinting(true)}><Printer size={15} /> {tr('guide.print')}</button>
            {writable && data.guides.length < GUIDE_LIMITS.guides && !is('guide') && <button type="button" className="btn btn-soft" onClick={() => setForm({ type: 'guide', id: null, name: '', welcome: '', address: '' })}><Plus size={15} /> {tr('guide.another')}</button>}</div>
          {is('guide') && guideForm()}</section>
        <section className="panel extra-panel" aria-labelledby="guide-wifi"><h2 id="guide-wifi"><Wifi size={19} /> {tr('guide.wifi')}</h2>
          {guide.wifi_name ? <div className="guide-wifi"><QrCode text={wifiCode(guide)} label={tr('guide.qrAlt', { name: guide.wifi_name })} /><div><p>{tr('guide.wifiScan')}</p><dl><dt>{tr('guide.wifiName')}</dt><dd>{guide.wifi_name}</dd>
            {guide.wifi_security !== 'nopass' && <><dt>{tr('guide.wifiPassword')}</dt><dd>{guide.wifi_password ? <><code>{shown ? guide.wifi_password : '••••••••'}</code> <button type="button" className="icon-button" aria-pressed={shown} aria-label={tr('guide.showPassword')} title={tr('guide.showPassword')} onClick={() => setShown(v => !v)}>{shown ? <EyeOff size={16} /> : <Eye size={16} />}</button><button type="button" className="icon-button" aria-label={tr('guide.copyPassword')} title={tr('guide.copyPassword')} onClick={() => copy(guide.wifi_password)}><Copy size={16} /></button></> : tr('guide.noPassword')}</dd></>}</dl></div></div>
            : <p className="muted">{tr('guide.noWifi')}</p>}
          {is('wifi') ? wifiForm() : writable && <button type="button" className="btn btn-soft" onClick={() => setForm({ type: 'wifi', id: null, wifi_name: guide.wifi_name || '', wifi_password: guide.wifi_password || '', wifi_security: guide.wifi_security || 'WPA', wifi_hidden: Boolean(guide.wifi_hidden) })}>{guide.wifi_name ? <Pencil size={15} /> : <Plus size={15} />} {tr(guide.wifi_name ? 'guide.editWifi' : 'guide.addWifi')}</button>}</section>
        {itemsPanel('info', parts.infos, KeyRound)}{itemsPanel('phone', parts.phones, Phone)}
        {writable && <section className="panel extra-panel" aria-labelledby="guide-links"><h2 id="guide-links"><Link2 size={19} /> {tr('guide.links')}</h2><p className="muted">{tr('guide.linksHelp')}</p>
          {made && <div className="guide-made"><b>{tr('guide.linkReady')}</b><p>{tr('guide.linkOnce')}</p><code>{made.url}</code><QrCode text={made.url} label={tr('guide.linkQrAlt')} size={160} />
            {made.blocked && <p className="guide-blocked" role="alert"><Info size={15} aria-hidden="true" /> {tr('guide.linkBlocked')}</p>}
            <div className="extra-buttons"><button type="button" className="btn btn-primary" onClick={() => copy(made.url)}><Copy size={15} /> {tr('guide.copyLink')}</button>{typeof navigator !== 'undefined' && navigator.share && <button type="button" className="btn btn-soft" onClick={() => share(made.url)}><Share2 size={15} /> {tr('guide.share')}</button>}<button type="button" className="btn btn-soft" onClick={() => setMade(null)}>{tr('guide.cancel')}</button></div></div>}
          {active.length ? <ul className="guide-list">{active.map(linkRow)}</ul> : !made && <p className="muted">{tr('guide.noLinks')}</p>}
          {ended.length > 0 && <details className="guide-ended"><summary>{tr('guide.ended', { count: ended.length })}</summary><ul className="guide-list">{ended.map(linkRow)}</ul></details>}
          {is('link') ? <form className="extra-form guide-form" onSubmit={createLink}><h3>{tr('guide.addLink')}</h3>{text('label', 'guide.linkLabel', GUIDE_LIMITS.label, { placeholder: tr('guide.linkLabelPlaceholder') })}
            <fieldset className="guide-choice"><legend>{tr('guide.linkFor')}</legend>{[false, true].map(sitter => <label key={String(sitter)} className="extra-toggle"><input type="radio" name="guide-for" checked={form.sitter === sitter} onChange={() => set({ sitter })} /><span>{tr(sitter ? 'guide.forSitter' : 'guide.forGuests')}<small>{tr(sitter ? 'guide.forSitterHelp' : 'guide.forGuestsHelp')}</small></span></label>)}</fieldset>
            <Field label={tr('guide.linkDays')}><select value={form.days} onChange={e => set({ days: e.target.value })}>{LINK_DAYS.map(n => <option key={n} value={String(n)}>{tr('guide.days', { count: n })}</option>)}</select></Field>
            <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('guide.createLink')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('guide.cancel')}</button></div></form>
            : <button type="button" className="btn btn-soft" onClick={() => { setMade(null); setForm({ type: 'link', id: null, label: '', sitter: false, days: '7' }); }}><Plus size={15} /> {tr('guide.addLink')}</button>}</section>}
      </div>}
    </>)}
    {printing && guide && <div className="extra-print-only guide-sheet"><h1>{guide.name}</h1>{guide.welcome && <Lines text={guide.welcome} />}
      {guide.wifi_name && <section className="guide-sheet-wifi"><QrCode text={wifiCode(guide)} label={tr('guide.qrAlt', { name: guide.wifi_name })} size={170} /><div><h2>{tr('guide.wifi')}</h2><p>{tr('guide.wifiScan')}</p><p><b>{guide.wifi_name}</b></p>{guide.wifi_password && <p><code>{guide.wifi_password}</code></p>}</div></section>}
      {guideParts(items, { sitter: false }).infos.map(i => <section key={i.id}><h2>{i.title}</h2><Lines text={i.body} /></section>)}
      {guideParts(items, { sitter: false }).phones.length > 0 && <section><h2>{tr('guide.phones')}</h2><ul>{guideParts(items, { sitter: false }).phones.map(i => <li key={i.id}><b>{i.title}</b>: {i.phone}{i.body ? ` (${i.body})` : ''}</li>)}</ul></section>}</div>}
  </div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.guide.json).
export default function GuestGuide(props) {
  const { t } = useLanguage();
  return useSection('guide') ? <GuideSection {...props} /> : <p className="import-progress" role="status">{t('general.loading')}</p>;
}
