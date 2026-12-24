import { getAdmin, json, scheduledCallAuthorized } from '../../../../lib/server.mjs';
import { runWasteAlerts } from '../../../../lib/waste-alerts.mjs';
export const runtime = 'nodejs';
export const maxDuration = 60;

// Ogni ora (Supabase Cron, supabase/migrate_v79_cron_differenziata.sql): dalle 17 alle 23 l'avviso
// della sera prima per i ritiri della differenziata e gli ingombranti (lib/waste-alerts.mjs).
export async function GET(request) {
  let admin;
  try { admin = getAdmin(); } catch { return json({error:'databaseConfig'},503); }
  if (!(await scheduledCallAuthorized(request, admin))) return json({error:'unauthorized'},401);
  const { status, body } = await runWasteAlerts(admin);
  return json(body, status);
}
