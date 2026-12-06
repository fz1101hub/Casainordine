# Fase 2 — Delta di collaudo per modifiche concorrenti (23 novembre 2026)

> **Nota del 6 dicembre 2026.** Scheda storica: lo stato delle PR è quello del 23 novembre. La PR #88 è stata chiusa senza unione il 2 dicembre, su richiesta della responsabile; i suoi documenti sono entrati in `main` con la PR #106. Lo stato aggiornato è in [FASE2_EVIDENZA_AUTOMATICA_20261202.md](FASE2_EVIDENZA_AUTOMATICA_20261202.md).

**Stato: da verificare, non PASS.** Questa scheda integra `FASE2_COLLAUDO_REALE.md` e `FASE2_SBLOCCO_DEPLOY_CHECKLIST.md`. Non avvia l'audit di Fase 3. Le verifiche sono riferite ai commit/PR indicati e non dimostrano applicazione delle migrazioni in produzione.

## Evidenza di repository letta

- PR #99 unita in `main` con commit `80681eee5a4cf679abfb00e6550da3ea17e5e635`: differimento delle notifiche push durante l'orario silenzioso, migrazione v53 e prova `tests/promemoria-completi.test.mjs`.
- PR #101 unita in `main` con commit `84d8273b95eb0081431026659cb5fe5dfc75feaf`: eliminazione account e pulizia locale, migrazione v54, prova SQL `supabase/tests/eliminazione_account_test.sql` e browser `scripts/prove-eliminazione-account.mjs`.
- PR #102 **unita in `main` il 23 novembre 2026 alle 17:45 UTC**, merge commit `e2fc4ecd82ab20359e7e8feecc7eaa1f92a001e0` (head `23fd185f77aa857c201b16c2eb25f72a54061c42`): email HTML e solo testo, disiscrizione GET/POST con token HMAC, intestazioni `List-Unsubscribe`, controlli browser e dimensioni dei comandi desktop. Questi dettagli sono dichiarati nella descrizione della PR e **non equivalgono a CI o collaudo reale indipendentemente verificati**. La chiave di firma dipende dalla configurazione `SUPABASE_SECRET_KEY`: il blocco `503 databaseConfig` precedentemente documentato rende particolarmente importante il gate DEP.

## Gate addizionali obbligatori prima di chiudere Fase 2

| ID | Ambito | Prova reale richiesta | Esito |
| --- | --- | --- | --- |
| M53 | Migrazione v53 | Leggere lo storico delle migrazioni nell'ambiente esatto; controllare tabella, privilegi, policy e job orario; evitare di applicare SQL se la versione è già presente | BLOCKED |
| P53 | Push differite | Con due utenti di prova e fusi/orari diversi, verificare coda nell'orario silenzioso, invio dopo la fine, deduplica, scadenza e revoca preferenza; registrare solo identificativi sintetici | BLOCKED |
| M54 | Migrazione v54 | Confermare versione applicata, dipendenze e comportamento di cancellazione senza usare dati reali; verificare rollback/ripristino autorizzato in ambiente isolato | BLOCKED |
| A54 | Eliminazione account | Su utenti sintetici, controllare inviti aperti/usati, file personali/condivisi, proprietà e membership, token invalidati, cache offline e iscrizioni push; assicurare che i dati degli altri utenti restino invariati | BLOCKED |
| E102 | Email e disiscrizione | La PR #102 è ora unita in `main`; verificare che sia inclusa nello SHA candidato, poi verificare GET senza effetti, POST autorizzato con token valido, rifiuto token alterato, isolamento destinatario, lingua, versione testo, intestazioni unsubscribe e prova di invio in ambiente controllato | BLOCKED |
| RLS | Accesso reale | Eseguire richieste con JWT separati per A/B e ruoli differenti, incluse API, storage e ricerca; non sostituire con il Supabase finto o il database CI | BLOCKED |
| DEP | Deploy | Verificare nuovamente l'eventuale `503 databaseConfig` e la presenza delle variabili **solo per nome**; documentare SHA/ambiente/URL senza segreti | BLOCKED |

## Regole per la prova

1. Associare ogni risultato a SHA completo, URL della run/deploy, ambiente, data, operatore e issue; registrare PASS/FAIL/BLOCKED e non promuovere una prova locale a prova reale.
2. Non eseguire migrazioni, invii, cancellazioni o modifica di variabili di produzione senza autorizzazione; preferire account e dati sintetici e ambiente isolato.
3. Prima del rilascio, rieseguire `npm ci`, `npm test`, `npm run build`, `npm run test:languages -- http://localhost:3000` con server disponibile, test browser e SQL previsti dal workflow sullo **stesso SHA candidato**.
4. Le prove dichiarate nelle descrizioni delle PR non equivalgono a log indipendentemente verificati; le migrazioni versionate nel repository non equivalgono a migrazioni applicate.
5. Se una PR concorrente cambia codice o schema dopo il collaudo, rivalutare le righe impattate. Fase 3 resta NON AUTORIZZATA finché tutti i gate obbligatori non hanno evidenza reale.

## Aggiornamento repository — 23 novembre 2026, ore 19:41 CET

La lettura diretta dei metadati GitHub conferma PR #102 `closed / merged`, merge SHA `e2fc4ecd82ab20359e7e8feecc7eaa1f92a001e0`. La PR #88 resta `open / draft`, head `42491db92fe0d4eb1ae657df93ddb648d255d254`; GitHub riporta `mergeable=false`. **Non dedurre la causa della non-mergeability senza analizzare i conflitti e i controlli richiesti.** Prima di integrare la documentazione occorre confrontare la base `main` aggiornata con il branch, preservando eventuali modifiche concorrenti. Il gate E102 è applicabile al prossimo candidato integrato, ma resta `BLOCKED` finché non siano verificati CI sullo SHA candidato e prove reali di invio/disiscrizione. Nessun deploy, migrazione, segreto o dato modificato in questa verifica. Fase 3 non avviata.

## Verifica aggiuntiva — 23 novembre 2026, ore 20:37 CET

- Confronto diretto `main...docs/fase2-collaudo-reale-20261123`: **diverged**, branch avanti di **15 commit** e indietro di **32 commit**; base `main` osservata `18cbc31595d03f29f970cf574b881eb765deb1f1`, merge-base `5ac3c7a8b2477c0a5182ac9346809cafa23b3824`. Il confronto elenca **7 file** differenti: `.github/workflows/tests.yml`, cinque nuovi documenti di collaudo e `docs/ROADMAP_V32_V4.md`. Questo confronto non dimostra da solo l'assenza o la presenza di conflitti: richiede un aggiornamento prudente del branch prima del merge.
- GitHub Actions sul commit `4f3045e00a46085894b09985d155cb76529ba7c7`: run **#45241095734**, workflow `Test automatici`, `completed / success`. È verificato l'esito complessivo, **non** i singoli log/job né le prove reali. URL: https://github.com/fz1101hub/Casainordine/actions/runs/45241095734
- Decisione: mantenere PR #88 draft e gate M53/P53/M54/A54/E102/RLS/DEP `BLOCKED`; non fondere il branch divergente senza risoluzione e nuova CI sullo SHA candidato. Nessun audit di Fase 3, deploy o migrazione.

## Verifica CI del commit f522bbc — 23 novembre 2026, ore 21:35 CET

- GitHub Actions **run #45250876493**, workflow `Test automatici`, associata al commit `f522bbc7828b6213b0f24d4e2cf1736f2f25d6ed`: **completed / success**. URL: https://github.com/fz1101hub/Casainordine/actions/runs/45250876493
- Controllati i riepiloghi dei tre job, tutti **completed / success**: `test` (build Next.js, test logici, browser demo, lingue, accessibilità, sezioni Fase 2, anteprima email); `accesso` (Supabase **finto**, ruoli, backup/ripristino, offline, responsive, cancellazione account, carico sintetico); `database` (migrazioni e policy in ambiente CI). **Non** sono stati esaminati i log integrali, né verificati Supabase reale, invio email o deploy pubblico.
- Confronto aggiornato `main...docs/fase2-collaudo-reale-20261123`: **diverged**, avanti di **16** commit, indietro di **32**; base `18cbc31595d03f29f970cf574b881eb765deb1f1`; merge-base `5ac3c7a8b2477c0a5182ac9346809cafa23b3824`; sette file differenti. Non eseguire merge automatico senza verificare conflitti e differenze concorrenti.
- Gate M53/P53/M54/A54/E102/RLS/DEP: **BLOCKED**. Questa evidenza CI non soddisfa i gate di collaudo reale. PR #88 resta draft; Fase 3 non avviata. Nessun deploy o intervento sui dati/segreti.

## Verifica GitHub — 23 novembre 2026, ore 22:38 CET

- La PR draft #88 è ancora `open`, head `95690945adcdcb383b8f9d1e4a7a479d2fe5a69b`, base `main` `5ac3c7a8b2477c0a5182ac9346809cafa23b3824`; GitHub ora riporta **`mergeable=true`**. Il valore è cambiato rispetto alla precedente osservazione `false`, ma **non** costituisce approvazione al merge, né dimostra aggiornamento del branch o collaudo reale.
- Sullo SHA `95690945adcdcb383b8f9d1e4a7a479d2fe5a69b`, workflow `Test automatici`, run **#45260940266**: `completed / success`. URL: https://github.com/fz1101hub/Casainordine/actions/runs/45260940266 . I job `database`, `test` e `accesso` risultano tutti `completed / success`; verificati i riepiloghi dei passi (migrazioni/policy CI, build, test browser demo, lingue, accessibilità, accesso con Supabase finto). Non letti i log completi. Le prove CI non dimostrano isolamento con JWT reali né invio email o deploy.
- Confronto `main...docs/fase2-collaudo-reale-20261123`: **diverged**, **17 avanti / 32 indietro**, sette file differenti; `main` osservato `18cbc31595d03f29f970cf574b881eb765deb1f1`, merge-base `5ac3c7a8b2477c0a5182ac9346809cafa23b3824`. Occorre ancora verificare il risultato integrato sullo SHA candidato aggiornato; non è stato eseguito merge.
- **Decisione:** gate M53/P53/M54/A54/E102/RLS/DEP ancora `BLOCKED`. PR draft, Fase 2 attiva, Fase 3 non avviata. Nessun deploy, migrazione, segreto o dato di produzione modificato.

## Correzione CI del branch — 23 novembre 2026, ore 23:32 CET

- Verificata run #45271736404 sul commit `18551da74d8cfce61725b4c93a460f897bcd7690`: `completed/success`; job `test`, `accesso` e `database` riusciti secondo i riepiloghi GitHub (non log integrali). https://github.com/fz1101hub/Casainordine/actions/runs/45271736404
- **Differenza concreta rilevata**: il file `.github/workflows/tests.yml` sul branch conteneva ancora checkout/setup-node precedenti e mancava il job `accesso` e la prova email presenti in `main`. Il confronto dei file ha evidenziato una regressione potenziale della copertura CI nel candidato di merge, non rilevabile dal solo stato verde del workflow.
- **Correzione applicata**: il workflow del branch è stato allineato byte per byte alla versione osservata su `main`, commit `0996229d99e88fd42e109089365ea9571f57c858`, ripristinando i job e le prove aggiornate senza modificare dati, configurazioni di produzione o segreti. Questo non integra gli altri 32 commit mancanti da `main`.
- **Da verificare**: CI del commit correttivo e confronto con `main` aggiornato prima di qualsiasi merge. Gate M53/P53/M54/A54/E102/RLS/DEP ancora BLOCKED; Fase 3 non avviata.
