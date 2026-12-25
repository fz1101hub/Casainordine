import { getAdmin, json, scheduledCallAuthorized } from '../../../../lib/server.mjs';
import { runWasteAlerts } from '../../../../lib/waste-alerts.mjs';
import { runEveningAlerts } from '../../../../lib/evening-alerts.mjs';
export const runtime = 'nodejs';
export const maxDuration = 60;

// Ogni ora (Supabase Cron, supabase/migrate_v79_cron_differenziata.sql): dalle 17 alle 23 l'avviso
// della sera prima per i ritiri della differenziata e gli ingombranti (lib/waste-alerts.mjs), poi l'avviso
// della sera con tutto quello che serve domani, per chi l'ha scelto (lib/evening-alerts.mjs).
export async function GET(request) {
  let admin;
  try { admin = getAdmin(); } catch { return json({error:'databaseConfig'},503); }
  if (!(await scheduledCallAuthorized(request, admin))) return json({error:'unauthorized'},401);
  const { status, body } = await runWasteAlerts(admin);
  const evening = await runEveningAlerts(admin).catch(() => ({ status: 207, body: { ok: false } }));
  return json({ ...body, evening: evening.body }, Math.max(status, evening.status));
}
