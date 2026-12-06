# Fase 2 — Evidenza automatica e stato del collaudo (2 dicembre 2026, aggiornata il 6 dicembre)

**Ambito.** Questa scheda aggiorna il registro di [FASE2_REGISTRO_COLLAUDI_TEMPLATE.md](FASE2_REGISTRO_COLLAUDI_TEMPLATE.md) con quello che oggi è verificato **in automatico** (CI) e con lo stato del database di produzione. **Non è un verbale di collaudo reale**: nessuna riga passa a PASS senza la prova online con account veri. Fase 3 non avviata.

## Cosa è cambiato dal 24 novembre

- **Prove automatiche.** La CI ha quattro tipi di prova:
  - `test`: app in modalità prova, senza database;
  - `accesso`: app compilata con un **Supabase finto** (`tests/helpers/fake-supabase.mjs`), che imita accesso, regole di visibilità principali, funzioni e cestino;
  - `database`: tutte le migrazioni e le prove SQL su **PostgreSQL 17** con un sostituto minimo di Supabase;
  - `supabase-locale`, aggiunto con la PR #107: **Supabase vero** (Auth, PostgREST e database) in uno stack locale usa-e-getta, con tutte le migrazioni e la prova delle lingue con due account veri.
- **Database di produzione.** Nella cronologia delle migrazioni del progetto ci sono **61 voci**, l'ultima è `v78_annulla_inventario` (20261206000253), letta il 6 dicembre 2026. Ogni migrazione dalla v73 in poi è stata applicata così:
  1. controllo in lettura;
  2. applicazione;
  3. verifica di vincoli, funzioni e permessi;
  4. avvisi di sicurezza invariati (21 «security definer» + 17 «RLS senza policy», tutti già noti).

  I passaggi sono nel registro delle scelte del progetto.
- **Disponibilità online.** Non verificata in questa scheda. Il blocco documentato è `503 databaseConfig`, dovuto a `SUPABASE_SECRET_KEY` mancante su Vercel. Risulta ancora da sistemare da parte della responsabile: aggiungere la variabile e fare Redeploy.

## Primo giro di `supabase-locale` (2 dicembre 2026)

Nella PR #107, commit `1b91562`, [run 46932414248](https://github.com/fz1101hub/Casainordine/actions/runs/46932414248), lavoro `supabase-locale` `completed / success`. Dal log:
- **51 migrazioni** applicate su Supabase vero in locale, nell'ordine di `db-tests.sh`, senza errori;
- **preferenze di lingua** con due account veri: persistenza e isolamento in tutte e sei le lingue, scrittura incrociata rifiutata, vincolo sulla lingua, nessun accesso anonimo.

È la prima prova con Auth e PostgREST veri. Riguarda solo le preferenze di lingua: per le altre tabelle G04/RLS resta parziale.

### Aggiornamento del 6 dicembre 2026

La PR #107 è unita in `main` (`8d8717a`): da ora `supabase-locale` gira a ogni modifica, insieme agli altri tre lavori. Primo giro su `main`: [run 47688410954](https://github.com/fz1101hub/Casainordine/actions/runs/47688410954), tutti e quattro i lavori `success`.
- Ultimo giro sulla PR, commit `7df392a`, [run 47592872341](https://github.com/fz1101hub/Casainordine/actions/runs/47592872341): **52 migrazioni** applicate su Supabase vero, fino alla `v78_annulla_inventario`, senza errori. La prova delle lingue con due account veri passa. Il lavoro dura circa un minuto e mezzo.
- Le migrazioni dalla v73 alla v78, già applicate in produzione, si applicano quindi anche su un database Supabase vero (con i suoi schemi `auth` e `storage`), non solo sul sostituto minimo di PostgreSQL 17.

Prove aggiunte nella CI dal 2 dicembre, fuori dalle righe del registro (funzioni V20/V21):
- `prove-annulla-inventario`: «Annulla» dopo l'eliminazione di inventario, obiettivi di risparmio e avvisi pagoPA, con `v78_test.sql` (10);
- `prove-vacanze`: piano di vacanza con checklist; link temporaneo che senza account mostra solo il testo scelto, mai le note personali; link revocato, scaduto o inventato non disponibile;
- `prove-antifrode`: segnali sulle bollette (importo anomalo, IBAN o mittente nuovo, email non autenticata); la verifica salvata conserva solo l'impronta dell'IBAN e le ultime quattro cifre.

## Righe del registro: copertura automatica e cosa resta

Legenda della colonna «Automatico»:
- **sì**: c'è una prova nella CI che segue il flusso dall'inizio alla fine;
- **parziale**: la prova copre solo una parte del flusso;
- **no**: non c'è una prova automatica.

La colonna «Esito reale» resta **BLOCKED** finché non c'è la prova online.

| ID | Automatico | Prove nella CI (ambiente) | Resta da fare online | Esito reale |
| --- | --- | --- | --- | --- |
| G01 | sì | `test`, `accesso`, `database` e `supabase-locale` a ogni modifica; su `main` anche ogni lunedì; ultimo `main` verificato: `8d8717a` (6 dicembre), [run 47688410954](https://github.com/fz1101hub/Casainordine/actions/runs/47688410954) `success` in tutti e quattro i lavori | Registrare lo SHA candidato e la sua run | BLOCKED |
| G02 | no | — | URL pubblico, accesso e sessione reali (dopo il Redeploy) | BLOCKED |
| G03 | sì (database) | `db-tests.sh`: tutte le migrazioni in ordine e le prove per migrazione (v43–v78); produzione: migrazioni elencate sopra | Confronto con dati esistenti reali | BLOCKED |
| G04 | parziale | `regole_tabelle_test` (123), `sicurezza_funzioni_test` (99), `eliminazione_account_test`, prove per migrazione; nel browser con Supabase finto: `prove-ruoli`, `prove-due-persone`, `prove-hub-spazi`, `prove-ex-membri`; con Supabase vero (`supabase-locale`): preferenze di lingua di due account | JWT reali di due account su API e storage di tutte le tabelle | BLOCKED |
| F01 Ricerca | parziale | `prove-molti-dati` (ricerca con molti dati), `prove-documenti-home`, `prove-rate` | Ricerca con due case separate e account veri | BLOCKED |
| F02 Acquisizione | parziale | `prove-foto` (demo), `prove-file-originali` (accesso: PDF letto, file conservato e collegato, foto dell'iPhone, file grandi) | Foto e PDF veri, file privati tra account | BLOCKED |
| F03 Automazioni | sì | `prove-automazioni`: prova, salvataggio, sospensione, eliminazione, **controllo notturno** (avvisi a chi di dovere, niente doppioni) | Ruolo «solo lettura» e cron online | BLOCKED |
| F04 Professionisti | sì | `prove-professionisti`: nota per la casa, **nota personale invisibile all'altro**, interventi e totale | Con account veri | BLOCKED |
| F05 Stagionale | sì | `prove-stagionale`: profilo, «fatta» da due persone senza doppioni, aggiunta alle attività senza ripetizioni | Ruolo «solo lettura» | BLOCKED |
| F06 Scorte | sì | `prove-scorte`: due «−» insieme, **nessuna aggiunta silenziosa** alla lista, niente doppioni | Con account veri | BLOCKED |
| F07 Progetti | parziale | `prove-progetti`: budget, fasi, preventivi, spese oltre budget, due persone (foto non provate qui) | Foto e file privati | BLOCKED |
| F08 Fondo | parziale | `prove-sezioni` (demo), `prove-annulla-spese` (piano ripristinato e mostrato) | Stime con dati veri | BLOCKED |
| F09 Affitti | sì | `prove-affitti`: invito, accettazione, **l'inquilina non vede la casa del locatore**, verbale, firme e blocco; `v49_test.sql` (28) | Con account veri e foto | BLOCKED |
| F10 Casa Control | parziale | `prove-sezioni` (demo): attiva/spegni, indicatori collegati | Indicatori con dati veri | BLOCKED |
| X01 Lingue | sì | `check-languages` (sei lingue, demo), `prove-lingue-accesso` (Supabase finto), `prove-lingua-account`, `v32_language_isolation_test.sql` e `supabase-locale` (Supabase vero) | Email e notifiche ricevute davvero nella lingua giusta | BLOCKED |
| X02 Email/notifiche | parziale | `prove-email` (impaginazione in sei lingue, pagina per disiscriversi), `prove-notte` (lavoro notturno con molti dati: ognuno riceve quello che deve, una volta sola), `prove-automazioni` (avvisi della notte) | Invio reale, consegna, disiscrizione con token vero | BLOCKED |
| X03 Backup | sì | `prove-con-accesso` (JSON e .zip, ripristino, file sbagliati), `prove-backup-grande` | Con dati veri | BLOCKED |
| X04 Mobile/accessibilità | parziale | `check-accessibility` (WCAG 2.1 A/AA, temi chiaro e scuro, 320 px), `prove-tastiera-accesso`, `prove-schermi-accesso`, `prove-offline-accesso`, `prove-telefono-lento`, `prove-modifiche-non-salvate` (avviso prima di perdere dati, anche con Esc); axe in ogni prova nuova | Lettore di schermo vero e installazione PWA su telefono | BLOCKED |
| M53 / P53 | parziale | v53 applicata (con `v53_cron_push`); `tests/promemoria-completi.test.mjs` | Notifiche push reali nell'orario silenzioso | BLOCKED |
| M54 / A54 | sì (database e browser finto) | v54 applicata; `eliminazione_account_test.sql`, `prove-eliminazione-account` | Con account veri | BLOCKED |
| E102 | parziale | `prove-email` (pagina per disiscriversi e intestazioni) | Invio e disiscrizione reali | BLOCKED |
| RLS | parziale | Come G04 | JWT reali su tutte le tabelle e lo storage | BLOCKED |
| DEP | no | — | `SUPABASE_SECRET_KEY` su Vercel e Redeploy, poi verifica senza segreti nei log | BLOCKED |

## Cosa serve per sbloccare il resto

1. **Vercel**: aggiungere `SUPABASE_SECRET_KEY` (solo dal pannello, mai nei log) e fare Redeploy. Poi verificare D01/G02.
2. **Due account di prova** (A e B) con dati sintetici, seguendo [FASE2_COLLAUDO_REALE.md](FASE2_COLLAUDO_REALE.md) e compilando una copia datata del registro.
3. **Automatico in più** (facoltativo): il lavoro `supabase-locale`, ora su `main`, può crescere con altre prove su Supabase vero, per esempio le regole di accesso di più tabelle con JWT reali. Riduce G04/RLS online a una verifica di conferma.

**Decisione:** Fase 2 non dichiarata collaudata; Fase 3 non autorizzata. Nessun deploy, segreto o dato modificato per scrivere questa scheda; le migrazioni citate sono state applicate in precedenza con la conferma della responsabile.
