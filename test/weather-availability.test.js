import assert from "node:assert/strict";
import test from "node:test";
import { onRequestGet, pageForecast } from "../functions/api/oru-prognoze.js";
import { onRequestGet as roadRequest } from "../functions/api/keliu-orai.js";
import { weatherPlaces } from "../lib/weather-places.mjs";
import { airCell } from "../lib/air-conditions.mjs";
import { getDisplayForecast } from "../lib/weather-display-forecast.mjs";
import { weatherDate } from "../lib/weather-forecast.mjs";
import { pageReadings } from "../lib/weather-page-readings.mjs";

const hour = 3600000;
const at = Date.parse("2026-12-14T12:05:00Z");
const key = "gilvyciu-14886";
const point = weatherPlaces.get(key);
const request = (part = "forecast", slug = key) => onRequestGet({
  request: new Request("https://kalendorius365.lt/api/oru-prognoze?vieta=" + slug + "&dalis=" + part),
});

function met(time, rain = true) {
  const start = Math.floor(time / hour) * hour;
  return Response.json({
    geometry: {coordinates: [point.longitude, point.latitude]},
    properties: {
      meta: {updated_at: new Date(start).toISOString()},
      timeseries: Array.from({length: 7}, (_, index) => ({
        time: new Date(start + index * hour).toISOString(),
        data: {
          instant: {details: {air_temperature: index + 1}},
          next_1_hours: { details: rain ? {precipitation_amount: index / 10} : {} },
        },
      })),
    },
  }, {headers: {expires: new Date(time + 120000).toUTCString()}});
}

function service(t, now = at) {
  t.mock.timers.enable({apis: ["Date"], now});
  const store = new Map(), saved = globalThis.caches;
  t.after(() => { if (saved) globalThis.caches = saved; else delete globalThis.caches; });
  globalThis.caches = {default: {
    async match(k) { return store.get(k.url)?.clone(); },
    async put(k, v) { store.set(k.url, v.clone()); },
  }};
  const state = {store, calls: 0, handler: () => met(now)};
  t.mock.method(globalThis, "fetch", async () => { state.calls++; return state.handler(); });
  return state;
}

test("edge station data keeps the original expiry and is filtered per location", async t => {
  const app = service(t);
  const testStation = (name, place) => ({
    id: name, irenginys: name, lat: place.latitude, lng: place.longitude,
    surinkimo_data_unix: at / 1000, oro_temperatura: 3,
  });
  const vilnius = weatherPlaces.get("vilnius"), kaunas = weatherPlaces.get("kaunas");
  const stations = [testStation("A", vilnius), testStation("B", kaunas)];
  app.store.set("https://kalendorius365.lt/api/keliu-orai?vidinis=stotys-v1",
    Response.json(stations, { headers: {"X-Road-Stations-Until": String(at + 1000)} }));
  const get = async place => (await (await roadRequest({
    request: new Request("https://kalendorius365.lt/api/keliu-orai?vieta=" + place.slug),
  })).json()).stations.map(row => row.name);
  assert.deepEqual(await get(vilnius), ["A"]);
  app.store.clear();
  assert.deepEqual(await get(kaunas), ["B"]);
  assert.equal(app.calls, 0);
  t.mock.timers.tick(1100);
  app.handler = () => Response.json([testStation("C", kaunas)]);
  assert.deepEqual(await get(kaunas), ["C"]);
  assert.equal(app.calls, 1);
  app.handler = () => new Response(null, {status: 503});
  t.mock.timers.tick(301000);
  const roadAt = slug => roadRequest({request: new Request("https://kalendorius365.lt/api/keliu-orai?vieta=" + slug)});
  const retained = await roadAt("kaunas");
  assert.equal(retained.headers.get("cache-control"), "no-store");
  const prior = await retained.json();
  assert.equal(prior.stale, true);
  assert.equal(prior.stations[0].stale, true);
  assert.equal(prior.stations[0].name, "C");
  assert.equal((await roadAt("vilnius")).status, 503);
  t.mock.timers.tick(600000);
  assert.equal((await roadAt("kaunas")).status, 503);
});

test("one validated model run supplies both fallback forecast and rain during one HTML render", async t => {
  const app = service(t);
  let runs = 0;
  globalThis.fetch = async input => {
    if (new URL(input).hostname !== "api.met.no") return new Response(null, {status: 503});
    runs++;
    return met(at);
  };
  const writes = [];
  const context = {request: new Request("https://kalendorius365.lt/orai/" + key + "/"),
    waitUntil: task => writes.push(task)};
  const readings = await pageReadings(context, point, {now: at});
  await Promise.all(writes);
  assert.equal(runs, 1);
  assert.equal(readings.forecast.value.source, "MET Norway");
  assert.equal(readings.forecast.initial.data.source, "MET Norway");
  assert.equal(readings.forecast.initial.data.days[0].hours[0].temp, 1);
  assert.equal(readings.forecast.initial.data.rain.slots[1].mm, 0.1);
  assert.equal(readings.forecast.initial.expires, at + 120000);
  assert.equal(readings.rain.value.slots[1].mm, 0.1);
  assert.equal(app.store.size, 2);
});

test("a single gateway retry recovers a point but explicit backoff is respected", async t => {
  const app = service(t);
  app.handler = () => app.calls === 1 ? new Response(null, {status: 502}) : met(at);
  assert.equal((await request()).status, 200);
  assert.equal(app.calls, 2);
  app.handler = () => new Response(null, {status: 502, headers: {"Retry-After": "300"}});
  assert.equal((await request("forecast", "dalgu-12980")).status, 503);
  assert.equal(app.calls, 3);
  app.handler = () => new Response(null, {status: 429});
  assert.equal((await request("forecast", "dalgu-12980")).status, 503);
  assert.equal(app.calls, 4);
});

test("a brief MET failure retries only the same point with the compact feed and the original deadline", async t => {
  service(t);
  const calls = [];
  globalThis.fetch = async (input, options) => {
    calls.push({ url: new URL(input), signal: options.signal });
    return calls.length === 1 ? new Response(null, {status: 500}) : met(at);
  };
  const result = await request();
  assert.equal(result.status, 200);
  assert.equal((await result.json()).source, "MET Norway");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url.pathname, "/weatherapi/locationforecast/2.0/complete");
  assert.equal(calls[1].url.href, calls[0].url.href.replace("/complete?", "/compact?"));
  assert.equal(calls[0].signal, calls[1].signal);
});

test("a delayed MET gateway failure can still use the same point before the deadline", async t => {
  const app = service(t);
  const place = weatherPlaces.get("kurkliskiu-18811");
  const calls = [];
  globalThis.fetch = async (input, { signal }) => {
    calls.push({ url: new URL(input), signal });
    if (calls.length === 1) {
      t.mock.timers.tick(3200);
      return new Response(null, { status: 504 });
    }
    const data = await met(at).json();
    data.geometry.coordinates = [place.longitude, place.latitude];
    return Response.json(data);
  };
  const result = await request("forecast", place.slug);
  assert.equal(result.status, 200);
  assert.equal((await result.json()).source, "MET Norway");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url.href, calls[0].url.href.replace("/complete?", "/compact?"));
  assert.equal(calls[1].signal, calls[0].signal);
  assert.equal(app.store.size, 1);
});

test("a slow MET failure near the deadline leaves no time for a second request", async t => {
  const app = service(t);
  app.handler = () => {
    t.mock.timers.tick(6100);
    return new Response(null, { status: 504 });
  };
  assert.equal((await request()).status, 503);
  assert.equal(app.calls, 1);
});

function camsAir(url, grid = airCell(point)) {
  return Response.json({Probes: url.searchParams.get("query_layers").split(",").map(Name => ({
    Name, "Grid point latitude": grid.latitude, "Grid point longitude": grid.longitude,
    Value: {Data: 12.5, Unit: "µg/m3"},
  }))});
}

test("a delayed CAMS gateway failure retries only the same cell and hour without pollen", async t => {
  service(t);
  const calls = [];
  globalThis.fetch = async (input, {signal}) => {
    const url = new URL(input);
    calls.push({url, signal});
    if (calls.length === 1) {
      t.mock.timers.tick(3200);
      return new Response(null, {status: 502});
    }
    return camsAir(url);
  };
  const result = await request("aplinka");
  assert.equal(result.status, 200);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].signal, calls[0].signal);
  const expected = new URL(calls[0].url);
  for (const name of ["layers", "query_layers"]) {
    const layers = expected.searchParams.get(name).split(",");
    assert.equal(layers.length, 11);
    expected.searchParams.set(name, layers.filter(layer => !layer.includes("_pol_")).join(","));
  }
  assert.equal(calls[1].url.href, expected.href);
  const data = await result.json();
  assert.equal(data.cacheSeconds, 300);
  assert.deepEqual(data.pollen, []);
  assert.deepEqual(data.air[0].values, {pm25: 12.5, pm10: 12.5, no2: 12.5, o3: 12.5, so2: 12.5});
  assert.equal(data.air[0].time, Math.floor(at / hour) * hour);
});

test("a stalled CAMS connection releases its slot and retains the outer deadline", async t => {
  service(t);
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (run, delay, ...args) =>
    schedule(run, delay === 12500 ? 5 : delay, ...args));
  const calls = [];
  globalThis.fetch = async (input, {signal}) => {
    calls.push(signal);
    if (calls.length === 1) return new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason), {once: true}));
    return camsAir(new URL(input));
  };
  assert.equal((await request("aplinka")).status, 200);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].aborted, true);
  assert.equal(calls[1].aborted, false);
});

test("a CAMS fallback must reject a neighbouring cell and cannot mask a second failure", async t => {
  const app = service(t);
  globalThis.fetch = async input => {
    app.calls++;
    if (app.calls === 2) return camsAir(new URL(input), airCell(weatherPlaces.get("vilnius")));
    return new Response(null, {status: 504});
  };
  for (let attempt = 1; attempt <= 2; attempt++) {
    const result = await request("aplinka");
    assert.equal(result.status, 503);
    assert.equal(result.headers.get("retry-after"), "60");
    assert.equal(app.calls, attempt * 2);
    assert.equal(app.store.size, 0);
  }
});

test("CAMS respects maintenance, rate limits, explicit backoff and the remaining budget", async t => {
  const app = service(t);
  for (const init of [{status: 429}, {status: 503}, {status: 502, headers: {"Retry-After": "60"}}]) {
    app.handler = () => new Response(null, init);
    assert.equal((await request("aplinka")).status, 503);
  }
  assert.equal(app.calls, 3);
  app.handler = () => {
    t.mock.timers.tick(14000);
    return new Response(null, { status: 502 });
  };
  assert.equal((await request("aplinka")).status, 503);
  assert.equal(app.calls, 4);
});

test("the compact fallback cannot serve a neighbour or extend a provider outage", async t => {
  const app = service(t);
  app.handler = () => app.calls === 1 ? new Response(null, {status: 502}) : met(at);
  assert.equal((await request("forecast", "dalgu-12980")).status, 503);
  assert.equal(app.calls, 2);
  app.handler = () => new Response(null, {status: 500, headers: {"Retry-After": "60"}});
  assert.equal((await request()).status, 503);
  assert.equal(app.calls, 3);
  app.handler = () => new Response(null, {status: 503});
  assert.equal((await request()).status, 503);
  assert.equal(app.calls, 4);
});

test("rain alone can recover the current hour of a combined public forecast for the same point", async t => {
  const app = service(t);
  assert.equal((await request()).status, 200);
  app.handler = () => new Response(null, {status: 503});
  t.mock.timers.tick(3 * 60000);
  const result = await request("krituliai");
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "no-store");
  const data = await result.json();
  assert.equal(data.source, "MET Norway");
  assert.equal(data.slots[1].mm, 0.1);
  assert.equal(data.stale, true);
  assert.equal(data.days, undefined);
  assert.equal((await request("krituliai", "dalgu-12980")).status, 503);
  t.mock.timers.tick(2 * hour);
  assert.equal((await request("krituliai")).status, 503);
});

test("temperature and hourly rain come from one public fetch, with separate internal retention", async t => {
  const app = service(t);
  const result = await request();
  assert.equal(result.status, 200);
  const data = await result.json();
  assert.equal(data.rain.source, "MET Norway");
  assert.equal(data.rain.slots[1].mm, 0.1);
  assert.equal(data.days[0].hours[1].precip, 0.1);
  assert.equal(result.headers.get("cache-control"), "public, max-age=120");
  t.mock.timers.tick(45000);
  const second = await request();
  assert.equal(second.headers.get("cache-control"), "public, max-age=75");
  assert.equal(second.headers.get("X-Weather-Fresh-Until"), null);
  assert.equal(app.calls, 1);
  assert.equal(app.store.size, 1);
  assert.deepEqual(await second.json(), data);
});

test("HTML and public forecast share the same readings without extending freshness", async t => {
  const app = service(t);
  const input = { request: new Request("https://kalendorius365.lt/api/oru-prognoze?vieta=" + key) };
  const fresh = await pageForecast(input);
  assert.equal(fresh.seconds, 120);
  const publicResponse = await onRequestGet(input);
  assert.equal(publicResponse.headers.get("content-type"), "application/json");
  assert.equal(publicResponse.headers.get("x-weather-saved-at"), null);
  const data = await publicResponse.json();
  assert.deepEqual(data, JSON.parse(JSON.stringify(fresh.payload)));
  t.mock.timers.tick(45_000);
  const cached = await pageForecast(input);
  assert.deepEqual(cached, {payload: data, seconds: 75});
  assert.equal(app.calls, 1);
  t.mock.timers.tick(76_000);
  app.handler = () => new Response(null, {status: 503, headers: {"Retry-After": "120"}});
  const stale = await pageForecast(input);
  assert.equal(stale.payload.stale, true);
  assert.equal(stale.seconds, 0);
  assert.equal(await pageForecast({request: new Request(input.request.url + "-missing")}), null);
  t.mock.timers.tick(2 * hour);
  assert.equal(await pageForecast(input), null);
});

test("an incomplete provider response never invents a rain field", async t => {
  const app = service(t);
  app.handler = () => met(at, false);
  const response = await request();
  assert.equal(response.status, 200);
  assert.equal((await response.json()).rain, undefined);
});

test("during an outage use only a saved forecast covering the same hour, station and day", async t => {
  const app = service(t);
  const original = await (await request()).json();
  assert.equal((await request("krituliai")).status, 200);
  app.handler = () => new Response(null, {status: 503});
  t.mock.timers.tick(3 * 60000);
  const result = await request();
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "no-store");
  const saved = await result.json();
  assert.equal(saved.stale, true);
  assert.equal(saved.fetchedAt, original.fetchedAt);
  assert.deepEqual(saved.days, original.days);
  assert.equal((await (await request("krituliai")).json()).stale, true);
  assert.equal((await request("forecast", "dalgu-12980")).status, 503);
  assert.equal((await request("forecast", "made-up-location")).status, 404);
  t.mock.timers.tick(2 * hour);
  assert.equal((await request()).status, 503);
});

test("a Vilnius midnight changes the daily key even when the model would allow longer caching", async t => {
  const app = service(t, Date.parse("2026-12-14T21:59:40Z"));
  const response = await request();
  assert.equal(response.headers.get("cache-control"), "public, max-age=19");
  t.mock.timers.tick(21000);
  app.handler = () => new Response(null, {status: 503});
  assert.equal((await request()).status, 503);
  assert.equal(app.calls, 2);
});

test("air quality may fall back within a single CAMS hour, never into the next hour", async t => {
  const app = service(t);
  const grid = x => (Math.floor(x * 10) + 0.5) / 10;
  app.handler = () => Response.json({Probes: [{
    Name: "composition_europe_pm10_forecast_surface",
    "Grid point latitude": grid(point.latitude), "Grid point longitude": grid(point.longitude),
    Value: {Data: 12.5, Unit: "µg/m3"},
  }]});
  const air = await request("aplinka");
  assert.equal(air.status, 200);
  const sameCell = [...weatherPlaces.values()].find(other => other !== point &&
    grid(other.latitude) === grid(point.latitude) && grid(other.longitude) === grid(point.longitude));
  assert.ok(sameCell);
  const other = await request("aplinka", sameCell.slug);
  assert.deepEqual(await other.json(), await air.json());
  assert.equal(app.calls, 1);
  t.mock.timers.tick(6 * 60000);
  app.handler = () => new Response(null, {status: 503});
  assert.equal((await (await request("aplinka")).json()).stale, true);
  assert.equal((await request("aplinka", "vilnius")).status, 503);
  t.mock.timers.tick(hour);
  assert.equal((await request("aplinka")).status, 503);
});

test("the public endpoint cannot recover private or out-of-window weather from an invalid backup", async t => {
  const app = service(t);
  await request();
  const id = [...app.store.keys()][0];
  app.handler = () => { throw Error("unavailable"); };
  t.mock.timers.tick(3 * 60000);
  for (const [source,stamp] of [["Visual Crossing Weather", at], ["MET Norway", at - 4 * hour]]) {
    const cached = app.store.get(id);
    const hours = [{datetimeEpoch: Math.floor(stamp / hour) * 3600, temp: 2}];
    app.store.set(id, Response.json({source,days:[{datetime: "2026-12-14",hours}]},{headers:cached.headers}));
    assert.equal((await request()).status, 503);
  }
});

test("the server's compact forecast keeps every daily result and the exact local eight-hour window", async () => {
  const days=Array.from({length: 15}, (_, i)=>({
    datetime: weatherDate(new Date(at), i), source: "fcst",tempmin: 0,tempmax: 10,
    hours: Array.from({length:24},(_,h)=>({datetimeEpoch: (Date.parse(weatherDate(new Date(at),i)+"T00:00Z")/1000)+(h-2)*3600,temp:h})),
  }));
  const http = async () => Response.json({latitude:point.latitude,longitude:point.longitude,timezone:"Europe/Vilnius",days});
  const full = await getDisplayForecast(point,new Date(at),http);
  const compact = await getDisplayForecast(point,new Date(at),http,8*hour);
  assert.deepEqual(compact.days,full.days.map(d=>({...d,hours:d.hours.filter(x=>Math.abs(x.datetimeEpoch*1000-at)<=8*hour)})));
  assert.equal(compact.days.length,15);
});

test("cold HTML renders a forecast without fetching a second model or national road feed", async t => {
  const app = service(t);
  const calls = [];
  t.mock.restoreAll();
  t.mock.method(globalThis, "fetch", async url => {
    calls.push(new URL(url).hostname);
    if (new URL(url).hostname.includes("visualcrossing")) {
      return Response.json({
        latitude: point.latitude, longitude: point.longitude, timezone: "Europe/Vilnius",
        days: [{datetime: weatherDate(new Date(at)), tempmin: 1, tempmax: 2, source: "fcst"}],
      });
    }
    return new Response(null, {status: 503});
  });
  const context = {request: new Request("https://kalendorius365.lt/orai/" + key + "/")};
  const result = await pageReadings(context, point, {now: at, deferSupplements: true});
  assert.equal(result.forecast.value.days[0].tempmax, 2);
  assert.equal(result.forecast.initial, undefined);
  assert.equal(result.road, null);
  assert.equal(result.rain, null);
  assert.ok(calls.length > 0 && calls.every(host => ["weather.visualcrossing.com", "api.meteo.lt"].includes(host)));
  assert.equal(app.store.size, 0);
});

test("supplement cache is isolated by coordinates and reuses only fresh validated public values", async t => {
  const {rememberSupplement} = await import("../lib/weather-page-cache.mjs");
  const app = service(t);
  const entries = new Map(), writes = [];
  const cache = {
    async match(key) { return entries.get(key.url)?.clone(); },
    async put(key, res) { entries.set(key.url, res.clone()); },
  };
  globalThis.caches.open = async name => {
    assert.equal(name, "weather-html-v2");
    return cache;
  };
  app.handler = () => new Response(null, {status: 503});
  const ctx = {request: new Request("https://kalendorius365.lt/orai/" + key + "/"), waitUntil: job => writes.push(job)};
  const rain = {source: "MET Norway", slots: [{time: at, mm: 0.2, symbol: "rain", privateField: 2}]};
  rememberSupplement(ctx, point, "rain", {...rain, source: "Visual Crossing Weather"}, 123);
  rememberSupplement(ctx, point, "rain", {...rain, stale: true}, 123);
  assert.equal(writes.length, 0);
  rememberSupplement(ctx, point, "rain", rain, 2);
  rememberSupplement(ctx, point, "road", {source: "Via Lietuva", stations: []}, 2);
  await Promise.all(writes);
  assert.equal(entries.size, 2);
  const state = (p, date) => pageReadings(ctx, p, {cache, now: date, deferSupplements: true});
  const warm = await state(point, at);
  assert.deepEqual(warm.rain.value.slots, [{time: at, mm: 0.2, symbol: "rain"}]);
  assert.equal(warm.road.initial.expires, at + 2000);
  const other = await state(weatherPlaces.get("dalgu-12980"), at);
  assert.equal(other.rain, null);
  assert.equal(other.road, null);
  const expired = await state(point, at + 3000);
  assert.equal(expired.road.initial, undefined);
  assert.equal(expired.road.previous, true);
});

test("stalled MET headers release the connection and leave time for same-point compact data", async t => {
  service(t);
  const calls = [];
  globalThis.fetch = async (input, { signal }) => {
    calls.push({ url: new URL(input), signal });
    if (calls.length === 1) {
      return new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        t.mock.timers.tick(3700);
      });
    }
    assert.ok(calls[0].signal.aborted);
    assert.ok(!signal.aborted);
    return met(at);
  };
  const result = await request();
  assert.equal(result.status, 200);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url.href, calls[0].url.href.replace("/complete?", "/compact?"));
  assert.equal((await result.json()).source, "MET Norway");
});

test("a matching current city-widget forecast survives provider failure without crossing hours or cities", async t => {
  const {onRequestGet: widget} = await import("../functions/api/weather.js");
  const app = service(t);
  app.handler = () => Response.json({
    place:{code:"vilnius",name:"Vilnius",countryCode:"LT"},
    forecastTimestamps:[{airTemperature:0,forecastTimeUtc:"2026-12-14 12:00:00"}],
  });
  assert.equal((await widget({request:new Request("https://kalendorius365.lt/api/weather?city=vilnius")})).status,200);
  app.handler = () => new Response(null, {status:503});
  const cached = await request("forecast","vilnius");
  assert.equal(cached.status,200);
  assert.equal(cached.headers.get("cache-control"),"no-store");
  const data = await cached.json();
  assert.equal(data.stale,true);
  assert.equal(data.fetchedAt,new Date(at).toISOString());
  assert.equal(data.days[0].hours[0].temp,0);
  assert.equal((await request("forecast","kaunas")).status,503);
  assert.equal((await request("krituliai","vilnius")).status,503);
  t.mock.timers.tick(55*60000);
  assert.equal((await request("forecast","vilnius")).status,503);
});
