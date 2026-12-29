// This entry is deliberately separate from the public API URL. It contains
// only the original Meteo LT payload for the selected city and station.
const hour = 3600000;
const time = value => typeof value === "string" ? Date.parse(value.replace(" ", "T") + "Z") : NaN;
const cacheKey = (origin, city) => new Request(new URL("/api/weather?cache=lhmt-v1&city=" + city.id, origin));
const freshHeader = "X-LHMT-Fresh-Until";

export async function lookupCity(cache, origin, city) {
  if (!cache || !city) return null;
  try {
    const item = await cache.match(cacheKey(origin, city));
    if (!item?.ok || item.headers.get("X-LHMT-City") !== city.id) return null;
    return item;
  } catch { return null; }
}

export function freshCity(entry, now) {
  if (!entry) return null;
  const remaining = Math.floor((Number(entry.headers.get(freshHeader)) - now) / 1000);
  if (!(remaining > 0 && remaining <= 1200)) return null;
  return new Response(entry.body, {headers: {
    "Content-Type": "application/json", "Cache-Control": "public, max-age=" + remaining,
    "X-Content-Type-Options": "nosniff",
  }});
}

export async function saveCity(cache, origin, city, data, seconds) {
  if (!cache) return;
  try {
    const entry = Response.json(data, {headers: {
      "Cache-Control": "public, max-age=3600",
      [freshHeader]: String(Date.parse(data.fetchedAt) + seconds * 1000),
      "X-LHMT-City": city.id,
    }});
    await cache.put(cacheKey(origin, city), entry);
  } catch { /* A cache write failure does not invalidate a provider response. */ }
}

export async function recentCity(entry, city, now) {
  if (!entry) return null;
  const data = await entry.json().catch(() => null);
  const age = now - Date.parse(data?.fetchedAt);
  if (!(age >= 0 && age < hour) || data?.source !== "LHMT / Meteo LT" || data.stale) return null;
  const f = data.forecast, o = data.observation;
  const forecast = f?.place?.code === city.id && f.place.countryCode === "LT" && f.place.name === city.name &&
    Array.isArray(f.forecastTimestamps) && f.forecastTimestamps.some(slot =>
      Number.isFinite(slot?.airTemperature) && Math.abs(time(slot.forecastTimeUtc) - now) < hour) ? f : null;
  const obs = city.station && o?.station?.code === city.station && Array.isArray(o.observations)
    ? o.observations.filter(slot => {
      const elapsed = now - time(slot?.observationTimeUtc);
      return elapsed >= 0 && elapsed < 2 * hour && Number.isFinite(slot?.airTemperature);
    }) : [];
  if (!forecast && !obs.length) return null;
  return {...data, observation: obs.length ? {...o, observations: obs} : null, forecast, stale: true};
}
