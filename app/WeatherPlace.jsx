'use client';
// Il luogo per il meteo, lo stesso del giardino (home_seasonal_settings): chi non l'ha ancora scelto lo sceglie anche da qui.
// Le richieste passano dal server dell'app, mai dal browser a Open-Meteo. I testi sono quelli del giardino.
import { useCallback, useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { useLanguage, useSection } from './LanguageProvider';
import { useLatestRequest } from './use-stable';
import { apiErrorText, friendlyError } from '../lib/friendly-error.mjs';
import { WEATHER } from '../lib/weather.mjs';

const COLUMNS = 'id,climate,weather_lat,weather_lon,weather_place';
export function useWeatherPlace({ client, demo, user, homeId }) {
  const [row, setRow] = useState(null), [ready, setReady] = useState(Boolean(demo)), begin = useLatestRequest(), userId = user?.id;
  const api = useCallback(async path => { const { data: { session } } = await client.auth.getSession(); if (!session?.access_token) throw new Error('weatherLogin'); const response = await fetch(path, { headers: { Authorization: `Bearer ${session.access_token}` } }), body = await response.json().catch(() => ({})); if (!response.ok) throw Object.assign(new Error(body.error || 'weatherUnavailable'), { body }); return body; }, [client]);
  const read = useCallback(async () => { if (demo || !client || !userId) return; const fresh = begin(); setReady(false); setRow(null); const q = client.from('home_seasonal_settings').select(COLUMNS), { data } = await (homeId ? q.eq('home_id', homeId) : q.eq('user_id', userId).is('home_id', null)).limit(1).maybeSingle(); if (fresh()) { setRow(data || null); setReady(true); } }, [client, demo, homeId, userId, begin]);
  useEffect(() => { read(); }, [read]);
  return { row, setRow, ready, api, has: row?.weather_lat !== null && row?.weather_lat !== undefined };
}
export default function WeatherPlace({ client, homeId, writable, place, onNotify, onDone = () => {} }) {
  const { t: tr, locale } = useLanguage(), ready = useSection('garden'), [query, setQuery] = useState(''), [found, setFound] = useState(null), [busy, setBusy] = useState(false); if (!ready) return null;
  const search = async event => { event.preventDefault(); if (busy || query.trim().length < WEATHER.queryMin) return; setBusy(true); try { setFound((await place.api(`/api/weather/places?q=${encodeURIComponent(query.trim())}&lang=${String(locale).slice(0, 2)}`)).places || []); } catch (error) { setFound(null); onNotify(apiErrorText(error.body || { error: error.message }, tr, 'api.weatherUnavailable'), { error: true }); } finally { setBusy(false); } };
  const choose = async p => { if (busy) return; setBusy(true); const patch = { weather_lat: p.lat, weather_lon: p.lon, weather_place: p.label }, { data, error } = place.row?.id ? await client.from('home_seasonal_settings').update(patch).eq('id', place.row.id).select(COLUMNS).maybeSingle() : await client.from('home_seasonal_settings').insert({ climate: 'mild', home_id: homeId || null, ...patch }).select(COLUMNS).maybeSingle(); setBusy(false); if (error) { onNotify(friendlyError(error, tr), { error: true }); return; } place.setRow(data || { ...place.row, ...patch }); setFound(null); setQuery(''); onNotify(tr('garden.weather.saved', { place: p.label })); onDone(); };
  return <div className="weather-place">{writable ? <form className="garden-weather-search" onSubmit={search}><label className="extra-field">{tr('garden.weather.place')}<input value={query} minLength={WEATHER.queryMin} maxLength={WEATHER.queryMax} placeholder={tr('garden.weather.placePlaceholder')} onChange={e => setQuery(e.target.value)} /></label><button className="btn btn-soft" disabled={busy || query.trim().length < WEATHER.queryMin}><Search size={15} aria-hidden="true" /> {tr(busy ? 'garden.weather.searching' : 'garden.weather.search')}</button></form> : <p className="muted">{tr('garden.readOnly')}</p>}
    {found && (found.length ? <ul className="garden-weather-places">{found.map(p => <li key={`${p.lat},${p.lon},${p.label}`}><button type="button" className="btn btn-soft" disabled={busy} onClick={() => choose(p)}>{p.label}</button></li>)}</ul> : <p className="muted">{tr('garden.weather.noResults')}</p>)}<small className="muted">{tr('garden.weather.privacy')}</small></div>;
}
