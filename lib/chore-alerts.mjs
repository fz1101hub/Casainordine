// Avviso del mattino per i turni delle faccende (lib/chores.mjs). Ogni giorno (lavoro giornaliero):
// le faccende con il promemoria acceso la cui data è arrivata (o passata da al massimo 3 giorni)
// diventano un avviso «chore» per chi tocca, se ha un account ed è nella casa; se tocca a qualcuno
// senza account (un bambino) l'avviso va a chi ha scritto la faccenda. Se quella persona non è più nella casa va
// al proprietario e a chi può modificare: prima non lo sapeva nessuno. Una volta per faccenda e data:
// dopo «Fatto» la data cambia e la volta dopo arriva l'avviso nuovo.
import { turnOf, CHORE_LIMITS } from './chores.mjs';
import { addDaysISO } from './dates.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { groupBy, readAll, readIn } from './batch.mjs';
import { translate, normalizeLanguage, formatDate } from './i18n.mjs';

const MISSING_TABLE = new Set(['42P01', 'PGRST205']);
const clean = value => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).trim();

// Testo nella lingua di chi lo riceve; «tocca a te» a chi tocca.
export function choreAlertCopy(source, language = 'it', mine = false) {
  const lang = normalizeLanguage(language), title = clean(source?.title), person = clean(source?.person);
  if (!title || !person || typeof source?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(source.date)) throw new TypeError('Invalid chore alert');
  const late = source.today && source.date < source.today;
  return { title: translate(lang, mine ? 'server.chore.titleMine' : 'server.chore.title', { person, title }),
    body: translate(lang, late ? 'server.chore.bodyLate' : 'server.chore.body', { date: formatDate(source.date, lang) }) };
}

export async function processChoreAlerts(admin, today, counts, options = {}) {
  let chores;
  try {
    chores = await readAll(admin, 'home_chores', 'id,user_id,home_id,title,next_on,people,turn,remind',
      q => q.eq('remind', true).gte('next_on', addDaysISO(today, -CHORE_LIMITS.graceDays)).lte('next_on', today).order('id'));
  } catch (error) { if (!MISSING_TABLE.has(error?.code)) counts.errors.push(`Faccende: ${String(error?.message || error).slice(0, 110)}`); return; }
  let members;
  try { members = groupBy(await readIn(admin, 'home_members', 'home_id,user_id,role', 'home_id', [...new Set(chores.map(c => c.home_id).filter(Boolean))]), 'home_id'); }
  catch (error) { counts.errors.push(`Faccende: ${String(error?.message || error).slice(0, 110)}`); return; }
  const entries = [];
  for (const chore of chores || []) {
    const who = turnOf(chore);
    if (!who) continue;
    const recipient = who.user_id || chore.user_id, list = members.get(chore.home_id) || [];
    const recipients = !chore.home_id || list.some(m => m.user_id === recipient) ? [recipient] : list.filter(m => m.role !== 'viewer').map(m => m.user_id);
    entries.push({ item: { user_id: chore.user_id, home_id: chore.home_id || null }, recipients,
      event: { kind: 'chore', reference_id: chore.id, event_date: chore.next_on },
      copy: (language, userId) => choreAlertCopy({ title: chore.title, person: who.name, date: chore.next_on, today }, language, Boolean(who.user_id) && userId === who.user_id) });
  }
  counts.chore_alerts = entries.length;
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'faccende', ...options });
}
