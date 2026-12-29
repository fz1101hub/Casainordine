-- Casa in Ordine: foglietti dappertutto (scelta dell'utente del 29 dicembre 2026, giro 22).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v129_piano_emergenze.sql. Rieseguibile.
--
-- - un messaggio della bacheca (home_notes, v94) può essere attaccato a qualcosa: un giorno dell'Agenda (about_on), una
--   bolletta (about_id) o la lista della spesa. about_label è il titolo della cosa quando lo si scrive («Bolletta della
--   luce»): si legge in bacheca, nella Home e nell'avviso anche se poi quella cosa non c'è più;
-- - home_note_reads.heart: il cuore di chi legge. Ognuno mette e toglie solo il suo, anche chi in casa può solo leggere.
-- Accessi, limiti, cestino e avvisi sono quelli della bacheca. A che cosa è attaccato si decide quando si scrive.
begin;

alter table public.home_notes add column if not exists about text;
alter table public.home_notes add column if not exists about_id uuid;
alter table public.home_notes add column if not exists about_on date;
alter table public.home_notes add column if not exists about_label text not null default '';
alter table public.home_notes drop constraint if exists home_notes_about_check;
alter table public.home_notes add constraint home_notes_about_check check (case
  when about is null then about_id is null and about_on is null and about_label = ''
  when about = 'day' then about_on is not null and about_id is null
  when about = 'bill' then about_id is not null and about_on is null
  when about = 'shopping' then about_id is null and about_on is null
  else false end);
alter table public.home_notes drop constraint if exists home_notes_about_label_check;
alter table public.home_notes add constraint home_notes_about_label_check check (char_length(about_label) <= 120);
grant insert (about, about_id, about_on, about_label) on public.home_notes to authenticated;

alter table public.home_note_reads add column if not exists heart boolean not null default false;
drop policy if exists v130_update on public.home_note_reads;
create policy v130_update on public.home_note_reads for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and private.v94_note_access(note_id));
grant update (heart) on public.home_note_reads to authenticated;

commit;
