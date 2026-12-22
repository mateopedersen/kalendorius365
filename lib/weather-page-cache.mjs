// Private HTML snapshots. The identifier includes both the stable registry key
// and coordinates so moves, namesakes and climate months cannot cross over.
export function pageKey(origin, place, kind, span) {
  const range = kind === "climate" ? "/" + span.start + "/" + span.end : "";
  return new Request(origin + "/__weather-html/v2/" + encodeURIComponent(place.slug) +
    "/" + place.latitude + "/" + place.longitude + range + "/" + kind);
}

// A browser request has already paid for the national station feed or hourly
// model. Reuse its small, validated, same-point result on the next HTML view.
// A miss never costs the HTML request another round of provider fan-out.
export function rememberSupplement(context, place, kind, payload, seconds) {
  if (!context.waitUntil || !globalThis.caches?.open || !(seconds > 0) || payload?.stale) return;
  const road = kind === "road" && payload?.source === "Via Lietuva" && Array.isArray(payload.stations);
  const rain = kind === "rain" && payload?.source === "MET Norway" && Array.isArray(payload.slots);
  if (!road && !rain) return;
  const savedAt = Date.now();
  const ttl = Math.min(seconds, road ? 180 : 300);
  const value = rain ? {
    updatedAt: payload.updatedAt, slots: payload.slots.map(({ time, mm, symbol }) => ({ time, mm, symbol })),
  } : payload;
  const key = pageKey(new URL(context.request.url).origin, place, kind);
  const entry = { savedAt, expires: savedAt + ttl * 1000, value, publicApi: road };
  context.waitUntil((async () => {
    const cache = await caches.open("weather-html-v2");
    await cache.put(key, Response.json(entry, { headers: { "Cache-Control": "public, max-age=" + ttl } }));
  })().catch(() => {}));
}
