// Bacheca (migrate_v94_eventi_bacheca.sql): messaggi brevi per tutta la casa. Funzioni pure per la sezione
// (app/Board.jsx), «Oggi in casa» e l'avviso (lib/note-alerts.mjs).
import { addDaysISO } from './dates.mjs';

export const NOTE_LIMITS = Object.freeze({ perSpace: 200, body: 600, homeDays: 30 });
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export const noteShown = (note, today) => !note.until_on || note.until_on >= today;
// In alto quelli fissati, poi i più nuovi.
export const sortNotes = (notes = []) => [...notes].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || String(b.created_at).localeCompare(String(a.created_at)));
export const readersOf = (note, reads = []) => reads.filter(r => r.note_id === note.id && r.user_id !== note.author).map(r => r.user_id);
// Messaggi degli altri che non ho ancora letto: in «Oggi in casa» restano per 30 giorni.
export function unreadNotes(notes = [], reads = [], userId, today) {
  const mine = new Set(reads.filter(r => r.user_id === userId).map(r => r.note_id)), since = addDaysISO(today, -NOTE_LIMITS.homeDays);
  return sortNotes(notes.filter(n => n.author !== userId && noteShown(n, today) && !mine.has(n.id) && String(n.created_at).slice(0, 10) >= since));
}
export const noteStart = (body, max = 90) => { const text = String(body || '').replace(/\s+/g, ' ').trim(); return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text; };

// Foglietti (giro 22; migrate_v130): un messaggio attaccato a un giorno dell'Agenda, a una bolletta o alla lista della spesa.
// Quello di un giorno sparisce da solo quando il giorno è passato.
export const NOTE_ABOUT = Object.freeze(['day', 'bill', 'shopping']);
export const NOTE_COLUMNS = 'id,user_id,home_id,author,body,pinned,until_on,created_at,about,about_id,about_on,about_label';
export function aboutFields({ about, id = null, on = null, label = '' } = {}) {
  if (about === 'day' && ISO.test(on || '')) return { about, about_id: null, about_on: on, about_label: '', until_on: on };
  if (about === 'bill' && id) return { about, about_id: id, about_on: null, about_label: noteStart(label, 120) };
  if (about === 'shopping') return { about, about_id: null, about_on: null, about_label: '' };
  throw new TypeError('Invalid note target');
}
// I foglietti di una cosa, i più nuovi in fondo: si leggono come una conversazione.
export const notesOf = (notes = [], { about, id = null, on = null } = {}) => notes.filter(n => n.about === about && (about !== 'bill' || n.about_id === id) && (about !== 'day' || n.about_on === on))
  .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
export const heartsOf = (note, reads = []) => reads.filter(r => r.note_id === note.id && r.heart).map(r => r.user_id);

export function normalizeNote(form = {}, { today } = {}) {
  const body = String(form.body ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!body) return { error: 'board.error.empty' };
  if (body.length > NOTE_LIMITS.body) return { error: 'board.error.long' };
  const until_on = form.until_on || null;
  if (until_on && (!ISO.test(until_on) || until_on < today)) return { error: 'board.error.noteUntil' };
  return { value: { body, pinned: Boolean(form.pinned), until_on } };
}
