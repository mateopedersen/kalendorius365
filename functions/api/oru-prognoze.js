import { rememberSupplement } from "../../lib/weather-page-cache.mjs";
import { weatherPlaces } from "../../lib/weather-places.mjs";
import { getPrecipitationOutlook } from "../../lib/precipitation-outlook.mjs";
import { airCell, airQualityLayers, getAirConditions } from "../../lib/air-conditions.mjs";
import { WEATHER_CITY_BY_ID } from "../../shared/weather-cities.js";
import { lookupCity, recentCity } from "../../lib/weather-city-cache.mjs";
import { getOpenForecast, localHour, weatherDate, cityForecast } from "../../lib/weather-forecast.mjs";

const inFlight = new Map();
const outlooks = { krituliai: getPrecipitationOutlook, aplinka: getAirConditions };
const hour = 3600000;
const freshHeader = "X-Weather-Fresh-Until";
const savedHeader = "X-Weather-Saved-At";

// Allow one short retry for a broken connection or gateway. Never repeat a
// rate-limited request, a maintenance response or an expired operation.
async function publicWeatherFetch(url, options) {
  const started = Date.now();
  const retry = new URL(url);
  const compact = retry.origin === "https://api.met.no" &&
    retry.pathname === "/weatherapi/locationforecast/2.0/complete";
  const cams = retry.origin === "https://eccharts.ecmwf.int" && retry.pathname === "/wms/" &&
    retry.searchParams.get("request") === "GetFeatureInfo";
  // The 6.5 s MET and 18 s CAMS deadlines include the second request.
  // Reserve at least 2.3 s and 4.8 s respectively after the 200 ms pause.
  const retryWithin = compact ? 4000 : cams ? 13000 : 1000;
  // Bound time to response headers, not the entire request. Cancel a
  // stalled connection before trying a smaller feed under the original signal.
  // Keep the same signal on normal gateway retries and on streamed bodies.
  const first = compact || cams ? new AbortController() : null;
  const parent = options.signal;
  let stalled = false, timer;
  if (first) {
    parent?.throwIfAborted();
    parent?.addEventListener("abort", () => first.abort(parent.reason), { once: true });
    timer = setTimeout(() => {
      stalled = true;
      first.abort();
    }, cams ? 12500 : 3700);
    options = { ...options, signal: first.signal };
  }
  try {
    const result = await fetch(url, options);
    if (first) clearTimeout(timer);
    if (![500, 502, 504, 520, 521, 522, 523, 524].includes(result.status) ||
        result.headers.has("Retry-After") || Date.now() - started > retryWithin) return result;
    await result.body?.cancel().catch(() => {});
  } catch (error) {
    if ((!stalled && !(error instanceof TypeError)) || Date.now() - started > retryWithin) throw error;
    if (stalled) options = { ...options, signal: parent };
  } finally {
    if (first) clearTimeout(timer);
  }
  options.signal?.throwIfAborted();
  await new Promise(resolve => setTimeout(resolve, 200));
  options.signal?.throwIfAborted();
  // The smaller MET response uses the same coordinates, forecast model and
  // validation. A cached gateway failure on the full feed need not affect it.
  if (compact) {
    retry.pathname = "/weatherapi/locationforecast/2.0/compact";
  } else if (cams) {
    // Keep the grid and hour. Request the five pollutants without the six
    // pollen layers. Missing pollen stays unavailable and expires in <= 5 min.
    retry.searchParams.set("layers", airQualityLayers);
    retry.searchParams.set("query_layers", airQualityLayers);
  }
  return fetch(retry, options);
}

function responseHeaders(seconds) {
  return {
    "Cache-Control": seconds > 0 ? "public, max-age=" + seconds : "no-store",
    "Content-Type": "application/json",
    "X-Content-Type-Options": "nosniff",
  };
}

function lifetime(segment, at, ttl) {
  const [h, m] = localHour.format(at).split(":").map(Number);
  // All lifetimes are short. Bound them to the local midnight or CAMS hour.
  const boundary = ((segment === "aplinka" ? 1 : 24 - h) * 60 - m) * 60 - at.getUTCSeconds();
  return Math.max(0, Math.floor(Math.min(ttl, boundary - 1)));
}

// Never reuse another place, model date or observation hour. Only a public
// response that still covers this hour can bridge a transient provider outage.
async function recover(cached, segment, now) {
  if (!cached?.ok) return null;
  const saved = Number(cached.headers.get(savedHeader));
  if (!saved || saved > +now || +now - saved >= 2 * hour) return null;
  const data = await cached.json().catch(() => null);
  if (!data || data.stale) return null;
  const current = Math.floor(+now / hour) * hour;
  const coversHour = slots => Array.isArray(slots) && slots.some(s => s.time === current && Number.isFinite(s.mm));
  if (segment === "aplinka") {
    if (data.source !== "CAMS" || saved < current ||
        ![data.air, data.pollen].some(rows => rows?.some(row => row.time === current))) return null;
  } else {
    const today = weatherDate(now);
    if (weatherDate(new Date(saved)) !== today) return null;
    if (segment === "krituliai") {
      if (data.source !== "MET Norway" || !coversHour(data.slots)) return null;
    } else {
      const day = data.days?.[0];
      if (!["MET Norway", "LHMT / Meteo LT"].includes(data.source) || day?.datetime !== today ||
          !day.hours?.some(s => s.datetimeEpoch * 1000 === current && Number.isFinite(s.temp))) return null;
      if (data.rain && !coversHour(data.rain.slots)) delete data.rain;
    }
  }
  return Response.json({ ...data, stale: true, cacheSeconds: 60 }, { headers: responseHeaders(0) });
}

// Keep the public cache and provider validation identical for the API and HTML.
// A new reading can be used directly by the renderer without cloning the
// response stream and parsing the same hourly JSON back into objects.
async function forecastResult(context, forPage) {
  const url = new URL(context.request.url);
  const place = weatherPlaces.get(url.searchParams.get("vieta"));
  const segment = url.searchParams.get("dalis") || "forecast";
  if (!place || !(segment === "forecast" || Object.hasOwn(outlooks, segment)))
    return Response.json({ error: "Vietovė arba laikotarpis nerastas." }, { status: 404 });

  const requestedAt = new Date();
  const cacheUrl = new URL("/api/oru-prognoze", url);
  const air = segment === "aplinka";
  const point = air ? airCell(place) : place;
  cacheUrl.search = new URLSearchParams({
    rinkinys: air ? "cams-v1" : "atviri-v2", vieta: air ? "grid" : place.slug, dalis: segment,
    diena: air ? requestedAt.toISOString().slice(0, 13) : weatherDate(requestedAt), taskas: `${point.latitude},${point.longitude}`,
  });
  const key = new Request(cacheUrl);
  const cache = globalThis.caches?.default;
  const cached = await cache?.match(key).catch(() => null);
  if (cached?.ok) {
    // Old cache entries already have a short TTL and contain no backup data.
    if (!cached.headers.has(freshHeader)) return cached;
    const left = Math.floor((Number(cached.headers.get(freshHeader)) - Date.now()) / 1000);
    if (left > 0) return new Response(cached.body, { headers: responseHeaders(left) });
  }
  let job = inFlight.get(key.url);
  if (!job) {
    const load = segment === "forecast" ? getOpenForecast : outlooks[segment];
    const upstream = load(place, requestedAt, publicWeatherFetch, context.readMet);
    job = upstream.finally(() => inFlight.delete(key.url));
    inFlight.set(key.url, job);
  }
  let data;
  try {
    data = await job;
  } catch {
    const now = new Date();
    const previous = await recover(cached, segment, now).catch(() => null);
    if (previous) return previous;
    // A visitor may have loaded the home widget first. Only an exact LHMT
    // match for this town, day and forecast hour can fill a brief outage.
    if (segment === "forecast" && cache && WEATHER_CITY_BY_ID.has(place.solar)) {
      const city = WEATHER_CITY_BY_ID.get(place.solar);
      const entry = await lookupCity(cache, url, city);
      const saved = await recentCity(entry, city, +now).catch(() => null);
      if (saved?.forecast && weatherDate(new Date(saved.fetchedAt)) === weatherDate(now)) {
        try {
          const backup = cityForecast(place, weatherDate(now), saved.forecast, saved.fetchedAt);
          const epoch = Math.floor(+now / hour) * 3600;
          if (backup.days[0].hours.some(slot => slot.datetimeEpoch === epoch && Number.isFinite(slot.temp)))
            return Response.json({ ...backup, stale: true, cacheSeconds: 60 }, { headers: responseHeaders(0) });
        } catch { /* An unrelated or incomplete widget record is not a forecast. */ }
      }
    }
    if (segment === "krituliai" && cache) {
      // The combined public forecast may have current hourly rain, even if
      // this location has never been requested through the rain-only route.
      cacheUrl.searchParams.set("dalis", "forecast");
      const backup = await cache.match(new Request(cacheUrl)).catch(() => null);
      const result = await recover(backup, "forecast", now).catch(() => null);
      const data = await result?.json();
      if (data?.source === "MET Norway" && data.rain?.source === "MET Norway")
        return Response.json({ ...data.rain, stale: true, cacheSeconds: 60 }, { headers: responseHeaders(0) });
    }
    return Response.json({ error: "Orų duomenys šiuo metu nepasiekiami." }, {
      status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "60" },
    });
  }
  const seconds = data.cacheSeconds ?? (segment === "forecast" ? (data.source === "LHMT / Meteo LT" ? 300 : 1200) : 21600);
  const ttl = data.complete === false ? 0 : lifetime(segment, requestedAt, Math.min(seconds, 3600));
  const until = +requestedAt + ttl * 1000;
  const remaining = Math.max(0, Math.floor((until - Date.now()) / 1000));
  const store = cache && remaining > 0;
  const json = store || !forPage ? JSON.stringify(data) : null;
  if (store) {
    // The longer retention period belongs only to the private backup entry.
    const entry = new Response(json, { headers: {
      ...responseHeaders(remaining + 3600), [freshHeader]: String(until), [savedHeader]: String(+requestedAt),
    } });
    const writing = cache.put(key, entry).catch(() => {});
    if (context.waitUntil) context.waitUntil(writing);
    else await writing;
  }
  if (forPage) return { payload: data, seconds: remaining };
  if (segment !== "aplinka") {
    rememberSupplement(context, place, "rain", segment === "krituliai" ? data : data.rain, remaining);
  }
  return new Response(json, { headers: responseHeaders(remaining) });
}

export function onRequestGet(context) {
  return forecastResult(context, false);
}

export async function pageForecast(context) {
  const result = await forecastResult(context, true);
  if (!(result instanceof Response)) return result;
  // Cached and stale responses must keep their remaining TTL, including no-store.
  if (!result.ok) return null;
  const maxAge = result.headers.get("Cache-Control")?.match(/max-age=(\d+)/)?.[1];
  return { payload: await result.json(), seconds: Number(maxAge || 0) };
}
