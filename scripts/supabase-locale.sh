#!/usr/bin/env bash
# Prove con Supabase vero (Auth, PostgREST e database), in uno stack locale usa-e-getta: nella CI
# (lavoro «supabase-locale») o su un computer con Docker. Mai sul progetto online.
#
# 1. Avvia lo stack locale con la CLI di Supabase (versione bloccata), senza i servizi che non
#    servono (studio, immagini, funzioni, log, realtime).
# 2. Applica tutte le migrazioni nell'ordine di scripts/db-tests.sh.
# 3. Esegue scripts/prove-lingue-supabase-reale.mjs: due account veri, preferenze di lingua nelle
#    sei lingue, isolamento tra account, vincolo sulla lingua, accesso anonimo.
#
# Uso: bash scripts/supabase-locale.sh   (poi, per spegnere: npx supabase@3.5.0 stop --no-backup)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
CLI=(npx --yes supabase@3.5.0)
if [ ! -f supabase/config.jsonc ] && [ ! -f supabase/config.toml ]; then "${CLI[@]}" init >/dev/null; fi
"${CLI[@]}" start -x studio,imgproxy,edge-runtime,logflare,vector,supavisor,realtime,postgres-meta
eval "$("${CLI[@]}" status -o env)"
DB="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
KEY="${ANON_KEY:-${PUBLISHABLE_KEY:-}}"
[ -n "$KEY" ] || { echo "Chiave pubblica dello stack locale non trovata"; exit 1; }

# Le migrazioni nello stesso ordine delle prove del database.
eval "$(sed -n '/^MIGRATIONS=(/,/^)/p' scripts/db-tests.sh)"
for f in "${MIGRATIONS[@]}"; do
  if ! out=$(psql "$DB" -X -q -v ON_ERROR_STOP=1 -f "supabase/$f" 2>&1); then
    echo "✗ migrazione $f"; echo "$out" | grep -E "ERROR|FATAL" | head -5 | sed 's/^/    /'; exit 1
  fi
done
echo "✓ ${#MIGRATIONS[@]} migrazioni applicate su Supabase locale"
SUPABASE_LOCAL_ANON_KEY="$KEY" node scripts/prove-lingue-supabase-reale.mjs
echo "✓ Lingue con Auth e PostgREST veri: persistenza e isolamento verificati"
