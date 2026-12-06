# Piano di sviluppo Casa in Ordine — sequenza concordata

**Vincolo di rilascio: la revisione complessiva finale si svolge solo dopo il completamento di tutte le funzionalità.** Durante lo sviluppo restano obbligatori test ordinari di sicurezza, regressione, build e verifica RLS per ogni nuova funzione: non sostituiscono l'audit finale.

## Fase 1 — Concludere 3.2 multilingua

- [x] Catalogo italiano, inglese, spagnolo, francese, tedesco e portoghese e provider per lingua individuale
- [x] Selettore lingua, schermata accesso, navigazione, Home, panoramica, bollette e attività
- [x] Demo, calendario, notifiche push, caricamento dati di prova e importazione email lato client
- [x] Migrazione RLS per la lingua del singolo utente; formati numerici e valute senza conversione degli importi
- [x] Traduzione dei flussi principali dei moduli famiglia, budget, spesa e veicoli (verifica linguistica E2E ancora da fare)
- [x] Traduzione completa, compresi HomeExtra, V20Hub e V21Hub, moduli, errori, stati vuoti, messaggi delle API, email, notifiche e calendario (22 novembre: dizionario unico, vedi docs/I18N_V32.md)
- [x] Controlli automatici: dizionario completo nelle sei lingue e prova nel browser che cerca i testi non tradotti
- [ ] Verifica con l'app online: due account in lingue diverse, email e notifiche ricevute, mobile e lettore di schermo (serve `SUPABASE_SECRET_KEY` su Vercel)

## Fase 2 — Nuove funzioni, una alla volta

Le voci spuntate hanno codice, test e prova nel browser in demo; la prova con un account vero si fa insieme a quella della Fase 1, quando la produzione torna attiva.

Ogni funzione richiede flusso realmente utilizzabile, permessi per utente/casa condivisa, eventuale migrazione RLS, test automatici, mobile e anteprima Vercel. Evitare servizi AI a pagamento.

### 3.3 — Gestione rapida

- [x] **Ricerca universale**: ricerca trasversale di bollette, attività, contratti, documenti e oggetti; risultati per tipo e permessi rispettati; nessuna ricerca indiscriminata fra account. — #59 (Ctrl/Cmd+K o «/»).
- [x] **Acquisizione intelligente unica**: unica azione foto/PDF con classificazione locale e suggerimento di destinazione bolletta, ricevuta o garanzia, con conferma prima di scrivere. — #60.
- [x] **Automazioni personalizzate**: regole soglia importi, rinnovi, frequenze; simulazione, sospensione, cron e deduplica avvisi; autorizzazione di proprietario/editor. — #61; `migrate_v43_automazioni.sql` applicata il 23 novembre 2026.

### 3.4 — Cura quotidiana

- [x] **Professionisti di fiducia**: contatti, professione, note private/condivise, costi e interventi associati a manutenzioni. — #62; `migrate_v44_professionisti.sql` applicata il 23 novembre 2026.
- [x] **Programma stagionale**: checklist adattabili per stagione, località e tipi d'immobile; azioni ricorrenti e completamento. — #63; `migrate_v45_stagionale.sql` applicata il 23 novembre 2026.
- [x] **Scorte domestiche**: scorte, soglie, decrementi, proposta prodotto in lista spesa senza aggiunte silenziose. — #64; `migrate_v46_scorte.sql` applicata il 23 novembre 2026.

### 4.0 — Evoluzione completa

- [x] **Progetti e lavori**: schede progetto, fasi, preventivi, spese, foto prima/dopo e fornitori. — #65; `migrate_v47_progetti.sql` applicata il 23 novembre 2026.
- [x] **Fondo sostituzioni**: vita utile indicativa, costi stimati, risparmio mensile e disclaimer delle stime. — #66; `migrate_v48_fondo.sql` applicata il 23 novembre 2026.
- [x] **Profilo locatore/inquilino**: immobili e contratti, verbali ingresso/uscita, foto e letture, accesso separato per ruolo senza esposizione dati privati. — #67; `migrate_v49_affitti.sql` applicata il 23 novembre 2026.
- [x] **Casa Control**: pannello facoltativo, indicatori calcolati da eventi veri, formula trasparente, gestione mancanza dati e nessun punteggio arbitrario. — #68; nessuna migrazione.

## Collaudo di accettazione ancora aperto (23 novembre 2026)

Protocollo operativo e matrice PASS/FAIL/BLOCKED: [docs/FASE2_COLLAUDO_REALE.md](FASE2_COLLAUDO_REALE.md). La presenza di codice e test demo non chiude il collaudo reale; verificare anche migrazioni successive alla v49, account separati, email, notifiche e mobile prima di passare alla Fase 3.

Aggiornamento 24 novembre 2026: recuperati cinque documenti sul branch di integrazione basato su main. Il workflow tests.yml di main e quello del commit b428755 hanno lo stesso SHA blob: nessuna sostituzione necessaria. CI della nuova PR e collaudo reale ancora da verificare. La verifica online della 3.2 resta aperta; nessuna dichiarazione di completamento delle fasi 1 e 2.

Aggiornamento 2 dicembre 2026: copertura automatica riga per riga del registro (CI con Supabase finto, PostgreSQL 17 e, con la PR #107, Supabase vero in locale) e stato del database di produzione (migrazioni fino alla v77) in [docs/FASE2_EVIDENZA_AUTOMATICA_20261202.md](FASE2_EVIDENZA_AUTOMATICA_20261202.md). Tutte le righe del collaudo reale restano BLOCKED finché l'app online non funziona (manca `SUPABASE_SECRET_KEY` su Vercel) e non si prova con due account veri.

Aggiornamento 6 dicembre 2026: unita la PR #107. Il lavoro CI `supabase-locale` (Supabase vero in locale, tutte le 52 migrazioni fino alla v78, lingue con due account veri) gira ora su `main` a ogni modifica. Database di produzione: 61 voci di migrazione, l'ultima `v78_annulla_inventario`. Le righe del collaudo reale restano BLOCKED per lo stesso motivo; la Fase 3 non è avviata.

## Fase 3 — Solo dopo le due fasi precedenti: audit indipendente e correzioni

- [ ] Revisione separata e critica dell'intero repository; inventario API, flussi, autorizzazioni, dipendenze e dati.
- [ ] Verifica di Auth, SQL RLS e privilegi, secrets, email/OAuth/cron, documenti e upload.
- [ ] Privacy/GDPR, esportazione/cancellazione, PWA/offline, resilienza e backup/ripristino.
- [ ] Prestazioni, accessibilità WCAG, UX mobile, traduzioni e comportamenti cross-device.
- [ ] Test E2E e di regressione; report con gravità, riproducibilità, correzioni, miglioramenti e rischi residui.
- [ ] Ripetere le verifiche dopo le correzioni e pubblicare il rapporto. Audit interno automatizzato ≠ certificazione di terze parti.

## Regole operative

Le operazioni ad alto rischio o a pagamento richiedono autorizzazione esplicita. Non utilizzare credenziali di produzione per demo, non cancellare dati senza consenso, non introdurre permessi che ampliano la visibilità delle informazioni. Tenere la versione di produzione separata fino ai test. Riportare risultati verificati senza attribuire successo a controlli non effettuati.
