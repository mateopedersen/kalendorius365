import test from "node:test";
import assert from "node:assert/strict";
import { onRequestGet } from "../functions/api/weather.js";
const request = (city) => ({
  request: new Request("https://kalendorius365.lt/api/weather?city=" + city),
});
test("weather rejects unapproved upstream destinations", async () => {
  const r = await onRequestGet(request("https://other.invalid"));
  assert.equal(r.status, 400);
});
test("weather source attribution, partial failure and cache contract", async () => {
  const original = globalThis.fetch;
  try {
    const urls = [];
    globalThis.fetch = async (url) => {
      urls.push(url);
      return url.includes("/stations/")
        ? Response.json({
            observations: [
              { airTemperature: 5, observationTimeUtc: "2027-01-01 12:00:00" },
            ],
          })
        : new Response("", { status: 503 });
    };
    const r = await onRequestGet(request("vilnius"));
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "public, max-age=1200");
    const json = await r.json();
    assert.equal(json.observation.observations[0].airTemperature, 5);
    assert.equal(json.forecast, null);
    assert.equal(json.license, "CC BY-SA 4.0");
    assert.equal(json.source, "LHMT / Meteo LT");
    assert(urls.every((u) => u.startsWith("https://api.meteo.lt/v1/")));
  } finally {
    globalThis.fetch = original;
  }
});
test("weather total failure returns unavailable, never invented data", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => {
      throw Error("offline");
    };
    const r = await onRequestGet(request("kaunas"));
    assert.equal(r.status, 503);
    const json = await r.json();
    assert(!("temperature" in json));
    assert.equal(r.headers.get("cache-control"), "no-store");
  } finally {
    globalThis.fetch = original;
  }
});
test("a quick forecast is served before a stalled observation", async () => {
  const original = globalThis.fetch;
  let cancelled = false;
  try {
    globalThis.fetch = async (url, { signal }) =>
      url.includes("/stations/")
        ? new Promise((_, reject) => signal.addEventListener("abort", () => {
            cancelled = true;
            reject(signal.reason);
          }, { once: true }))
        : Response.json({ forecastTimestamps: [{ airTemperature: 0, forecastTimeUtc: "2026-11-20 12:00:00" }] });
    const response = await onRequestGet(request("kaunas"));
    const data = await response.json();
    assert.equal(data.observation, null);
    assert.equal(data.forecast.forecastTimestamps[0].airTemperature, 0);
    assert.equal(data.partial, true);
    assert.equal(response.headers.get("cache-control"), "public, max-age=60");
    assert.equal(cancelled, true);
  } finally {
    globalThis.fetch = original;
  }
});
test("an outage of both cache and provider returns a non-cacheable error", async t => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("offline"); });
  const originalCaches = globalThis.caches;
  globalThis.caches = {
    default: { match: async () => { throw Error("cache unavailable"); } },
  };
  try {
    const r = await onRequestGet(request("vilnius"));
    assert.equal(r.status, 503);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  } finally {
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});

test("failed cache reads and writes cannot discard a healthy Meteo LT response", async t => {
  const original = globalThis.caches;
  t.after(() => { if (original) globalThis.caches = original; else delete globalThis.caches; });
  const failed = async () => { throw Error("cache unavailable"); };
  globalThis.caches = {default: {match: failed, put: failed}};
  t.mock.method(globalThis, "fetch", async () => Response.json({
    forecastTimestamps: [{airTemperature: 0, forecastTimeUtc: "2026-12-29 11:00:00"}],
  }));
  const result = await onRequestGet(request("jonava"));
  assert.equal(result.status, 200);
  assert.equal((await result.json()).forecast.forecastTimestamps[0].airTemperature, 0);
});

test("only a recent matching LHMT record bridges a brief outage and retains its original timestamp", async t => {
  const original = globalThis.caches;
  t.after(() => { if (original) globalThis.caches = original; else delete globalThis.caches; });
  const store = new Map();
  globalThis.caches = {default: {
    async match(k) { return store.get(k.url)?.clone(); },
    async put(k,v) { store.set(k.url, v); },
  }};
  const now = Date.parse("2026-12-29T11:02Z");
  t.mock.timers.enable({apis:["Date"],now});
  let live = true;
  t.mock.method(globalThis, "fetch", async (u) => {
    if (!live) return new Response(null, {status:503});
    if (u.includes("stations/")) return Response.json({
      station:{code:"vilniaus-ams"},
      observations:[{airTemperature:0, observationTimeUtc:"2026-12-29 11:00:00"}],
    });
    return Response.json({
      place: {code:"vilnius",countryCode:"LT",name:"Vilnius"},
      forecastTimestamps:[{airTemperature:-1,forecastTimeUtc:"2026-12-29 11:00:00"}],
    });
  });
  const first = await (await onRequestGet(request("vilnius"))).json();
  live = false;
  t.mock.timers.tick(60000);
  const fresh = await onRequestGet(request("vilnius"));
  assert.equal(fresh.headers.get("Cache-Control"),"public, max-age=1140");
  assert.equal(fresh.headers.has("X-LHMT-Fresh-Until"),false);
  assert.equal(fresh.headers.get("content-type"), "application/json");
  assert.deepEqual(await fresh.json(), first);
  t.mock.timers.tick(20*60000);
  const stale = await onRequestGet(request("vilnius"));
  assert.equal(stale.headers.get("Cache-Control"),"no-store");
  const data = await stale.json();
  assert.equal(data.stale,true);
  assert.equal(data.fetchedAt, first.fetchedAt);
  assert.equal(data.observation.observations[0].airTemperature,0);
  assert.equal((await onRequestGet(request("kaunas"))).status,503);
  t.mock.timers.tick(39*60000);
  assert.equal((await onRequestGet(request("vilnius"))).status,503);
});

test("a 200 response from another city or an empty provider payload is never shown or cached", async t => {
  t.mock.method(globalThis, "fetch", async url => Response.json(url.includes("/stations/")
    ? {station:{code:"vilniaus-ams"}, observations:[]}
    : {place:{code:"kaunas", name:"Kaunas", countryCode:"LT"},
       forecastTimestamps:[{airTemperature:1,forecastTimeUtc:"2026-12-29 11:00:00"}]}));
  const r = await onRequestGet(request("vilnius"));
  assert.equal(r.status,503);
  assert.equal(r.headers.get("Retry-After"), "60");
  assert.equal(r.headers.get("Cache-Control"), "no-store");
});
