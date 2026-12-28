'use client';
// La pagina per l'altro genitore (app/Custody.jsx; migrate_v125): si crea un link, si sceglie che cosa si vede e se si può
// rispondere, si manda e quando serve si revoca. Il codice si vede una volta sola. La pagina è app/due-case/[token].
import { useCallback, useEffect, useState } from 'react';
import { Copy, ExternalLink, Link2, Plus, Share2, X } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import { askConfirm } from './ConfirmDialog';
import { useLatestRequest, useStableCallback } from './use-stable';
import { friendlyError } from '../lib/friendly-error.mjs';
import { homeName, parentName } from '../lib/custody.mjs';
import { other } from '../lib/custody-deals.mjs';
import { CUSTODY_LINK_DAYS, CUSTODY_LINK_LIMITS as K, custodyUrl, linkState } from '../lib/custody-link.mjs';

const COLUMNS = 'id,custody_id,created_by,label,show_money,show_log,can_write,expires_at,revoked_at,opened_at,created_at';
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

export default function CustodyLinks({ client, demo, plan: c, writable, working, saving, onNotify }) {
  const { t: tr, date } = useLanguage(), [links, setLinks] = useState([]), [form, setForm] = useState(null), [made, setMade] = useState(''), begin = useLatestRequest(), notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), away = other(c.here || 'a'), who = parentName(c, away) || homeName(c, away);
  const load = useCallback(async () => { const fresh = begin(); if (demo || !client || !writable) return; const { data, error } = await client.from('home_custody_links').select(COLUMNS).eq('custody_id', c.id).order('created_at', { ascending: false }).limit(50); if (!fresh()) return; if (error) { if (!['42P01', 'PGRST205'].includes(error.code)) notifyNow(friendlyError(error, trNow), { error: true }); } else setLinks(data || []); }, [client, demo, writable, c.id, begin, notifyNow, trNow]);
  useEffect(() => { setLinks([]); setMade(''); setForm(null); load(); }, [load]);
  const failed = error => { if (error) onNotify(friendlyError(error, tr), { error: true }); return Boolean(error); }, active = links.filter(l => linkState(l) === 'active'), full = value => date(String(value).slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' });
  const submit = event => { event.preventDefault(); saving(async () => {
    if (active.length >= K.active) { onNotify(tr('custody.link.limit'), { error: true }); return; }
    const { data, error } = await client.rpc('v125_custody_link', { p_custody: c.id, p_label: form.label.trim(), p_money: form.money, p_log: form.log, p_write: form.write, p_days: Number(form.days) }); if (failed(error)) return;
    const { token, ...row } = data; setLinks(list => [row, ...list]); setMade(custodyUrl(window.location.origin, token)); setForm(null); onNotify(tr('custody.link.made'));
  }); };
  const revoke = async link => { if (!(await askConfirm(tr('custody.link.revokeConfirm', { name: link.label || who }), { danger: true, confirmLabel: tr('custody.link.revoke') }))) return; saving(async () => { if (failed((await client.rpc('v125_custody_link_revoke', { target: link.id })).error)) return; setLinks(list => list.map(l => (l.id === link.id ? { ...l, revoked_at: new Date().toISOString() } : l))); setMade(''); onNotify(tr('custody.link.revoked')); }); };
  const copy = async () => { try { await navigator.clipboard.writeText(made); onNotify(tr('custody.link.copied')); } catch { onNotify(tr('custody.notCopied'), { error: true }); } }, send = async () => { try { if (navigator.share) await navigator.share({ url: made, text: tr('custody.link.message', { children: c.children }) }); else await copy(); } catch (error) { if (error?.name !== 'AbortError') await copy(); } };
  const sees = l => [tr('custody.link.calendar'), l.show_money && tr('custody.link.money'), l.show_log && tr('custody.link.log')].filter(Boolean).join(', ');
  return <section className="panel extra-panel" aria-labelledby="custody-links"><h2 id="custody-links"><Link2 size={19} aria-hidden="true" /> {tr('custody.link.title', { who })}</h2><p>{tr('custody.link.help')}</p>
    {!writable ? <p className="muted">{tr('custody.link.editors')}</p> : demo ? <p className="muted">{tr('custody.link.demo')}</p> : <>
      {made && <div className="custody-now"><p><b>{tr('custody.link.once')}</b></p><p className="custody-link-url">{made}</p><div className="extra-buttons"><button type="button" className="btn btn-primary" onClick={send}><Share2 size={15} /> {tr('custody.send')}</button><button type="button" className="btn btn-soft" onClick={copy}><Copy size={15} /> {tr('custody.link.copy')}</button><a className="btn btn-soft" href={made} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /> {tr('custody.link.see')}</a></div></div>}
      {active.length > 0 && <ul className="price-history">{active.map(l => <li key={l.id}><span><b>{l.label || who}</b><small>{[tr('custody.link.sees', { what: sees(l) }), tr(l.can_write ? 'custody.link.canWrite' : 'custody.link.onlyLooks'), l.opened_at ? tr('custody.link.opened', { date: full(l.opened_at) }) : tr('custody.link.notOpened'), tr('custody.link.expires', { date: full(l.expires_at) })].join(' · ')}</small></span><span className="extra-buttons"><button type="button" className="btn btn-soft" disabled={working} aria-label={`${tr('custody.link.revoke')}: ${l.label || who}`} onClick={() => revoke(l)}><X size={15} /> {tr('custody.link.revoke')}</button></span></li>)}</ul>}
      {form ? <form className="extra-form cards-form" onSubmit={submit}><div className="extra-row"><Field label={tr('custody.link.label')}><input maxLength={K.label} value={form.label} onChange={e => setForm({ ...form, label: e.target.value })} /></Field><Field label={tr('custody.link.days')}><select value={form.days} onChange={e => setForm({ ...form, days: e.target.value })}>{CUSTODY_LINK_DAYS.map(n => <option key={n} value={n}>{tr('custody.link.daysN', { count: n })}</option>)}</select></Field></div>
          <fieldset className="custody-choices"><legend>{tr('custody.link.choose')}</legend>{[['money', 'custody.link.showMoney'], ['log', 'custody.link.showLog'], ['write', 'custody.link.letWrite']].map(([key, label]) => <label key={key} className="extra-toggle"><input type="checkbox" checked={form[key]} onChange={e => setForm({ ...form, [key]: e.target.checked })} /> {tr(label)}</label>)}</fieldset><p className="muted">{tr('custody.link.never')}</p>
          <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('custody.link.create')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('custody.cancel')}</button></div></form>
        : <button type="button" className={`btn ${active.length ? 'btn-soft' : 'btn-primary'}`} onClick={() => { setMade(''); setForm({ label: who, days: 365, money: true, log: true, write: true }); }}><Plus size={15} /> {tr('custody.link.new')}</button>}</>}</section>;
}
