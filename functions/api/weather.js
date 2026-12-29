import { lookupCity, freshCity, saveCity, recentCity } from "../../lib/weather-city-cache.mjs";
import { WEATHER_CITY_BY_ID } from "../../shared/weather-cities.js";

export async function onRequestGet(context) {
  const { request } = context;
  const city = new URL(request.url).searchParams.get("city") || "vilnius";
  const place = WEATHER_CITY_BY_ID.get(city);
  if (!place)
    return new Response("Neteisingas miestas", { status: 400 });
  const cache = globalThis.caches?.default;
  const entry = await lookupCity(cache, request.url, place);
  const cached = freshCity(entry, Date.now());
  if (cached) return cached;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  let graceTimer;
  try {
    const readJson = async (url) => {
      const r = await fetch(url, { signal: controller.signal });
      if (!r.ok) throw Error("Upstream unavailable");
      return r.json();
    };
    const sources = [
      ["forecast", `https://api.meteo.lt/v1/places/${city}/forecasts/long-term`],
    ];
    if (place.station)
      sources.push(["observation", `https://api.meteo.lt/v1/stations/${place.station}/observations/latest`]);
    const readings = { observation: null, forecast: null };
    const first = Promise.withResolvers();
    let remaining = sources.length;
    const all = Promise.all(sources.map(async ([kind, url]) => {
      try {
        const reading = await readJson(url);
        const forecast = kind === "forecast";
        if (forecast && reading?.place &&
            (reading.place.code !== city || reading.place.countryCode !== "LT" || reading.place.name !== place.name)) return;
        if (!forecast && reading?.station && reading.station.code !== place.station) return;
        const rows = forecast ? reading?.forecastTimestamps : reading?.observations;
        if (!Array.isArray(rows) || !rows.some(row => Number.isFinite(row?.airTemperature) &&
            typeof row[forecast ? "forecastTimeUtc" : "observationTimeUtc"] === "string")) return;
        readings[kind] = reading;
        first.resolve();
      } catch {
        // A city can still be served from its other source.
      } finally {
        remaining -= 1;
      }
    }));
    await Promise.race([all, first.promise]);
    if (remaining)
      await Promise.race([all, new Promise(resolve => { graceTimer = setTimeout(resolve, 450); })]);
    const { observation, forecast } = readings;
    const partial = remaining > 0;
    if (!observation && !forecast) {
      const recent = await recentCity(entry, place, Date.now());
      if (recent) return Response.json(recent, { headers: {
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
      } });
      return Response.json(
        { error: "Duomenys nepasiekiami" },
        { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "60", "X-Content-Type-Options": "nosniff" } },
      );
    }
    const data = {
      observation, forecast,
      ...(partial ? { partial: true } : {}),
      fetchedAt: new Date().toISOString(),
      source: "LHMT / Meteo LT",
      license: "CC BY-SA 4.0",
    };
    const response = Response.json(data, {
      headers: {
        "Cache-Control": partial ? "public, max-age=60" : "public, max-age=1200",
        "X-Content-Type-Options": "nosniff",
      },
    });
    const writing = saveCity(cache, request.url, place, data, partial ? 60 : 1200);
    if (context.waitUntil) context.waitUntil(writing);
    else await writing;
    return response;
  } catch {
    return Response.json(
      { error: "Duomenys nepasiekiami" },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": "60",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  } finally {
    clearTimeout(timer);
    clearTimeout(graceTimer);
    controller.abort();
  }
}
