// Retain compact, independent last-good readings. A slow road feed must never hide a forecast.
import { pageKey } from "./weather-page-cache.mjs";
import { pageForecast } from "../functions/api/oru-prognoze.js";
import { onRequestGet as roadApi } from "../functions/api/keliu-orai.js";

import { weatherDate } from "./weather-forecast.mjs";
import { readMetLocation } from "./precipitation-outlook.mjs";
import { getDisplayClimate, getDisplayForecast } from "./weather-display-forecast.mjs";
import { climateSpan } from "./weather-view.mjs";
import { readStationObservation, stationFor } from "./weather-settlement.mjs";

const hour = 3600000;
const hourWindow = 8 * hour;
const running = new Map();
const segments = ["forecast", "rain", "road"];

// Keep HTML-only provider data separate. Only a fresh response from one of
// our two public endpoints may seed the browser's first request.
function snapshot(entry, kind, now) {
  const payload = entry.value;
  const open = entry.publicApi === true && !payload.stale && entry.expires > now &&
    ((kind === "forecast" && (payload.source === "MET Norway" || payload.source === "LHMT / Meteo LT") &&
      payload.days?.[0]?.datetime === weatherDate(new Date(now))) ||
     (kind === "road" && payload.source === "Via Lietuva" && Array.isArray(payload.stations)));
  const value = entry.publicApi === true ? compact(kind, payload, now) : payload;
  return open ? { value, previous: false, initial: { expires: entry.expires, data: payload } } :
    { value, previous: false };
}

function compact(kind, payload, now) {
  if (kind === "climate") return { source: payload.source, fetchedAt: payload.fetchedAt, days: payload.days };
  if (kind === "road") return { stations: payload.stations.slice(0, 5) };
  if (kind === "rain") return { updatedAt: payload.updatedAt, slots: payload.slots.map(({ time, mm, symbol }) => ({ time, mm, symbol })) };
  return {
    source: payload.source, fetchedAt: payload.fetchedAt, updatedAt: payload.updatedAt, current: payload.current,
    days: payload.days.slice(0, 15).map(({ datetime, tempmin, tempmax, precip, windgust, icon, source, sunrise, sunset, hours }) => ({
      datetime, tempmin, tempmax, precip, windgust, icon, source, sunrise, sunset,
      hours: (hours || []).filter(slot => Math.abs(slot.datetimeEpoch * 1000 - now) <= hourWindow)
        .map(({ datetimeEpoch, source, icon, temp, feelslike }) => ({ datetimeEpoch, source, icon, temp, feelslike })),
    })),
  };
}

async function refreshSegment(context, place, kind, store, now, remember, span) {
  const origin = new URL(context.request.url).origin;
  const url = new URL(kind === "road" ? "/api/keliu-orai" : "/api/oru-prognoze", origin);
  url.searchParams.set("vieta", place.slug);
  if (kind === "rain") url.searchParams.set("dalis", "krituliai");
  const key = pageKey(origin, place, kind, span);
  const cache = await store;
  const saved = await cache?.match(key).then(r => r?.json()).catch(() => null);
  if (saved?.value && saved.savedAt <= now && saved.savedAt > now - 6 * hour) {
    const sameDay = kind !== "forecast" || weatherDate(new Date(saved.savedAt)) === weatherDate(new Date(now));
    if (saved.expires > now && sameDay) return snapshot(saved, kind, now);
    remember({ value: saved.publicApi ? compact(kind, saved.value, now) : saved.value, previous: true });
  }
  // The interactive atlas loads these two independent panels immediately.
  // Keep the main forecast, climate and local station on the server. Never
  // parse all road stations and a second hourly model to render a cold URL.
  if (context.deferSupplements && (kind === "rain" || kind === "road")) return null;
  let job = running.get(key.url);
  if (!job) {
    job = (async () => {
      const at = new Date(now);
      let payload;
      let seconds;
      let publicApi = false;
      if (kind === "forecast") {
        payload = await getDisplayForecast(place, at, fetch, hourWindow).catch(() => null);
      } else if (kind === "climate") {
        payload = await getDisplayClimate(place, span.start, span.end, at);
      }
      if (payload) {
        seconds = payload.cacheSeconds;
      } else {
        const input = { request: new Request(url), waitUntil: context.waitUntil, readMet: context.readMet };
        if (kind === "road") {
          const res = await roadApi(input);
          if (!res.ok) return null;
          payload = await res.json();
          seconds = Number(res.headers.get("Cache-Control")?.match(/max-age=(\d+)/)?.[1] || 0);
        } else {
          const reading = await pageForecast(input);
          if (!reading) return null;
          ({ payload, seconds } = reading);
        }
        publicApi = (kind === "forecast" || kind === "road") && seconds > 0 && !payload.stale;
      }
      const value = publicApi ? payload : compact(kind, payload, now);
      if (payload.stale) return { value, previous: true };
      const maxAge = kind === "climate" ? 21600 : kind === "forecast" ? 1200 : 300;
      const entry = { savedAt: now, expires: now + Math.min(seconds, maxAge) * 1000, value, publicApi };
      if (cache && seconds > 0) {
        const write = cache.put(key, Response.json(entry, { headers: { "Cache-Control": "public, max-age=21600" } })).catch(() => {});
        context.waitUntil?.(write);
      }
      return snapshot(entry, kind, now);
    })().catch(() => null).finally(() => running.delete(key.url));
    running.set(key.url, job);
  }
  return job;
}

async function readSegment(context, place, kind, cache, now, deadline, span) {
  let prior = null;
  const job = refreshSegment(context, place, kind, cache, now, saved => { prior = saved; }, span).catch(() => null);
  context.waitUntil?.(job);
  let timer;
  try {
    const limit = new Promise(resolve => { timer = setTimeout(resolve, Math.max(0, deadline - Date.now()), null); });
    return await Promise.race([job, limit]) || prior;
  } finally {
    clearTimeout(timer);
  }
}

export async function pageReadings(context, place, {
  cache, budget = 2200, now = Date.now(), deferSupplements = false, view = { period: 5, month: null },
} = {}) {
  // Cloudflare's named cache isolates private snapshots from public HTTP cache lookups.
  const store = cache ?? globalThis.caches?.open?.("weather-html-v2").catch(() => null);
  const span = climateSpan(now, view);
  const requested = span ? [...segments, "climate"] : segments;
  const station = stationFor(place);
  // When the display provider is down, both the public forecast and hourly
  // rain need the same model run. Only share a validated point in this render.
  let met;
  const page = {
    deferSupplements,
    request: context.request,
    waitUntil: promise => context.waitUntil?.(promise),
    readMet: (point, at, http) => {
      if (point !== place) throw Error("Unexpected forecast point");
      return met ??= readMetLocation(point, at, http);
    },
  };
  const jobs = requested.map(async kind => [kind, await readSegment(page, place, kind, store, now, now + budget, span)]);
  if (station) {
    jobs.push((async () => {
      const fetching = readStationObservation(context, station, now, store).catch(() => null);
      context.waitUntil?.(fetching);
      let timer;
      try {
        const limit = new Promise(resolve => { timer = setTimeout(resolve, Math.max(0, now + budget - Date.now()), null); });
        return ["station", { place: station, observation: await Promise.race([fetching, limit]) }];
      } finally {
        clearTimeout(timer);
      }
    })());
  }
  const readings = Object.fromEntries(await Promise.all(jobs));
  const rain = readings.forecast?.initial?.data?.rain;
  if (deferSupplements && !readings.rain && rain?.source === "MET Norway" && Array.isArray(rain.slots)) {
    readings.rain = { value: compact("rain", rain, now), previous: false };
  }
  return readings;
}
