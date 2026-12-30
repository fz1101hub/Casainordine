// Quando stendere (scelta dell'utente del 30 dicembre 2026, giro 28): dalle previsioni ora per ora, quanto asciuga l'aria. Un'ora
// conta quanto l'aria è lontana dall'essere satura (temperatura e umidità), un po' di più se c'è vento; con la pioggia, vera o molto
// probabile, i panni vanno tolti. È una stima: conta anche dove si stende. Funzioni pure.
export const LAUNDRY = Object.freeze({ light: 7, heavy: 12, chance: 45, rain: 0.1, wind: 45, washer: 2 });
const round = n => Math.round(n * 10) / 10;
// Quanto asciuga un'ora: circa 0,4 d'inverno con l'aria umida, 2,5 in una giornata d'estate ventilata.
export function drying({ temp, humidity, wind }) { const saturated = 0.6108 * Math.exp(17.27 * temp / (temp + 237.3)); return Math.max(0, saturated * (1 - Math.min(100, humidity) / 100)) * (1 + Math.min(30, wind) / 15); }
export const isWet = h => h.rain >= LAUNDRY.rain || h.chance >= LAUNDRY.chance;
// Le ore di luce buone per stendere: più lunghe da aprile a settembre.
export const daylight = date => (Number(date.slice(5, 7)) >= 4 && Number(date.slice(5, 7)) <= 9 ? [8, 20] : [9, 17]);
// Il primo momento in cui, stendendo, si asciuga prima della pioggia o della sera: { from, until, hours } o null.
function window(hours, need) { let best = null; for (let i = 0; i < hours.length; i++) { let sum = 0; for (let j = i; j < hours.length; j++) { if (isWet(hours[j]) || (j > i && hours[j].hour !== hours[j - 1].hour + 1)) break; sum += drying(hours[j]); if (sum >= need) { const w = { from: hours[i].hour, until: hours[j].hour + 1, hours: j - i + 1 }; if (!best || w.hours < best.hours - 1) best = w; break; } } } return best; }
// Una giornata: level great (asciuga in poche ore) | good | half (meglio finire in casa) | no, con il perché (rain | damp).
export function laundryDay(date, all, fromHour = 0) {
  const [start, end] = daylight(date), hours = all.filter(h => h.date === date && h.hour >= Math.max(start, fromHour) && h.hour < end).sort((a, b) => a.hour - b.hour); if (!hours.length) return null;
  const light = window(hours, LAUNDRY.light), heavy = window(hours, LAUNDRY.heavy), half = light ? null : [window(hours, LAUNDRY.light / 2)].find(w => w?.hours >= 2) || null, wet = hours.filter(isWet).length, windy = hours.some(h => h.wind >= LAUNDRY.wind), total = round(hours.filter(h => !isWet(h)).reduce((s, h) => s + drying(h), 0)), max = Math.round(Math.max(...hours.map(h => h.temp)));
  return { date, level: light ? (light.hours <= 4 ? 'great' : 'good') : half ? 'half' : 'no', why: light ? '' : wet >= hours.length / 3 ? 'rain' : 'damp', window: light || half, heavy, windy, total, max, rainAt: hours.find(isWet)?.hour ?? null };
}
export function laundryDays(hours = [], today, nowHour = 0) { return [...new Set(hours.map(h => h.date))].filter(d => d >= today).sort().map(d => laundryDay(d, hours, d === today ? nowHour : 0)).filter(Boolean); }
// Lenzuola, asciugamani, coperte: la giornata che asciuga di più tra quelle in cui ce la fanno.
export const bestForHeavy = days => days.filter(d => d.heavy).sort((a, b) => b.total - a.total || a.date.localeCompare(b.date))[0] || null;
// Quando aprire le finestre: se fa caldo nelle ore più fresche, altrimenti nelle più tiepide; mai con la pioggia.
export function airing(date, hours, nowHour = 0) { const day = hours.filter(h => h.date === date), hot = Math.max(...day.map(h => h.temp), -99) >= 26, able = day.filter(h => h.hour >= Math.max(nowHour, hot ? 5 : 10) && h.hour < (hot ? 24 : 17) && !isWet(h)); if (!able.length) return null; const pick = able.reduce((a, b) => (hot ? b.temp < a.temp : b.temp > a.temp) ? b : a); return { kind: hot ? 'cool' : 'warm', hour: pick.hour, temp: Math.round(pick.temp) }; }
export const clock = hour => `${String(Math.max(0, Math.min(24, hour))).padStart(2, '0')}:00`;
