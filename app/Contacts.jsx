'use client';
// Rubrica di famiglia (scelta dell'utente del 26 dicembre 2026, giro 16; migrate_v101): numeri per tutta la casa, da
// chiamare con un tocco. I professionisti e gli amministratori restano nelle loro sezioni e qui si vedono soltanto.
import { useEffect, useMemo, useState } from 'react';
import { Download, GraduationCap, HeartPulse, House, Info, Mail, MapPin, Pencil, Phone, Plus, Siren, Star, Trash2, Users, Wrench } from 'lucide-react';
import { useLanguage, LoadProblem, withSection, useSection } from './LanguageProvider';
import { useSpaceRows } from './use-space-rows';
import { CONTACT_CATEGORIES, CONTACT_LIMITS, EMERGENCY_NUMBER, groupContacts, linkedContacts, mailLink, mapLink, normalizeContact, searchContacts, telLink, vcard, withTrades } from '../lib/contacts.mjs';

const ICONS = { favorite: Star, health: HeartPulse, school: GraduationCap, family: House, neighbors: Users, services: Wrench, other: Phone };
const BLANK = { id: null, name: '', role: '', category: 'health', phone: '', phone2: '', email: '', address: '', hours: '', notes: '', favorite: false };
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function ContactsSection({ client, demo, user, homeId, canWrite, onNotify = () => {}, onNavigate = () => {} }) {
  const { t: tr } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_contacts' });
  const [form, setForm] = useState(null), [text, setText] = useState(''), [linked, setLinked] = useState([]);
  useEffect(() => { setForm(null); setText(''); }, [homeId]);
  useEffect(() => {
    if (demo || !client || !user?.id) { setLinked([]); return undefined; }
    let live = true;
    const scope = q => (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)).order('id').limit(300);
    // Sono un di più: se non si leggono, la rubrica resta com'è.
    Promise.all([scope(client.from('home_professionals').select('id,name,trade,phone,email')), scope(client.from('home_condos').select('id,name,admin_name,admin_phone,admin_email,admin_hours')), scope(client.from('home_students').select('id,name,school,class_name,contact'))])
      .then(([p, c, s]) => { if (live) setLinked(linkedContacts({ professionals: p.data || [], condos: c.data || [], students: s.data || [] })); }, () => {});
    return () => { live = false; };
  }, [client, demo, homeId, user?.id]);

  const tradeTexts = useSection(linked.some(c => c.tab === 'professionals') ? 'professional' : null);
  const groups = useMemo(() => groupContacts(searchContacts(rows, text)), [rows, text]), others = useMemo(() => searchContacts(withTrades(linked, tradeTexts ? tr : null), text), [linked, text, tradeTexts, tr]);
  const set = patch => setForm(f => ({ ...f, ...patch }));
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeContact(form);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= CONTACT_LIMITS.perSpace) { onNotify(tr('contacts.error.limit'), { error: true }); return; }
    const row = await save(form.id, result.value);
    if (row) { setForm(null); onNotify(tr('contacts.saved', { name: row.name })); }
  }); };
  const star = c => saving(() => save(c.id, { favorite: !c.favorite }));
  const drop = async c => { if (await remove(c, { title: c.name, question: tr('contacts.deleteConfirm', { name: c.name }), message: tr('contacts.deleted', { name: c.name }), confirmLabel: tr('contacts.delete') })) setForm(null); };
  function download(c) {
    const url = URL.createObjectURL(new Blob([vcard(c)], { type: 'text/vcard;charset=utf-8' })), a = document.createElement('a');
    a.href = url; a.download = `${c.name.replace(/[^\p{L}\d ._-]/gu, '').trim() || 'contatto'}.vcf`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const contactForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'contacts.editTitle' : 'contacts.add')}</h3>
    <div className="extra-row"><Field label={tr('contacts.name')}><input required maxLength={CONTACT_LIMITS.name} value={form.name} onChange={e => set({ name: e.target.value })} /></Field><Field label={tr('contacts.role')}><input maxLength={CONTACT_LIMITS.role} value={form.role} placeholder={tr('contacts.rolePlaceholder')} onChange={e => set({ role: e.target.value })} /></Field></div>
    <Field label={tr('contacts.category')}><select value={form.category} onChange={e => set({ category: e.target.value })}>{CONTACT_CATEGORIES.map(c => <option key={c} value={c}>{tr('contacts.category.' + c)}</option>)}</select></Field>
    <div className="extra-row"><Field label={tr('contacts.phone')}><input type="tel" maxLength={CONTACT_LIMITS.phone} value={form.phone} onChange={e => set({ phone: e.target.value })} /></Field><Field label={tr('contacts.phone2')}><input type="tel" maxLength={CONTACT_LIMITS.phone} value={form.phone2} onChange={e => set({ phone2: e.target.value })} /></Field></div>
    <Field label={tr('contacts.email')}><input type="email" maxLength={CONTACT_LIMITS.email} value={form.email} onChange={e => set({ email: e.target.value })} /></Field>
    <Field label={tr('contacts.address')}><input maxLength={CONTACT_LIMITS.address} value={form.address} onChange={e => set({ address: e.target.value })} /></Field>
    <Field label={tr('contacts.hours')}><input maxLength={CONTACT_LIMITS.hours} value={form.hours} placeholder={tr('contacts.hoursPlaceholder')} onChange={e => set({ hours: e.target.value })} /></Field>
    <Field label={tr('contacts.notes')}><textarea rows={2} maxLength={CONTACT_LIMITS.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
    <label className="extra-toggle"><input type="checkbox" checked={form.favorite} onChange={e => set({ favorite: e.target.checked })} /> {tr('contacts.favorite')}</label>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('contacts.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('contacts.cancel')}</button></div></form>;
  const ways = c => <div className="contact-ways">{[c.phone, c.phone2].map((p, i) => telLink(p) && <a key={i} className="btn btn-primary" href={telLink(p)} aria-label={tr('contacts.callNamed', { name: c.name, phone: p })}><Phone size={15} /> {p}</a>)}
    {mailLink(c.email) && <a className="btn btn-soft" href={mailLink(c.email)} aria-label={tr('contacts.writeNamed', { name: c.name })}><Mail size={15} /> {tr('contacts.write')}</a>}
    {mapLink(c.address) && <a className="btn btn-soft" href={mapLink(c.address)} target="_blank" rel="noopener noreferrer" aria-label={tr('contacts.mapNamed', { name: c.name })}><MapPin size={15} /> {tr('contacts.map')}</a>}</div>;
  const row = c => <li key={c.id} className="cards-row"><div className="cards-head"><div><b>{c.name}</b>{c.role && <small>{c.role}</small>}{c.address && <small>{c.address}</small>}{c.hours && <small>{c.hours}</small>}{c.notes && <small className="trip-notes">{c.notes}</small>}</div>
    <div className="extra-buttons">{writable && <button type="button" className="icon-button" aria-pressed={c.favorite} aria-label={tr('contacts.favoriteNamed', { name: c.name })} title={tr('contacts.favorite')} onClick={() => star(c)}><Star size={16} fill={c.favorite ? 'currentColor' : 'none'} /></button>}
      <button type="button" className="icon-button" aria-label={tr('contacts.downloadNamed', { name: c.name })} title={tr('contacts.download')} onClick={() => download(c)}><Download size={16} /></button>
      {writable && <><button type="button" className="icon-button" aria-label={tr('contacts.editNamed', { name: c.name })} title={tr('contacts.edit')} onClick={() => setForm({ ...BLANK, ...c })}><Pencil size={16} /></button><button type="button" className="icon-button danger" aria-label={tr('contacts.deleteNamed', { name: c.name })} title={tr('contacts.delete')} onClick={() => drop(c)}><Trash2 size={16} /></button></>}</div></div>
    {ways(c)}{form?.id === c.id && contactForm()}</li>;

  return <div className="extra-main cards contacts">
    <div className="page-heading"><div><div className="eyebrow">{tr('contacts.eyebrow')}</div><h1>{tr('nav.contacts')}</h1><p>{tr(homeId ? 'contacts.help' : 'contacts.helpPersonal')}</p></div>
      {writable && !missing && !loading && !(form && !form.id) && <div className="heading-actions"><button type="button" className="btn btn-primary" onClick={() => setForm(BLANK)}><Plus size={17} /> {tr('contacts.add')}</button></div>}</div>
    <a className="contact-emergency" href={`tel:${EMERGENCY_NUMBER}`}><Siren size={20} /> <span><b>{EMERGENCY_NUMBER}</b> {tr('contacts.emergency')}</span></a>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('contacts.migration')}</p></div>}
    {demo && <div className="informative"><Info size={17} /><p>{tr('contacts.demo')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {form && !form.id && <section className="panel extra-panel">{contactForm()}</section>}
      {rows.length + linked.length > 5 && <div role="search"><Field label={tr('contacts.search')}><input type="search" value={text} onChange={e => setText(e.target.value)} /></Field></div>}
      {!rows.length && !(form && !form.id) && <section className="panel extra-panel"><p className="muted">{tr('contacts.none')}</p></section>}
      {text && !groups.length && !others.length && <p className="muted" role="status">{tr('contacts.notFound')}</p>}
      <div className="extra-layout">{groups.map(g => { const Icon = ICONS[g.id]; return <section key={g.id} className="panel extra-panel" aria-labelledby={`contacts-${g.id}`}><h2 id={`contacts-${g.id}`}><Icon size={19} /> {tr('contacts.category.' + g.id)}</h2><ul className="cards-list">{g.contacts.map(row)}</ul></section>; })}
        {others.length > 0 && <section className="panel extra-panel" aria-labelledby="contacts-linked"><h2 id="contacts-linked"><Wrench size={19} /> {tr('contacts.linked')}</h2><p className="muted">{tr('contacts.linkedHelp')}</p>
          <ul className="cards-list">{others.map(c => <li key={c.id} className="cards-row"><div className="cards-head"><div><b>{c.name}</b>{c.role && <small>{c.role}</small>}{c.hours && <small>{c.hours}</small>}</div><button type="button" className="text-link" aria-label={tr('contacts.openNamed', { name: c.name })} onClick={() => onNavigate(c.tab)}>{tr('contacts.open')}</button></div>{ways(c)}</li>)}</ul></section>}</div></>)}
  </div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.contacts.json).
export default withSection('contacts', ContactsSection);
