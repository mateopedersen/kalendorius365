import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderWeatherPage, weatherParts } from "../lib/weather-pages.mjs";
import { byMunicipality, municipalities, weatherPlaces } from "../lib/weather-places.mjs";
import { onRequestGet, onRequestHead } from "../functions/orai/[[route]].js";

const home = "https://kalendorius365.lt/orai/";
const metadata = `<title>Orai Lietuvoje</title>
<meta name="description" content="Lietuvos orai">
<meta name="robots" content="noindex, follow">
<meta property="og:title" content="Orai Lietuvoje">
<meta property="og:url" content="${home}">
<meta property="og:image" content="${home}placeholder.webp">
<meta property="og:image:alt" content="Pavyzdys">
<meta property="og:image:width" content="1200">
<meta name="twitter:title" content="Orai Lietuvoje">
<meta name="twitter:image:alt" content="Pavyzdys">
<link rel="canonical" href="${home}">
<script type="application/ld+json">{"@type":"WebPage","url":"${home}"}</script>
<script type="application/ld+json">{"@type":"BreadcrumbList","itemListElement":[]}</script>`;
const source = readFileSync(new URL("../site/orai/index.html", import.meta.url), "utf8").split("\n---\n")[1];
const shell = metadata + '<main><nav class="breadcrumbs"></nav>' + source + "</main>";
const description = html => html.match(/<meta name="description" content="([^"]+)"/)[1];

test("the weather hub keeps both Kaunas ranges usable without links to query variants", () => {
  const hub = source.split("<!--/wx-hub-->")[0];
  assert.doesNotMatch(hub, /href="[^"]*[?&](?:amp;)?(?:dienos|menuo)=/);
  const form = hub.match(/<form [^>]*method="get" action="\/orai\/kaunas\/#oru-prognoze"[^>]*>([\s\S]*?)<\/form>/);
  assert.ok(form);
  const ranges = [...form[1].matchAll(/<button [^>]*type="submit" name="dienos" value="(\d+)"/g)];
  assert.deepEqual(ranges.map(m => m[1]), ["15", "90"]);
});

test("climate normals keep station attribution, local month and distinct temperature and rain units", () => {
  const now = Date.parse("2027-01-31T22:30:00Z");
  const location = renderWeatherPage(shell, "klaipeda", {}, now);
  const panel = location.match(/id="klimato-normos"[\s\S]*?<\/section>/)[0];
  assert.match(panel, /Klaipėdos AMS/);
  assert.match(panel, /Vasaris · vidutinė temperatūra<\/dt><dd>−0,9 °C/);
  assert.match(panel, /Vasaris · krituliai per mėnesį<\/dt><dd>45 mm/);
  assert.match(panel, /<tr class="wx-climate-normals__selected"><th scope="row">Vasaris<\/th>/);
  assert.match(panel, /<th scope="row">Metai<\/th><td>8,2<\/td><td>761<\/td>/);
  assert.match(panel, /meteo\.lt\/klimatas\/lietuvos-klimatas\/klimato-duomenys/);
  const future = renderWeatherPage(shell, "klaipeda", {}, now, {period: 90, month: "2027-03"});
  assert.match(future, /Kovas · krituliai per mėnesį<\/dt><dd>40 mm/);
});

test("weather page copy, social metadata and breadcrumbs describe the same city route", () => {
  const result = renderWeatherPage(shell, "kaunas");
  assert.match(result, /<h1 id="wx-place-title">Orai Kaune<\/h1>/);
  assert.match(result, /Kauno 15 dienų orų prognozė/);
  assert.match(result, /Nemuno salą/);
  assert.match(result, /name="twitter:title" content="Orai Kaune šiandien/);
  assert.match(result, /href="https:\/\/kalendorius365\.lt\/orai\/kaunas\/"\s*>/);
  assert.match(result, /<form method="get" action="#oru-prognoze" class="wx-periods"/);
  assert.match(result, /name="dienos" value="15"/);
  assert.match(result, /name="robots" content="noindex, follow"/);
  assert.match(result, /og:image" content="https:\/\/kalendorius365\.lt\/assets\/visuals\/weather-share\/kaunas-v1\.jpg"/);
  assert.match(result, /twitter:image:alt" content="Orai Kaune\. Kauno pilies bokštas/);
  assert.match(result, /<figure class="wx-local-image"><img src="\/assets\/visuals\/weather-city-kaunas\.webp"/);
  assert.equal([...result.matchAll(/<h1\b/g)].length, 1);
  const schema = [...result.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(match => JSON.parse(match[1]));
  assert.equal(schema[0].url, home + "kaunas/");
  assert.equal(schema[0].about.name, "Kaunas");
  assert.equal(schema[0].primaryImageOfPage.contentUrl, "https://kalendorius365.lt/assets/visuals/weather-city-kaunas.webp");
  assert.equal(schema[1].itemListElement.at(-1).item, schema[0].url);
});

test("shared navigation retains independent city metadata, coordinates and breadcrumbs", async () => {
  const layout = shell.replace("<main>", '<body><header>Vietovės</header><main>');
  const now = Date.parse("2026-12-16T06:00:00Z");
  const render = city => weatherParts(layout, city, {}, now, {}, true);
  const first = render("vilnius");
  const second = render("kaunas");
  const nav = first.find(chunk => chunk instanceof Blob);
  assert.ok(nav && second.includes(nav));
  assert.equal(await nav.text(), '<body><header>Vietovės</header><main>');
  for (const [city, parts] of [["vilnius", first], ["kaunas", second]]) {
    const html = await new Blob(parts).text();
    assert.equal(html, renderWeatherPage(layout, city, {}, now));
    const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map(match => JSON.parse(match[1]));
    assert.equal(schemas[0].url, home + city + "/");
    assert.equal(schemas[0].about.geo.latitude, weatherPlaces.get(city).latitude);
    assert.equal(schemas[1].itemListElement.at(-1).item, schemas[0].url);
    assert.ok(html.includes('<span aria-current="page">' + weatherPlaces.get(city).name + '</span>'));
  }
});

test("the shared shell retains styles without mixing cities, deployments or visitor content", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, {status: 503}));
  const body = async (city, marker, tag, other = {}, origin = home) => {
    const source = shell.replace("<main>", '<style>.city{--name:"žodis"}</style><main>') + marker;
    const response = await onRequestGet({
      request: new Request(origin + city + "/"),
      env: {ASSETS: {fetch: () => new Response(source, {headers: {ETag: tag, ...other}})}},
    });
    assert.equal(response.status, 200);
    const page = await response.text();
    assert.ok(page.includes('<style>.city{--name:"žodis"}</style>'));
    assert.ok(page.includes('rel="canonical" href="' + home + city + '/"'));
    assert.equal(response.headers.get("x-robots-tag"), "noindex");
    return page;
  };
  assert.ok((await body("kaunas", "first", '"r1"')).endsWith("first"));
  assert.ok((await body("vilnius", "first", '"r1"')).endsWith("first"));
  assert.ok((await body("kaunas", "new", '"r2"')).endsWith("new"));
  assert.ok((await body("kaunas", "private", '"r2"', {"Cache-Control":"private"})).endsWith("private"));
  assert.ok((await body("kaunas", "session", '"r2"', {"Set-Cookie":"id=1"})).endsWith("session"));
  assert.ok((await body("kaunas", "weak", 'W/"r2"')).endsWith("weak"));
  assert.ok((await body("vilnius", "new", '"r2"')).endsWith("new"));
  assert.ok((await body("kaunas", "other", '"r2"', {}, "https://preview.invalid/orai/")).endsWith("other"));
});

test("weather HTTP routes preserve the canonical URL, preview robots and temporary error status", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, {status: 503}));
  const context = (path, asset) => ({
    request: new Request(home + path),
    env: { ASSETS: { fetch: asset } },
    next: () => new Response("Not found", { status: 404 }),
  });
  const neverFetch = () => assert.fail("An unknown URL or slash redirect should not load the template");
  const missing = await onRequestGet(context("nezinoma-vietove/", neverFetch));
  assert.equal(missing.status, 404);
  const redirect = await onRequestGet(context("kaunas?dienos=15", neverFetch));
  assert.equal(redirect.status, 308);
  assert.equal(new URL(redirect.headers.get("location"), home).href, home + "kaunas/?dienos=15");

  const asset = () => new Response(shell, { headers: { ETag: "old", "Content-Length": "1" } });
  const page = await onRequestGet(context("kaunas/?dienos=15", asset));
  const head = await onRequestHead(context("kaunas/", asset));
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("x-robots-tag"), "noindex");
  assert.equal(page.headers.get("etag"), null);
  assert.equal(head.headers.get("content-length"), null);
  assert.equal(await head.text(), "");
  assert.match(await page.text(), /rel="canonical" href="https:\/\/kalendorius365\.lt\/orai\/kaunas\/"/);

  const map = await onRequestHead(context("sitemap.xml", neverFetch));
  assert.equal(map.status, 301);
  assert.equal(map.headers.get("location"), "/sitemap-orai.xml");
  for (const failure of [() => new Response(null, { status: 503 }), () => { throw new Error("connection lost"); }]) {
    let attempts = 0;
    const recovered = await onRequestHead(context("kaunas/", () => ++attempts === 1 ? failure() : asset()));
    assert.equal(recovered.status, 200);
    assert.equal(attempts, 2);
  }
  for (const [status, headers, limit] of [[503, {}, 2], [503, {"Retry-After":"60"}, 1], [404, {}, 1]]) {
    let attempts = 0;
    const failed = await onRequestHead(context("kaunas/", () => {
      attempts++;
      return new Response(null, { status, headers });
    }));
    assert.equal(failed.status, 503);
    assert.equal(attempts, limit);
  }
  const temporary = await onRequestGet(context("kaunas/", () => new Response(null, { status: 404 })));
  assert.equal(temporary.status, 503);
  assert.equal(temporary.headers.get("cache-control"), "no-store");
  assert.match(await temporary.text(), /Orų puslapis laikinai nepasiekiamas/);
});

test("same-name villages in the same district get a location-specific description", () => {
  const first = renderWeatherPage(shell, "adomaiciu-10032");
  const second = renderWeatherPage(shell, "adomaiciu-10033");
  for (const html of [first, second]) {
    assert.match(html, /Adomaičių kaime/);
    assert.match(html, /Vilniaus rajono savivaldybė/);
    assert.match(html, /kaimynystėje yra/);
  }
  assert.notEqual(description(first), description(second));
});

test("municipalities link to their places, and unrecognized weather routes are absent", () => {
  const result = renderWeatherPage(shell, "savivaldybes/kauno-m");
  assert.match(result, /Kauno miesto savivaldybėje/);
  assert.match(result, /href="\/orai\/kaunas\/">Kaunas/);
  const districts = renderWeatherPage(shell, "savivaldybes");
  assert.match(districts, /Orai pagal Lietuvos savivaldybes/);
  assert.match(districts, /id="kauno"/);
  assert.match(districts, /href="\/orai\/miestai\/"/);
  const cities = renderWeatherPage(shell, "miestai");
  assert.match(cities, /Lietuvos miestų orai/);
  assert.match(cities, /href="\/orai\/kaunas\/"/);
  assert.doesNotMatch(cities, /wx-place-template|data-weather-hub/);
  assert.equal(renderWeatherPage(shell, "sakiniu-nera"), null);
});

test("the municipality directory links every registered locality in HTML", () => {
  const directory = renderWeatherPage(shell, "savivaldybes");
  const reached = new Set();
  for (const [district, municipality] of municipalities) {
    assert.ok(directory.includes(`href="/orai/${municipality.slug}/"`), municipality.slug);
    reached.add(municipality.slug);
    const page = renderWeatherPage(shell, municipality.slug);
    const links = new Set([...page.matchAll(/href="\/orai\/([^"?#]+)\/"/g)].map(([, slug]) => slug));
    for (const place of byMunicipality.get(district)) {
      assert.ok(links.has(place.slug), place.slug);
      reached.add(place.slug);
    }
  }
  assert.equal(reached.size, weatherPlaces.size);
});

test("city and village pages provide weekend, nearby and coordinate-specific links", () => {
  const city = renderWeatherPage(shell, "kaunas");
  assert.match(city, /id="wx-weekend-title">Savaitgalio orai Kaune/);
  assert.match(city, /id="wx-weekend-summary"[^>]*>Planuojate savaitgalį Kaune\?/);
  assert.match(description(city), /savaitgalį/);
  assert.match(city, /href="#savaitgalio-orai"/);
  assert.match(city, /href="\/saule\/kaunas\/"/);
  assert.match(city, /aria-labelledby="wx-directory-title"[\s\S]*?aria-label="Artimiausių vietovių prognozės"><a href="\/orai\//);
  assert.match(city, /href="https:\/\/www\.meteo\.lt\/prognozes\/pavojingi-reiskiniai\/"/);

  const village = renderWeatherPage(shell, "zalgirio-31593");
  assert.match(village, /id="wx-weekend-summary"[^>]*>Planuojate savaitgalį Žalgirio kaime\?/);
  for (const page of [city, village]) {
    assert.match(page, /href="https:\/\/www\.openstreetmap\.org\/\?mlat=[0-9.]+&amp;mlon=[0-9.]+#map=13\//);
    assert.doesNotMatch(page, /href="[^"]*\?dienos=/);
    assert.match(page, /name="dienos" value="90" class="wx-action/);
    assert.deepEqual([...page.matchAll(/data-days="(\d+)"/g)].map(m => Number(m[1])), [1,3,5,7,10,15,30,45,90]);
  }
  const mapLink = page => page.match(/href="(https:\/\/www\.openstreetmap\.org[^"]+)"/)[1];
  assert.notEqual(mapLink(city), mapLink(village));
});

test("local guides link to one methodology instead of repeating the same explanations", () => {
  for (const route of ["panevezys", "zalgirio-31593", "savivaldybes/kauno-m"]) {
    const page = renderWeatherPage(shell, route);
    assert.match(page, /id="prognozes-ir-rodmenys"[^>]*><a href="\/oru-saltiniai\/#metodika"/);
    assert.doesNotMatch(page, /Kaip planuoti iki 90 dienų į priekį/);
    assert.ok(page.includes('href="#oro-kokybe"') && page.includes('id="oro-kokybe"'));
  }
});

test("initial HTML exposes dated local readings and usable daily values with JavaScript disabled", () => {
  const now = Date.parse("2026-11-21T16:10:00Z");
  const at = Math.floor(now / 3600000) * 3600000;
  const readings = {
    forecast: {previous: true, value: {
      current: {temp: 3, feelslike: -1, icon: "cloudy", source: "obs", datetimeEpoch: at / 1000},
      source: "Visual Crossing Weather", fetchedAt: new Date(now).toISOString(),
      days: [{datetime: "2026-11-21", tempmin: 1, tempmax: 5, sunrise: "08:00", sunset: "16:00"}],
    }},
    rain: {previous: false, value: {updatedAt: new Date(at).toISOString(), slots: [{time: at, mm: 0.2, symbol: "snow"}]}},
    road: {previous: false, value: {stations: [{name: "A & B", surface: "Šlapia", distance: 4.5, measured: at / 1000}]}},
  };
  const page = renderWeatherPage(shell, "kaunas", readings, now);
  assert.match(page, /id="wx-live-reading"[^>]*data-initial="\d+"[^>]*>3 °C/);
  assert.match(page, /Ankstesni duomenys · Rodmenys 2026-11-21 18:00/);
  assert.match(page, /data-light="night"/);
  assert.match(page, /<time datetime="2026-11-21">[^<]+<\/time>/);
  assert.match(page, /<dt>Aukščiausia<\/dt><dd>5 °C<\/dd>/);
  assert.match(page, /<dt>Žemiausia<\/dt><dd>1 °C<\/dd>/);
  assert.match(page, /id="wx-rain-summary"[^>]*>Sniegas 18:00–19:00/);
  assert.match(page, /id="wx-road-status"[^>]*>Šlapia · A &amp; B · 4,5 km nuo vietovės · Matuota 2026-11-21 18:00/);
  assert.doesNotMatch(page, /Įkeliama valandinė kritulių prognozė|Ieškoma artimiausių stotelių/);
});

test("an all-provider outage still gives a dated astronomical result for the exact registered point", () => {
  const now = Date.parse("2026-06-03T21:05:00Z");
  const solar = page => page.match(/id="wx-calculated-sun"[\s\S]*?<\/article>/)?.[0];
  const kaunas = renderWeatherPage(shell, "kaunas", {}, now);
  const variants = ["vilnius", "savivaldybes/kauno-r", "zalgirio-31593"].map(route => renderWeatherPage(shell, route, {}, now));
  for (const page of [kaunas, ...variants]) {
    assert.doesNotMatch(page, /Įkeliama…|Įkeliama savaitgalio prognozė|Įkeliami orų rodikliai|Ieškoma artimiausių stotelių/);
    assert.match(solar(page), /data-date="2026-06-04"/);
    assert.match(solar(page), /Saulėtekis<\/dt><dd>\d{2}:\d{2}/);
    assert.match(solar(page), /Saulėlydis<\/dt><dd>\d{2}:\d{2}/);
    assert.match(page, /Dabartinės temperatūros nėra/);
    assert.match(page, /https:\/\/airindex.eea.europa.eu\/AQI\//);
    assert.match(page, /https:\/\/pasyfo.eu\/ziedadulkiu-prognozes/);
  }
  assert.notEqual(solar(kaunas), solar(variants[0]));
  assert.notEqual(solar(variants[1]), solar(variants[2]));
});

test("forecast periods and month switches are navigable HTML, including the year boundary", () => {
  const now = Date.parse("2026-11-21T10:00:00Z");
  const dateAfter = n => new Date(now + n * 86400000).toISOString().slice(0, 10);
  const rows = Array.from({length: 90}, (_, i) => ({
    datetime: dateAfter(i), tempmin: 1, tempmax: 4, icon: "rain", precip: .2, windgust: 18,
    normal: {tempmin: [-5, 2, 11], tempmax: [1, 7, 12]},
  }));
  const readings = {forecast: {value: {source: "Visual Crossing Weather", days: rows.slice(0,15)}},
    climate: {value: {days: rows.slice(15)}}};
  const long = renderWeatherPage(shell, "kaunas", readings, now, {period: 90, month: "2027-01"});
  assert.match(long, /name="dienos" value="90" data-days="90" aria-current="page"/);
  assert.match(long, /action="#wx-climate-title"[^>]*><input type="hidden" name="dienos" value="90">/);
  assert.match(long, /name="menuo" value="2027-01" aria-current="page"/);
  assert.doesNotMatch(long, /href="[^"]*\?dienos=/);
  const climate = long.match(/class="wx-climate"[^>]*>[\s\S]*?<\/section>/)[0];
  assert.equal([...climate.matchAll(/class="wx-day"/g)].length,31);
  assert.match(climate, /datetime="2027-01-31"/);
  assert.doesNotMatch(climate, /datetime="2026-12-|datetime="2027-02-/);
  assert.match(climate, /<dt>Žemiausia<\/dt><dd>2 °C/);
  assert.match(climate, /www\.visualcrossing\.com\/weather-api/);
  const forecast = long.match(/id="wx-days"[^>]*>[\s\S]*?class="wx-provider-credit"/)[0];
  assert.equal([...forecast.matchAll(/class="wx-day"/g)].length,15);
  assert.match(forecast, /<dt>Vėjo gūsiai<\/dt><dd>5 m\/s/);
  assert.doesNotMatch(long, /"tempmax"\s*:|\/api\/oru-prognoze\?/);
  const short = renderWeatherPage(shell, "kaunas", readings, now, {period: 1});
  assert.equal([...short.matchAll(/class="wx-day"/g)].length,1);
  assert.doesNotMatch(short, /id="wx-climate-days"/);
});

test("travel comparison has distinct real locations and still works without client requests",()=>{
  const seen=new Set();
  for (const key of ["vilnius","savivaldybes/kauno-m","adomaiciu-10032","adomaiciu-10033","zalgirio-31593"]) {
    const page=renderWeatherPage(shell,key,{},Date.parse("2026-12-31T17:00Z"));
    const section=page.match(/<section[^>]+data-local-outlook[^>]*>([\s\S]*?)<\/section>/)?.[1];
    assert.ok(section);
    const name=section.match(/data-trip-from>([^<]+)</)[1];
    assert.ok(!seen.has(name),name);
    seen.add(name);
    assert.match(section,/data-trip="schedule">2027 m. sausio 1 d./);
    assert.match(section,/data-trip="rain"><\/p>/);
    const targets = Array.from(section.matchAll(/option value="\/orai\/([^"]+)\/"/g), match => match[1]);
    assert.equal(new Set(targets).size,targets.length);
    assert.ok(targets.length>=5 && targets.every(q=>weatherPlaces.has(q)&&q!==key));
    assert.ok(section.includes('href="/orai/'+targets[0]+'/"'));
  }
});
test("both weather directories link to each county with its actual number of entries",()=>{
  for(const slug of ["savivaldybes","miestai"]) {
    const page=renderWeatherPage(shell,slug);
    const section=page.match(/<section class="wx-section wx-overview"[^>]*>([\s\S]*?)<\/section>/)[1];
    const links=Array.from(section.matchAll(/<a href="#([^"]+)">.+?<span>[^·]+· (\d+)<\/span><\/a>/g));
    assert.equal(links.length,10);
    for(const [,anchor] of links)assert.ok(page.includes(' id="'+anchor+'"'));
    const places=Array.from(weatherPlaces.values()).filter(p=>slug==="miestai" ? p.solar : !p.municipality);
    assert.equal(links.reduce((sum,[,,num])=>sum+Number(num),0),places.length);
  }
});

test("settlement links distinguish namesakes even inside one district and never include the active place",()=>{
  for (const [slug, ward, other, destination] of [
    ["pakalniskiu-22976","Zarasų sen.","pakalniskiu-22977","Turmanto sen."],
    ["pakalniskiu-22977","Turmanto sen.","pakalniskiu-22976","Zarasų sen."]
  ]) {
    const html = renderWeatherPage(shell,slug);
    assert.ok(html.includes('href="#kita-vietove"'));
    assert.ok(html.includes(`<span class="wx-title-area">Zarasų r. sav. · ${ward}</span></h1>`));
    const picker = html.split('id="kita-vietove"')[1].split('</details>')[0];
    assert.ok(picker.includes(`Zarasų r. sav. · ${ward}</strong>`));
    assert.ok(picker.includes(`href="/orai/${other}/"><span>Zarasų r. sav. · ${destination}</span>`));
    const choices = [...picker.matchAll(/href="\/orai\/([^"]+)\/"/g)].map(m => m[1]);
    assert.equal(choices.length,30);
    assert.equal(new Set(choices).size,30);
    assert.ok(!choices.includes(slug));
    for (const id of choices) assert.equal(weatherPlaces.get(id).name,weatherPlaces.get(slug).name);
  }
  for (const slug of ["vilnius","savivaldybes/kauno-m"])
    assert.ok(!renderWeatherPage(shell,slug).includes('id="kita-vietove"'));
});

test("rain equivalence includes two separate climate stations and an offline example",()=>{
  for (const slug of ["vilnius","pakalniskiu-22976","savivaldybes/kauno-m"]) {
    const page = renderWeatherPage(shell,slug,{},Date.parse("2027-08-11T12:00Z"));
    const example = page.split('id="wx-water-title"')[1].split('</article>')[0];
    const stations = [...example.matchAll(/<dt>([^<]+)<\/dt>/g)].map(m=>m[1]);
    assert.equal(stations.length,2);
    assert.notEqual(stations[0],stations[1]);
    const normal = Number(example.match(/value="normal" data-mm="(\d+)"/)[1]);
    assert.ok(example.includes(`${normal} mm × 10 m² ≈ ${normal * 10} l`));
    assert.ok(example.includes('value="forecast" disabled'));
    assert.ok(example.includes('href="/sejos-kalendorius/"'));
    assert.ok(example.includes("bom.gov.au"));
  }
});

test("repeated weather pages reuse one immutable stylesheet and keep local comparisons in HTML", () => {
  const built = readFileSync(new URL("../public/orai/index.html", import.meta.url), "utf8");
  const shared = built.match(/<link rel="stylesheet" href="(\/assets\/releases\/[a-f0-9]+\/weather-atlas-shared\.css)"/)?.[1];
  assert.ok(shared);
  const css = readFileSync(new URL("../public" + shared, import.meta.url), "utf8");
  for (const selector of [".wx-neighborhood", ".wx-place-links", ".wx-roads", ".wx-brief"]) assert.ok(css.includes(selector));
  for (const route of ["akmeniu-10141", "trapikiskes-29335", "vilnius", "miestai", "savivaldybes"]) {
    const page = renderWeatherPage(built, route, {}, Date.parse("2026-12-26T10:00:00Z"));
    assert.ok(page.includes(shared));
    assert.ok(!page.includes("<style data-route-css="));
    if (route.includes("-")) {
      assert.match(page, /Aukščių skirtumas skaičiuojamas/);
      assert.match(page, /Apie -?\d+ m · (?:\d+ m (?:aukščiau|žemiau)|toks pat aukštis)/);
      assert.match(page, /id="wx-brief-road"[^>]*>[\s\S]{0,90}Peržiūrėti artimiausių stotelių duomenis/);
    }
  }
});
