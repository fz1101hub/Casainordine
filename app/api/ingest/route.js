import { getAdmin, hashToken, json } from '../../../lib/server.mjs';
import { addDaysISO, normalizeDate, parseMoney } from '../../../lib/dates.mjs';
import { DUPLICATE, findDuplicate } from '../../../lib/bill-duplicates.mjs';
export const runtime = 'nodejs';

// La stessa bolletta già registrata in un altro modo (a mano, da documento o email, con un'altra
// automazione): si salva lo stesso e si restituisce l'id di quella esistente; nell'app la coppia
// compare tra i possibili doppioni (lib/bill-duplicates.mjs). Se il controllo non riesce: null.
async function similarBill(admin, bill) {
  try {
    const {data,error} = await admin.from('bills').select('id,title,supplier,category,amount,due_date,period_start,period_end,is_estimate')
      .eq('user_id',bill.user_id).is('home_id',null).eq('is_estimate',false).neq('id',bill.id)
      .gte('due_date',addDaysISO(bill.due_date,-DUPLICATE.days)).lte('due_date',addDaysISO(bill.due_date,DUPLICATE.days)).limit(200);
    if (error) return null;
    return findDuplicate(bill, data || [])?.id || null;
  } catch { return null; }
}

export async function POST(request) {
  try {
    const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || '';
    if (!/^cio_[\w-]{40,}$/.test(token)) return json({error:'ingestKey'},401);
    const admin = getAdmin();
    const {data:key,error:keyError} = await admin.from('integration_keys').select('user_id').eq('token_hash',hashToken(token)).maybeSingle();
    // Il database non risponde: si riprova più tardi, la chiave è quella giusta.
    if (keyError) { console.error('[ingest]', String(keyError.message || keyError).slice(0, 160)); return json({error:'temporarilyUnavailable'},503); }
    if (!key) return json({error:'ingestKey'},401);
    const raw = await request.text();
    if (raw.length > 15000) return json({error:'requestTooLarge'},413);
    let body;
    try { body = JSON.parse(raw); } catch { return json({error:'invalidJson'},400); }
    const amount = parseMoney(body.amount), due_date = normalizeDate(body.due_date);
    const external_id = String(body.external_id || '').trim();
    const title = String(body.title || '').trim(), supplier = String(body.supplier || '').trim();
    if (!Number.isFinite(amount) || !due_date || !title || title.length > 180 || supplier.length > 120 || !external_id || external_id.length > 180)
      return json({error:'ingestFields'},400);
    const bill = {user_id:key.user_id,title,supplier,amount,due_date,
      category:String(body.category || 'Altro').slice(0,60), source:'webhook',external_id,
      is_estimate:false,paid_at: body.paid === true ? new Date().toISOString() : null};
    const {data,error} = await admin.from('bills').insert(bill).select('id').single();
    // A repeated event must NOT reset a payment that the user marked as paid.
    if (error?.code === '23505') {
      const {data:existing} = await admin.from('bills').select('id').eq('user_id',key.user_id)
        .eq('source','webhook').eq('external_id',external_id).maybeSingle();
      if (existing) return json({ok:true,id:existing.id,duplicate:true});
    }
    if (error) throw error;
    return json({ok:true,id:data.id,duplicate:false,possible_duplicate:await similarBill(admin,{...bill,id:data.id})});
  } catch { return json({error:'ingestFailed'},500); }
}
