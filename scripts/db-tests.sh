#!/usr/bin/env bash
# Prove del database su un PostgreSQL vero, con regole di accesso, trigger e vincoli.
#
# Crea un database nuovo con un sostituto minimo di Supabase (supabase/tests/00_roles.sql e
# 01_supabase_stub.sql), esegue tutte le migrazioni nell'ordine del README e poi ogni file
# supabase/tests/*_test.sql su una copia pulita di quel database.
#
# Si ferma con errore se:
#   - una migrazione dà un errore;
#   - un file di prova dà un errore fuori dai blocchi che lo aspettano;
#   - una prova finisce con «NO» (colonna «falliti» diversa da 0).
#
# Uso: PGHOST=... PGPORT=... PGUSER=postgres [PGPASSWORD=...] scripts/db-tests.sh
# migrate_v35_cron.sql e migrate_v53_cron_push.sql restano fuori: richiedono pg_cron e pg_net,
# che ci sono solo su Supabase.
set -u
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SQL=$ROOT/supabase
TESTS=$SQL/tests
BASE=casa_prove_base
MIGRATIONS=(
  schema.sql migrate_v19.sql migrate_v20.sql migrate_v21.sql migrate_v30.sql migrate_v32_languages.sql
  harden_trigger_permissions.sql migrate_v33_audit.sql migrate_v34_saldi.sql migrate_v36_quota.sql
  migrate_v37_account.sql migrate_v38_rifiniture.sql migrate_v39_lista_spesa.sql migrate_v40_sos_cifrate.sql
  migrate_v41_ex_membri.sql migrate_v42_permessi.sql migrate_v43_automazioni.sql migrate_v44_professionisti.sql
  migrate_v45_stagionale.sql migrate_v46_scorte.sql migrate_v47_progetti.sql migrate_v48_fondo.sql
  migrate_v49_affitti.sql migrate_v50_email_promemoria.sql migrate_v51_sicurezza_funzioni.sql
  migrate_v52_ripristino_scadenze.sql migrate_v53_push_rinviate.sql migrate_v54_inviti_account.sql
  migrate_v55_autoletture_giorno.sql migrate_v56_account_cleanup.sql migrate_v57_giardino.sql migrate_v58_giardino_orto.sql
  migrate_v59_animali_foto_meteo_730.sql migrate_v60_salute.sql migrate_v61_vaccini_bambini.sql migrate_v62_scheda_spese_bilanci.sql migrate_v63_documenti_home.sql migrate_v64_rate_scadenze.sql migrate_v65_scadenze_prevenzione.sql migrate_v66_uscite_home.sql migrate_v67_scadenze_fiscali.sql migrate_v68_tributi_comune.sql migrate_v69_audit_sicurezza.sql migrate_v70_indice_push_rinviate.sql migrate_v71_bollette_care.sql migrate_v72_resoconto_email.sql migrate_v73_prezzo_unitario.sql migrate_v74_prezzo_bloccato.sql migrate_v75_annulla.sql migrate_v76_annulla_altre.sql migrate_v77_annulla_spese.sql migrate_v78_annulla_inventario.sql migrate_v79_differenziata.sql migrate_v80_turni_faccende.sql migrate_v81_colf_badanti.sql migrate_v82_menu_settimana.sql migrate_v83_annulla_novita.sql migrate_v84_scadenze_alimenti.sql migrate_v85_compleanni.sql migrate_v86_condominio.sql migrate_v87_oggi_in_casa.sql migrate_v88_annulla_dappertutto.sql migrate_v89_paghetta.sql migrate_v90_prestiti_chiavi.sql migrate_v91_menu_su_misura.sql migrate_v92_scuola_figli.sql migrate_v93_guida_ospiti.sql migrate_v94_eventi_bacheca.sql migrate_v95_tessere_buoni.sql migrate_v96_avviso_sera.sql migrate_v97_audit_natale.sql migrate_v98_lavori_programmati.sql migrate_v99_acquisti_resi.sql migrate_v100_viaggi_valigie.sql migrate_v101_rubrica.sql migrate_v102_carburante.sql migrate_v103_pratiche.sql migrate_v104_consumi_apparecchi.sql migrate_v105_prezzi_spesa.sql migrate_v106_uso_auto.sql migrate_v107_abbonamenti.sql migrate_v108_mutuo.sql migrate_v109_fotovoltaico.sql migrate_v110_scorte_riscaldamento.sql migrate_v111_entrate.sql migrate_v112_assicurazioni.sql migrate_v113_turni.sql migrate_v114_taglie_misure.sql migrate_v115_se_non_ci_sono.sql migrate_v116_multe.sql migrate_v117_patrimonio.sql migrate_v118_assistenza.sql migrate_v119_due_case.sql migrate_v120_ricambi.sql migrate_v121_da_fare.sql migrate_v122_turni_mese.sql migrate_v123_feste_valigia.sql migrate_v124_accordi.sql migrate_v125_altro_genitore.sql migrate_v126_coperture.sql migrate_v127_busta_paga.sql migrate_v128_bonus.sql migrate_v129_piano_emergenze.sql migrate_v130_foglietti.sql migrate_v131_vacanze_lezioni.sql migrate_v132_riunione_foglietti.sql migrate_v133_compiti_posti_gruppi.sql migrate_v134_giorni_famiglia_figli.sql migrate_v135_giornate_insieme_cambiamenti.sql migrate_v136_lettere_routine_ricette.sql
)
PSQL=(psql -X -q -v ON_ERROR_STOP=0)
failed=0

"${PSQL[@]}" -d postgres -c "drop database if exists $BASE" -c "create database $BASE" >/dev/null || exit 1
"${PSQL[@]}" -d postgres -f "$TESTS/00_roles.sql" >/dev/null 2>&1
"${PSQL[@]}" -d $BASE -v ON_ERROR_STOP=1 -f "$TESTS/01_supabase_stub.sql" >/dev/null || { echo "Sostituto di Supabase non installato"; exit 1; }

for f in "${MIGRATIONS[@]}"; do
  out=$("${PSQL[@]}" -d $BASE -f "$SQL/$f" 2>&1)
  if grep -qE "ERROR|FATAL" <<<"$out"; then
    echo "✗ migrazione $f"; grep -E "ERROR|FATAL" <<<"$out" | head -5 | sed 's/^/    /'; failed=1
  fi
done
[ $failed -eq 0 ] || { echo "Migrazioni non riuscite: prove non eseguite."; exit 1; }
echo "✓ ${#MIGRATIONS[@]} migrazioni senza errori"

for t in "$TESTS"/*_test.sql; do
  name=$(basename "$t" .sql); db=casa_prova_$name
  "${PSQL[@]}" -d postgres -c "drop database if exists $db" -c "create database $db template $BASE" >/dev/null || { failed=1; continue; }
  out=$("${PSQL[@]}" -A -t -F ' | ' -d $db -f "$t" 2>&1)
  errors=$(grep -E "ERROR|FATAL" <<<"$out")
  bad=$(grep -E ' \| NO$' <<<"$out")
  total=$(grep -cE ' \| (ok|NO)$' <<<"$out")
  if [ -n "$errors" ] || [ -n "$bad" ] || [ "$total" -eq 0 ]; then
    echo "✗ $name"; failed=1
    [ -n "$errors" ] && sed 's/^/    errore: /' <<<"$errors" | head -10
    [ -n "$bad" ] && sed 's/^/    fallita: /' <<<"$bad"
    [ "$total" -eq 0 ] && echo "    nessuna prova eseguita"
  else
    echo "✓ $name: $total prove"
  fi
  "${PSQL[@]}" -d postgres -c "drop database if exists $db" >/dev/null
done
"${PSQL[@]}" -d postgres -c "drop database if exists $BASE" >/dev/null
[ $failed -eq 0 ] && echo "Database: tutte le prove superate." || { echo "Database: alcune prove non superate."; exit 1; }
