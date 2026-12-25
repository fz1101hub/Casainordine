// Le ore dell'avviso della sera (migrate_v96_avviso_sera.sql), senza il resto di lib/evening.mjs: le usano anche
// le preferenze (app/HomeExtra.jsx) e la Raccolta differenziata (app/Waste.jsx).
export const EVENING_HOURS = Object.freeze([17, 18, 19, 20, 21, 22, 23]);
export const eveningHour = value => (value !== null && value !== undefined && value !== '' && EVENING_HOURS.includes(Number(value)) ? Number(value) : null);
