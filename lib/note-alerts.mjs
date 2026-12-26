// Avviso di un messaggio nuovo in bacheca (lib/board.mjs), nel giro ogni 5 minuti (/api/cron/health): a tutta la
// casa tranne a chi l'ha scritto, una volta sola. Il messaggio ha almeno un minuto (il tempo di togliere un
// errore) e al massimo un giorno: se il server era fermo, quelli vecchi non partono tutti insieme. La data
// dell'avviso è il giorno in cui è stato scritto: un invio ripreso dopo mezzanotte non lo ripete a tutti.
import { noteStart } from './board.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { groupBy, readAll, readIn } from './batch.mjs';
import { todayRome } from './dates.mjs';
import { configuredPush, sendPush as realSendPush } from './push.mjs';
import { translate, normalizeLanguage } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

export function noteAlertCopy({ name, body } = {}, language = 'it') {
  const lang = normalizeLanguage(language), text = noteStart(clean(body, 400), 160), who = clean(name, 40);
  if (!text) throw new TypeError('Invalid note alert');
  return { title: who ? translate(lang, 'server.note.from', { name: who }) : translate(lang, 'server.note.new'), body: text };
}

export async function runNoteAlerts(admin, { now = new Date(), push = { configured: configuredPush, send: realSendPush } } = {}) {
  const counts = { errors: [] }, result = () => ({ status: counts.errors.length ? 207 : 200, body: { ok: !counts.errors.length, ...counts } });
  let notes, members;
  try {
    notes = await readAll(admin, 'home_notes', 'id,user_id,home_id,author,body,created_at',
      q => q.is('notified_at', null).not('home_id', 'is', null).gte('created_at', new Date(now - 864e5).toISOString()).lte('created_at', new Date(now - 6e4).toISOString()).order('id'));
    if (!notes.length) return result();
    members = groupBy(await readIn(admin, 'home_members', 'home_id,user_id,email', 'home_id', [...new Set(notes.map(n => n.home_id))]), 'home_id');
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Bacheca: ${String(error?.message || error).slice(0, 110)}`); return result(); }
  const today = todayRome(now), entries = notes.map(note => {
    const people = members.get(note.home_id) || [], name = people.find(m => m.user_id === note.author)?.email?.split('@')[0] || '';
    return { item: { user_id: note.user_id, home_id: note.home_id }, event: { kind: 'note', reference_id: note.id, event_date: todayRome(new Date(note.created_at)) }, recipients: people.map(m => m.user_id).filter(id => id !== note.author), copy: language => noteAlertCopy({ name, body: note.body }, language) };
  }).filter(entry => entry.recipients.length);
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, now, label: 'bacheca', created: 'note_alerts_created', pushed: 'note_push_sent', sendPush: push.send, configuredPush: () => push.configured() });
  // Con un errore si riprova al giro dopo: user_alerts impedisce i doppioni.
  if (!counts.errors.length) {
    const { error } = await admin.from('home_notes').update({ notified_at: now.toISOString() }).in('id', notes.map(n => n.id));
    if (error) counts.errors.push(`Bacheca: ${error.message}`);
  }
  return result();
}
