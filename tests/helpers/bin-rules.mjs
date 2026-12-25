// Le regole del cestino (righe in cascata, collegamenti, voce a cui appartengono) come le dice il database:
// private.v88_bin_config fino alla v93, riscritta intera a ogni migrazione, e private.v94_bin_rules per le
// tabelle nate dopo. Si leggono da tutte le migrazioni in ordine: vale l'ultima che nomina una tabella.
import { readFileSync, readdirSync } from 'node:fs';

export function binRules() {
  const dir = new URL('../../supabase/', import.meta.url), rules = {};
  const files = readdirSync(dir).filter(f => /^migrate_v\d+.*\.sql$/.test(f)).map(f => ({ n: Number(f.match(/^migrate_v(\d+)/)[1]), sql: readFileSync(new URL(f, dir), 'utf8') })).sort((a, b) => a.n - b.n);
  for (const { sql } of files) for (const [, table, rule] of sql.matchAll(/^\s*when '(\w+)' then \$j\$(.*?)\$j\$/gm)) rules[table] = JSON.parse(rule);
  return rules;
}
