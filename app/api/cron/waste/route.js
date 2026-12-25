import { getAdmin, json, scheduledCallAuthorized } from '../../../../lib/server.mjs';
import { runWasteAlerts } from '../../../../lib/waste-alerts.mjs';
import { runEveningAlerts } from '../../../../lib/evening-alerts.mjs';
import { runCron } from '../../../../lib/cron-run.mjs';
export const runtime = 'nodejs';
export const maxDuration = 300;

// Ogni ora (Supabase Cron, supabase/migrate_v79_cron_differenziata.sql): dalle 17 alle 23 l'avviso
// della sera prima per i ritiri della differenziata e gli ingombranti (lib/waste-alerts.mjs), poi l'avviso
// della sera con tutto quello che serve domani, per chi l'ha scelto (lib/evening-alerts.mjs).
export async function GET(request) {
  let admin;
  try { admin = getAdmin(); } catch { return json({error:'databaseConfig'},503); }
  if (!(await scheduledCallAuthorized(request, admin))) return json({error:'unauthorized'},401);
  const { status, body } = await runCron(admin, 'waste', async () => {
    const waste = await runWasteAlerts(admin);
    const evening = await runEveningAlerts(admin).catch(error => ({ status: 207, body: { ok: false, errors: [String(error?.message || error)] } }));
    return { status: Math.max(waste.status, evening.status), body: { ...waste.body, evening: evening.body, errors: [...(waste.body.errors || []), ...(evening.body.errors || [])] } };
  });
  return json(body, status);
}
