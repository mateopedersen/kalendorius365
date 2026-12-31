import { hasWeatherRoute, weatherParts, weatherSite } from "../../lib/weather-pages.mjs";

import { weatherPlaces } from "../../lib/weather-places.mjs";
import { pageReadings } from "../../lib/weather-page-readings.mjs";
import { weatherView } from "../../lib/weather-view.mjs";

function unavailable() {
  const html = '<!doctype html><html lang="lt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Orų puslapis laikinai nepasiekiamas</title></head><body><main><h1>Orų puslapis laikinai nepasiekiamas</h1><p>Bandykite dar kartą po kelių minučių arba atverkite <a href="/orai/">orų žinyną</a>.</p></main></body></html>';
  return new Response(html, {
    status: 503, headers: { "Content-Type": "text/html; charset=UTF-8", "Cache-Control": "no-store", "Retry-After": "120" },
  });
}

// ASSETS is requested without search parameters, cookies or visitor headers.
// Keep only decoded static text. Still check the deployment's asset on every
// request and use its current response headers, including preview noindex.
let decoded;
async function shellText(response, origin) {
  const tag = response.headers.get("ETag");
  const reusable = response.status === 200 && /^"[^"]+"$/.test(tag) &&
    !response.headers.has("Set-Cookie") &&
    !/\b(?:private|no-store)\b/i.test(response.headers.get("Cache-Control"));
  if (reusable && decoded?.origin === origin && decoded.tag === tag) {
    response.body?.cancel().catch(() => {});
    return decoded.source;
  }
  const source = await response.text();
  if (reusable) decoded = { origin, tag, source };
  return source;
}

// A temporary Pages asset failure must not take down every locality.
// Retry just the read-only shell request once, never the forecast providers.
async function loadShell(assets, url) {
  const home = new URL("/orai/", url);
  try {
    const first = await assets.fetch(home);
    if (first.status < 500 || first.headers.has("Retry-After")) return first;
    first.body?.cancel().catch(() => {});
  } catch (error) {
    if (error.name === "AbortError") throw error;
  }
  return assets.fetch(home);
}

async function weatherPage(context, includeReadings) {
  const url = new URL(context.request.url);
  if (url.pathname === "/orai/sitemap.xml") {
    return new Response(null, { status: 301, headers: { Location: "/sitemap-orai.xml" } });
  }
  const route = url.pathname.slice("/orai/".length).replace(/\/$/, "");
  if (!hasWeatherRoute(route)) return context.next();
  if (!url.pathname.endsWith("/")) {
    return new Response(null, { status: 308, headers: { Location: url.pathname + "/" + url.search } });
  }
  try {
    const shell = await loadShell(context.env.ASSETS, url);
    if (!shell.ok) return unavailable();
    const place = weatherPlaces.get(route);
    const now = new Date();
    const view = weatherView(url.searchParams, now);
    const [source, readings] = await Promise.all([shellText(shell, url.origin),
      place && includeReadings ? pageReadings(context, place, { view, now: +now, deferSupplements: true })
        .catch(() => ({})) : {}]);
    const parts = weatherParts(source, route, readings, +now, view, true);
    const forecast = readings.forecast?.initial;
    const road = readings.road?.initial;
    if (place && (forecast || road)) {
      const data = JSON.stringify({ slug: place.slug, forecast, road }).replaceAll("<", "\\u003c");
      parts.splice(-1, 0, '<script type="application/json" id="wx-public-readings">' + data + '</script>');
    }
    const contains = text => parts.some(part => typeof part === "string" && part.includes(text));
    if (!contains(`<link rel="canonical" href="${weatherSite}${url.pathname}">`)) return unavailable();
    const headers = new Headers(shell.headers);
    for (const name of ["content-length", "content-encoding", "etag", "last-modified"]) headers.delete(name);
    headers.set("Content-Type", "text/html; charset=UTF-8");
    headers.set("Cache-Control", "public, no-cache, max-age=0, must-revalidate");
    if (contains('<meta name="robots" content="noindex')) headers.set("X-Robots-Tag", "noindex");
    return new Response(includeReadings ? new Blob(parts) : null, { headers });
  } catch (error) {
    console.error("Weather page rendering failed", error);
    return unavailable();
  }
}

export function onRequestGet(context) {
  return weatherPage(context, true);
}

export async function onRequestHead(context) {
  const result = await weatherPage(context, false);
  return result.body ? new Response(null, { status: result.status, headers: result.headers }) : result;
}
