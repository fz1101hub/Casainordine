// Le ultime novità nell'Agenda, in «Oggi in casa» e sul frigo (scelta dell'utente del 30 dicembre 2026, giro 31): patti da rivedere, feste e
// cose da preparare, sfide che finiscono, buoni in scadenza, favori in programma, compleanni dell'albero, casa fuori (disdetta e caparra),
// «Come sta» da ripetere. E quello che non ha una data: la sfida in corso, il prossimo passo da imparare, a chi ricambiare. Funzioni pure.
import { addDaysISO } from './dates.mjs';
import { letterEvents } from './letters.mjs';
import { saleEvents } from './sell.mjs';
import { freeEvents } from './free-time.mjs';
import { occasionEvents } from './occasions.mjs';
import { noticeOn } from './away.mjs';
import { CHECK_EVERY, checksOf } from './care-checks.mjs';
import { progress, sortChallenges } from './challenges.mjs';
import { couponLists } from './coupons.mjs';
import { favorBalances } from './favors.mjs';
import { byChild, nextStep, stepsDone } from './skills.mjs';

const plain = t => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim(), full = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
export const TOGETHER_LIMITS = Object.freeze({ challenges: 2, skills: 3, favors: 1, favorAfter: 7, favorMin: 60, pacts: 12, body: 280, boxes: 40, party: 45, partyItems: 16 });

// I compleanni di chi è nell'albero, se non sono già tra le ricorrenze (stesso nome, o stesso giorno e un nome che contiene l'altro).
export function treeBirthdays(relatives = [], occasions = [], from, to) {
  const known = occasions.filter(o => o.kind === 'birthday').map(o => ({ name: plain(o.name), day: `${Number(o.month)}-${Number(o.day)}` }));
  const list = relatives.filter(r => full(r.born) && !r.died).map(r => ({ id: r.id, kind: 'birthday', name: r.name, month: Number(r.born.slice(5, 7)), day: Number(r.born.slice(8)), since_year: Number(r.born.slice(0, 4)) })).filter(r => !known.some(k => k.name === plain(r.name) || (k.day === `${r.month}-${r.day}` && (k.name.includes(plain(r.name)) || plain(r.name).includes(k.name)))));
  return occasionEvents(list, from, to);
}
// Le voci dell'Agenda: { kind, id, date, title, detail, sub, open, tab?, ... }. Quelle aperte restano anche se la data è passata.
export function togetherEvents(sources = {}, from, to, today) {
  const out = [], add = (kind, id, date, more) => { if (date && date <= to) out.push({ kind, id, date, title: '', detail: '', sub: '', ...more }); }, ahead = from < today ? today : from;
  for (const p of sources.pacts || []) if (!p.ended_on && p.review_on) add('pact', p.id, p.review_on, { title: p.title, open: true });
  const parties = new Map((sources.parties || []).filter(p => !p.closed_on).map(p => [p.id, p])); for (const p of parties.values()) add('party', p.id, p.on_date, { title: p.title, sub: 'day', time: p.at_time ? String(p.at_time).slice(0, 5) : null, place: p.place || '' });
  // Le cose da preparare restano fino a tre giorni dopo la festa: ci sono anche i grazie da mandare.
  for (const i of sources.partyItems || []) { const party = parties.get(i.party_id); if (party && !i.done_on && i.due_on && party.on_date >= addDaysISO(today, -3)) add('party', `todo-${i.id}`, i.due_on, { title: i.title, detail: party.title, sub: 'todo', who: i.who || '', open: true }); }
  for (const c of sources.challenges || []) { if (c.done_on || !c.ends_on || c.ends_on < ahead) continue; const p = progress(c, sources.challengeLog || [], today); if (p.state === 'running') add('challenge', c.id, c.ends_on, { title: c.title, left: p.left, unit: c.unit || '' }); }
  for (const c of sources.coupons || []) if (!c.used_on && c.expires_on && c.expires_on >= ahead) add('voucher', `coupon-${c.id}`, c.expires_on, { title: c.title, sub: 'coupon', from: c.from_name, to: c.to_name, tab: 'coupons' });
  for (const f of sources.favors || []) if (f.on_date >= ahead) add('favor', f.id, f.on_date, { title: f.who, detail: f.note || '', sub: f.direction === 'received' ? 'received' : 'given', favor: f.kind });
  for (const a of sources.aways || []) { if (a.closed_on) continue; const notice = noticeOn(a); if (notice && notice >= ahead) add('away', `notice-${a.id}`, notice, { title: a.who, detail: a.place || '', sub: 'notice' }); if (a.ends_on && a.deposit_cents > 0 && !a.deposit_back_on) add('away', `deposit-${a.id}`, a.ends_on, { title: a.who, detail: a.place || '', sub: 'deposit', cents: a.deposit_cents, open: true }); else if (a.ends_on && a.ends_on >= ahead) add('away', `end-${a.id}`, a.ends_on, { title: a.who, detail: a.place || '', sub: 'end' }); }
  for (const p of sources.carePeople || []) { const last = checksOf(sources.careChecks || [], p.id)[0]; if (last) add('care', `check-${p.id}`, addDaysISO(last.on_date, CHECK_EVERY), { title: p.name, sub: 'check', open: true }); }
  // Lettere che aspettano una risposta, chi passa a prendere una cosa venduta, il tempo per sé e i giorni da aspettare (dalla v136).
  for (const e of letterEvents(sources.letters || [], to)) add('letter', e.id, e.date, { title: e.title, detail: e.detail, open: true });
  for (const e of saleEvents(sources.sales || [], ahead, to)) add('sale', e.id, e.date, { title: e.title, who: e.detail, sub: e.detail ? 'who' : 'someone' });
  for (const e of freeEvents(sources.freeTime || [], ahead, to)) add('freetime', e.id, e.date, { title: e.title, time: e.time });
  for (const c of sources.countdowns || []) if (c.on_date >= ahead) add('countdown', c.id, c.on_date, { title: c.title, detail: c.for_who || '' });
  for (const e of treeBirthdays(sources.relatives, sources.occasions, from, to)) add('occasion', `tree-${e.id}`, e.date, { title: e.name, sub: 'birthday', years: e.years, tab: 'tree' });
  return out;
}

// Senza una data, per la Home: la sfida in corso, il prossimo passo di ogni figlio, a chi ricambiare, i buoni pronti.
export function togetherNow(sources = {}, today) {
  const out = [];
  for (const c of sortChallenges((sources.challenges || []).filter(c => !c.done_on), sources.challengeLog || [], today).filter(c => c.state === 'running' || c.state === 'won').slice(0, TOGETHER_LIMITS.challenges)) out.push({ kind: 'challenge', id: c.challenge.id, tab: 'challenges', title: c.challenge.title, total: c.total, goal: c.challenge.goal, unit: c.challenge.unit || '', part: c.part, days: c.days, won: c.state === 'won', prize: c.challenge.prize || '' });
  // Per ogni figlio quello che è più avanti, e di quello il primo passo che manca.
  for (const c of byChild((sources.skills || []).filter(s => !s.done_on && nextStep(s))).slice(0, TOGETHER_LIMITS.skills)) { const skill = c.now[0], step = nextStep(skill); out.push({ kind: 'skill', id: skill.id, tab: 'skills', child: c.child, title: skill.title, step: step.text, stepId: step.id, done: stepsDone(skill), of: skill.steps.length }); }
  const late = addDaysISO(today, -TOGETHER_LIMITS.favorAfter); for (const f of favorBalances((sources.favors || []).map(x => ({ ...x })), today).filter(f => f.balance <= -TOGETHER_LIMITS.favorMin && !f.rows.some(r => r.on_date > today && r.direction === 'given') && (f.rows.find(r => r.direction === 'received' && r.on_date <= today)?.on_date || today) <= late).slice(0, TOGETHER_LIMITS.favors)) out.push({ kind: 'favor', id: plain(f.who), tab: 'favors', title: f.who, minutes: -f.balance });
  // Quelli che scadono in settimana sono già sopra, con la loro data.
  const near = addDaysISO(today, 7), ready = couponLists(sources.coupons || [], today).ready.filter(c => !c.expires_on || c.expires_on > near); if (ready.length) out.push({ kind: 'coupon', id: 'coupons', tab: 'coupons', count: ready.length, title: ready[0].title, from: ready[0].from_name, to: ready[0].to_name });
  return out;
}

// Per il frigo. La sfida con le caselle da annerire (fino a 40, altrimenti quanto manca), i passi da imparare, i patti, la prossima festa.
export function challengeSheet(challenges = [], log = [], today) { return sortChallenges(challenges.filter(c => !c.done_on), log, today).filter(c => c.state === 'running' || c.state === 'waiting').slice(0, 3).map(c => ({ id: c.challenge.id, title: c.challenge.title, unit: c.challenge.unit || '', prize: c.challenge.prize || '', ends: c.challenge.ends_on || '', goal: c.challenge.goal, total: c.total, boxes: c.challenge.goal <= TOGETHER_LIMITS.boxes ? c.challenge.goal : 0 })); }
export function skillSheet(skills = []) { return byChild(skills.filter(s => !s.done_on && s.steps?.length)).filter(c => c.now.length).map(c => ({ child: c.child, list: c.now.slice(0, 2).map(s => ({ id: s.id, title: s.title, steps: s.steps.map(x => ({ id: x.id, text: x.text, done: Boolean(x.done_on) })) })) })); }
export function pactSheet(pacts = []) { const live = pacts.filter(p => !p.ended_on).sort((a, b) => a.title.localeCompare(b.title)); return { list: live.slice(0, TOGETHER_LIMITS.pacts).map(p => { const body = String(p.body || '').split('\n').map(l => l.trim()).filter(Boolean).join(' · '); return { id: p.id, title: p.title, body: body.length > TOGETHER_LIMITS.body ? `${body.slice(0, TOGETHER_LIMITS.body).trimEnd()}…` : body }; }), more: Math.max(0, live.length - TOGETHER_LIMITS.pacts) }; }
export function partySheet(parties = [], items = [], today) {
  const party = parties.filter(p => !p.closed_on && p.on_date >= today && p.on_date <= addDaysISO(today, TOGETHER_LIMITS.party)).sort((a, b) => a.on_date.localeCompare(b.on_date))[0]; if (!party) return null; const open = items.filter(i => i.party_id === party.id && !i.done_on).sort((a, b) => (a.due_on || '9999').localeCompare(b.due_on || '9999') || a.title.localeCompare(b.title));
  return { id: party.id, title: party.title, date: party.on_date, time: party.at_time ? String(party.at_time).slice(0, 5) : '', place: party.place || '', list: open.slice(0, TOGETHER_LIMITS.partyItems).map(i => ({ id: i.id, title: i.title, quantity: i.quantity || '', who: i.who || '', due: i.due_on || '' })), more: Math.max(0, open.length - TOGETHER_LIMITS.partyItems) };
}
