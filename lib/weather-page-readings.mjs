// Retain compact, independent last-good readings. A slow road feed must never hide a forecast.
import { onRequestGet as forecastApi } from "../functions/api/oru-prognoze.js";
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
  const range = kind === "climate" ? "/" + span.start + "/" + span.end : "";
  const key = new Request(origin + "/__weather-html/v2/" + encodeURIComponent(place.slug) +
    "/" + place.latitude + "/" + place.longitude + range + "/" + kind);
  const cache = await store;
  const saved = await cache?.match(key).then(r => r?.json()).catch(() => null);
  if (saved?.value && saved.savedAt <= now && saved.savedAt > now - 6 * hour) {
    const sameDay = kind !== "forecast" || weatherDate(new Date(saved.savedAt)) === weatherDate(new Date(now));
    if (saved.expires > now && sameDay) return { value: saved.value, previous: false };
    remember({ value: saved.value, previous: true });
  }
  let job = running.get(key.url);
  if (!job) {
    job = (async () => {
      const at = new Date(now);
      let payload;
      let seconds;
      if (kind === "forecast") {
        payload = await getDisplayForecast(place, at, fetch, hourWindow).catch(() => null);
      } else if (kind === "climate") {
        payload = await getDisplayClimate(place, span.start, span.end, at);
      }
      if (payload) {
        seconds = payload.cacheSeconds;
      } else {
        const api = kind === "road" ? roadApi : forecastApi;
        const res = await api({request: new Request(url), waitUntil: context.waitUntil, readMet: context.readMet});
        if (!res.ok) return null;
        payload = await res.json();
        seconds = Number(res.headers.get("Cache-Control")?.match(/max-age=(\d+)/)?.[1]) || 60;
      }
      const value = compact(kind, payload, now);
      if (payload.stale) return { value, previous: true };
      const maxAge = kind === "climate" ? 21600 : kind === "forecast" ? 1200 : 300;
      const entry = { savedAt: now, expires: now + Math.min(seconds, maxAge) * 1000, value };
      if (cache) {
        const write = cache.put(key, Response.json(entry, { headers: { "Cache-Control": "public, max-age=21600" } })).catch(() => {});
        context.waitUntil?.(write);
      }
      return { value, previous: false };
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
  cache, budget = 2200, now = Date.now(), view = { period: 5, month: null },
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
  return Object.fromEntries(await Promise.all(jobs));
}
