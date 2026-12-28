import { journeyDefaults, journeyPlan, waterAmount } from "../shared/local-outlook.js";
import { forecastDisplay } from "./weather-display.mjs";
import { solarFor } from "../site/assets/phase-5-6-8-core.js";
import { daylightMarkup, withLocalSun } from "../shared/daylight-outlook.js";
import { briefContents, condition, currentReading, dayBrief, formatWeatherTime, label, rainBrief, readingLight, readingSource, roadBrief, weatherNumber } from "../shared/weather-brief.js";
import { byMunicipality, municipalities, weatherPlaces } from "./weather-places.mjs";
import { weatherSocial } from "./weather-social.mjs";
import { climatePair, settlementHeight, stationFor, stationSource } from "./weather-settlement.mjs";
import { climateNormals, hydroStations } from "./weather-data.mjs";

export const weatherSite = "https://kalendorius365.lt";
const h = text => String(text).replace(/[&<>"']/g, character =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
const urlFor = place => `/orai/${place.slug}/`;
const link = (place, name = place.name) => `<a href="${urlFor(place)}">${h(name)}</a>`;
const actionEnd = icon => `<span class="wx-action__end"><svg class="wx-action-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><use href="/assets/visuals/weather-atlas-icons.svg#action-${icon}"></use></svg></span>`;
const actionLink = (href, label, icon = "chevron") =>
  `<a class="wx-action" href="${h(href)}"><span class="wx-action__label">${h(label)}</span>${actionEnd(icon)}</a>`;
const solarClock = new Intl.DateTimeFormat("lt-LT", { timeZone: "Europe/Vilnius", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const solarDate = new Intl.DateTimeFormat("lt-LT", { month: "long", day: "numeric", timeZone: "UTC" });
const dateLabel = new Intl.DateTimeFormat("lt-LT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const localDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Vilnius" });
const collator = new Intl.Collator("lt");
const coordinate = new Intl.NumberFormat("lt-LT", { useGrouping: false, maximumFractionDigits: 4 });
const distanceNumber = new Intl.NumberFormat("lt-LT", { useGrouping: false, maximumFractionDigits: 1 });
const monthNames = ["Sausis", "Vasaris", "Kovas", "Balandis", "Gegužė", "Birželis", "Liepa", "Rugpjūtis", "Rugsėjis", "Spalis", "Lapkritis", "Gruodis"];
const districtList = [...municipalities.values()].sort((a, b) => collator.compare(a.name, b.name));
const countyName = name => name.replace(/ apskr\.$/, " apskritis");
const countyId = name => name.split(" ")[0].toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const districtName = name => name.replace(/ m\. sav\.$/, " miesto savivaldybė")
  .replace(/ r\. sav\.$/, " rajono savivaldybė").replace(/ sav\.$/, " savivaldybė");
const byCounty = Map.groupBy(districtList, place => countyName(place.county));
const citiesByCounty = Map.groupBy(
  [...weatherPlaces.values()].filter(place => place.solar).sort((a, b) => collator.compare(a.name, b.name)),
  place => countyName(municipalities.get(place.district).county),
);
const placeTemplate = /<template id="wx-place-template">([\s\S]*?)<\/template>/;
const forecastCities = [...citiesByCounty.values()].flat();
const directoryRoutes = new Set(["miestai", "savivaldybes"]);
const citiesByDistrict = Map.groupBy(forecastCities, place => place.district);
const locationGroups = Map.groupBy([...weatherPlaces.values()].filter(place => !place.municipality),
  place => `${place.district}:${place.name}`);
const settlementTypes = {
  "k.": ["kaimas", "kaimo", "kaime"],
  "mstl.": ["miestelis", "miestelio", "miestelyje"],
  "vs.": ["viensėdis", "viensėdžio", "viensėdyje"],
  "st.": ["stotis", "stoties", "stotyje"],
};

const settlements = [...weatherPlaces.values()].filter(place => !place.municipality);
// A cell spans .05° latitude and .1° longitude. Index the original positions
// so equidistant settlements retain the same order as the directory.
const cellKey = (y, x) => y * 10000 + x;
const cells = Map.groupBy(settlements.keys(), i => cellKey(
  Math.floor(settlements[i].latitude * 20), Math.floor(settlements[i].longitude * 10)));
const radar = "https://www.meteo.lt/dabar/radarai/";
const warnings = "https://www.meteo.lt/prognozes/pavojingi-reiskiniai/";
const climateReference = "https://www.meteo.lt/klimatas/lietuvos-klimatas/";
const waterLevels = "https://www.meteo.lt/dabar/vandens-telkiniai/";
const daylightMethod = "https://aa.usno.navy.mil/faq/RST_defs";
const waterStations = hydroStations.stations.map(([code, name, water, latitude, longitude]) => ({ code, name, water, latitude, longitude }));

const cityGuides = {
  kaunas: {
    title: "Išėjimui į Nemuno salą",
    text: "Planuodami pasivaikščiojimą Nemuno saloje, valandinėje lentelėje palyginkite kritulius tuo metu, kai ketinate išeiti, ir valandą, kai grįšite. Jei liksite iki vakaro, pravers ir Kauno saulėlydžio laikas.",
    link: "„Mokslo sala“ Nemuno saloje",
    url: "https://www.kaunas.lt/2024/12/09/kaunas-ispakuoja-isankstines-dovanas-mokslo-sala-duris-atvers-jau-si-penktadieni/",
  },
  vilnius: {
    title: "Pasivaikščiojimas Neries pakrante",
    text: "Jei einate Neries krantine link Vingio parko, pasitikrinkite kelių valandų kritulių tikimybę ir juntamąją temperatūrą. Valandinė lentelė pravers renkantis, kada pradėti ilgesnį pasivaikščiojimą.",
    link: "Vingio parkas",
    url: "https://www.govilnius.lt/aplankykite/lankytinos-vietos/vingio-parkas",
  },
  klaipeda: {
    title: "Prieš persikeliant į Smiltynę",
    text: "Planuojant pasivaikščiojimą Smiltynėje, šalia temperatūros patikrinkite ir vėjo gūsius bei matomumą. Prieš vykdami į perkėlą patikrinkite ir tos dienos keltų tvarkaraštį.",
    link: "Klaipėdos pėsčiųjų maršrutas į Smiltynę",
    url: "https://klaipedatravel.lt/wp-content/uploads/2019/05/Pesciomis-po-Klaipeda-LT.pdf",
  },
  siauliai: {
    title: "Pasivaikščiojimas prie Talkšos",
    text: "Renkantis laiką Talkšos ekologiniam takui, palyginkite kelių valandų kritulius ir vėjo gūsius, ypač jeigu dalį kelio eisite palei atvirą ežero pakrantę.",
    link: "Talkšos ekologinis takas",
    url: "https://www.visitsiauliai.lt/lankytinos-vietos/talksos-ekologinis-takas/",
  },
  trakai: {
    title: "Per Galvės ežerą į Salos pilį",
    text: "Eidami tiltu į Salos pilį būsite atvirame ežero ruože, todėl pasirinktos valandos vėjo gūsiai ir krituliai pravers labiau nei vien paros temperatūra. Prieš išvykdami palyginkite prognozę atvykimo ir grįžimo valandoms. Muziejus darbo laiką skelbia atskirai pagal sezoną.",
    link: "Trakų istorijos muziejaus darbo laikas",
    url: "https://trakaimuziejus.lt/lankytojams/darbo-laikas/",
  },
  neringa: {
    title: "Parnidžio kopos apžvalgos aikštelė",
    text: "Iš apžvalgos aikštelės matyti Kuršių marių ir jūros horizontai. Jei planuojate sustoti fotografuoti, patikrinkite valandinį matomumą, kritulius ir vėjo gūsius. Nuo aikštelės grįžkite pažymėtu taku. Kopos šlaitai ir gretima rezervato teritorija lankymui ribojami.",
    link: "Kuršių nerijos nacionalinis parkas apie Parnidžio kopą",
    url: "https://nerija.lrv.lt/lt/apie-nacionalini-parka/krastovaizdis/didysis-kopagubris/",
  },
};

function bracket(html, marker, content) {
  return html.replace(new RegExp(`<!--wx-${marker}-->[\\s\\S]*?<!--/wx-${marker}-->`), () => content);
}

function placeNames(place) {
  if (place.municipality) {
    const name = districtName(place.name);
    return { name, genitive: name.replace(/savivaldybė$/, "savivaldybės"), where: name.replace(/savivaldybė$/, "savivaldybėje") };
  }
  if (place.locative) return { name: place.name, genitive: place.genitive, where: place.locative };
  const label = place.name.replace(/ glž\. st\.$/, " st.");
  const cut = label.lastIndexOf(" ");
  const endings = settlementTypes[label.slice(cut + 1)];
  if (!endings) return { name: place.name };
  const base = label.slice(0, cut);
  return { name: `${base} ${endings[0]}`, genitive: `${base} ${endings[1]}`, where: `${base} ${endings[2]}` };
}

function locationDetails(place, municipality) {
  const group = locationGroups.get(`${place.district}:${place.name}`) || [];
  if (group.length < 2) return { qualifier: place.locative || place.municipality ? "" : municipality.name.replace(/ sav\.$/, "") };
  const point = `${coordinate.format(place.latitude)}° š. pl., ${coordinate.format(place.longitude)}° r. ilg.`;
  const collocated = group.some(other => other !== place && other.latitude === place.latitude && other.longitude === place.longitude);
  const ward = place.ward && group.every(other => other === place || other.ward !== place.ward) ? place.ward : "";
  return { qualifier: ward || (collocated ? `${point}, AR ${place.slug.split("-").at(-1)}` : point), homonym: true };
}

function pageDecorator(title, description, href, trail, image, place) {
  const fullTitle = h(title + " | Kalendorius365");
  const canonical = weatherSite + href;
  const imageUrl = weatherSite + image.src;
  const imageProperties = {
    "og:image": imageUrl, "og:image:secure_url": imageUrl, "og:image:type": image.type,
    "og:image:width": image.width, "og:image:height": image.height, "og:image:alt": image.alt,
    "twitter:image": imageUrl, "twitter:image:alt": image.alt,
  };
  const crumbs = [["Pradžia", "/"], ["Orai Lietuvoje", "/orai/"], ...trail];
  const breadcrumb = crumbs.map(([name, path], index) => index === crumbs.length - 1 ?
    `<span aria-current="page">${h(name)}</span>` : `<a href="${path}">${h(name)}</a>`).join('<span aria-hidden="true">/</span>');
  return html => html.replace(/<title>[^<]*<\/title>/, () => `<title>${fullTitle}</title>`)
    .replace(/(<meta (?:name="description"|property="og:description"|name="twitter:description") content=")[^"]*/g, (_, head) => head + h(description))
    .replace(/(<meta (?:property="og:title"|name="twitter:title") content=")[^"]*/g, (_, head) => head + fullTitle)
    .replace(/(<meta property="og:url" content="|<link rel="canonical" href=")[^"]*/g, (_, head) => head + canonical)
    .replace('<meta name="robots" content="index, follow">', '<meta name="robots" content="index, follow, max-image-preview:large">')
    .replace(/(<meta (?:name|property)="((?:og|twitter):image[^"]*)" content=")[^"]*/g,
      (original, head, property) => Object.hasOwn(imageProperties, property) ? head + h(imageProperties[property]) : original)
    .replace(/(<nav class="breadcrumbs"[^>]*>)[\s\S]*?<\/nav>/, (_, open) => open + breadcrumb + "</nav>")
    .replace(/(<script type="application\/ld\+json">)([\s\S]*?)<\/script>/g, (whole, open, body) => {
      const schema = JSON.parse(body);
      if (schema["@type"] === "BreadcrumbList") {
        schema.itemListElement = crumbs.map(([name, path], index) => ({
          "@type": "ListItem", position: index + 1, name, item: weatherSite + path,
        }));
      } else if (schema["@type"] === "WebPage" && schema.url === weatherSite + "/orai/") {
        Object.assign(schema, { "@id": canonical + "#webpage", url: canonical, name: title, description });
        const primary = image.photo ?? image;
        schema.primaryImageOfPage = {
          "@type": "ImageObject", contentUrl: weatherSite + primary.src, width: primary.width,
          height: primary.height, caption: primary.alt,
        };
        if (place) schema.about = {
          "@type": "Place", name: placeNames(place).name,
          geo: { "@type": "GeoCoordinates", latitude: place.latitude, longitude: place.longitude },
          containedInPlace: { "@type": "Place", name: countyName(municipalities.get(place.district).county) },
        };
      } else {
        return whole;
      }
      return open + JSON.stringify(schema).replaceAll("<", "\\u003c") + "</script>";
    });
}

function locationImage(card) {
  const image = card.photo ?? card;
  const label = card.photo ? image.alt : "Vietovės žemėlapis";
  const source = card.photo ? "Nuotraukos autorius ir licencija" : "Žemėlapio ir vietovių duomenys";
  return `<figure class="wx-local-image"><img src="${h(image.src)}" width="${image.width}" height="${image.height}" alt="${h(image.alt)}" loading="lazy" decoding="async"><figcaption><span>${h(label)}</span><a href="/oru-saltiniai/#oru-vaizdai">${source}</a></figcaption></figure>`;
}

function distanceFrom(place) {
  const longitudeScale = Math.cos(place.latitude * Math.PI / 180);
  return candidate => Math.hypot(candidate.latitude - place.latitude,
    (candidate.longitude - place.longitude) * longitudeScale) * 111.2;
}

function nearbyPlaces(place) {
  const distance = distanceFrom(place);
  const y = Math.floor(place.latitude * 20), x = Math.floor(place.longitude * 10);
  const step = Math.min(.05, .1 * Math.cos(place.latitude * Math.PI / 180)) * 111.2;
  for (let radius = 1; radius <= 4; radius *= 2) {
    const nearby = [];
    for (let row = y - radius; row <= y + radius; row++) {
      for (let col = x - radius; col <= x + radius; col++) {
        const indexes = cells.get(cellKey(row, col));
        if (!indexes) continue;
        for (const index of indexes) {
          const candidate = settlements[index];
          if (candidate === place) continue;
          const km = distance(candidate);
          // Every unvisited cell is at least this far away on one axis.
          if (km < radius * step) nearby.push({ candidate, km, index });
        }
      }
    }
    if (nearby.length >= 8) return nearby.sort((a, b) => a.km - b.km ||
      Math.floor(a.candidate.latitude * 5) - Math.floor(b.candidate.latitude * 5) ||
      a.index - b.index).slice(0, 8);
  }
  // Sparse border and coastal areas can have fewer than eight neighbours
  // in the last ring. Keep a bounded, stable top eight instead of allocating
  // and sorting a list of every settlement for a single request.
  const nearest = [];
  for (const candidate of settlements) {
    if (candidate === place) continue;
    const km = distance(candidate);
    if (nearest.length === 8 && km >= nearest[7].km) continue;
    let at = nearest.length;
    while (at && km < nearest[at - 1].km) at--;
    nearest.splice(at, 0, { candidate, km });
    if (nearest.length > 8) nearest.pop();
  }
  return nearest;
}

function solarCity(place) {
  if (place.solar) return place;
  const distance = distanceFrom(place);
  const candidates = citiesByDistrict.get(place.district) || forecastCities;
  return candidates.reduce((closest, candidate) => distance(candidate) < distance(closest) ? candidate : closest);
}

function launchLinks(href, names) {
  const periods = [
    [1, "Šiandien", "Orų rodmenys ir valandinė prognozė", "clock"],
    [15, `${names.genitive ? names.genitive + " " : ""}15 dienų orų prognozė`, "Dienos ir nakties temperatūra, krituliai ir gūsiai", "date-range"],
    [90, "90 dienų klimato apžvalga", "Nuo 16-os dienos · istoriniai klimato duomenys", "seasons"],
  ];
  return `<form method="get" action="${href}#oru-prognoze" class="wx-guide-periods" aria-label="Prognozės laikotarpiai">${periods.map(([days, label, note, icon]) =>
    `<button type="submit" name="dienos" value="${days}" class="wx-action wx-action--illustrated" data-period-shortcut="${days}"><img src="/assets/visuals/shell/${icon}.svg" width="32" height="32" alt="" aria-hidden="true" loading="lazy"><span class="wx-action__label"><strong>${h(label)}</strong><small>${note}</small></span>${actionEnd("down")}</button>`).join("")}</form>`;
}

function localGuide(place, names, href, nearest) {
  const city = cityGuides[place.slug];
  const title = place.municipality ? "Pasirinkite kelionės vietą" : city?.title || "Orai netoliese";
  const description = place.municipality ?
    "Peržiūrėkite konkretaus miesto, miestelio ar kaimo orus savivaldybėje." :
    city?.text || "Palyginkite kritulius ir vėją išvykimo bei atvykimo vietose tą pačią valandą.";
  const local = city ? actionLink(city.url, city.link, "external") :
    !place.municipality && nearest ? actionLink(urlFor(nearest), placeNames(nearest).name) : "";
  const directoryLabel = place.municipality ? "Vietovės savivaldybėje" : "Daugiau vietovių";
  return `<div class="wx-local-guide">
    <article class="wx-guide-forecast">
      <h3>Pasirinkite laikotarpį</h3>
      ${launchLinks(href, names)}
    </article>
    <article class="wx-guide-outing">
      <div class="wx-guide-outing__body">
        <h3>${h(title)}</h3>
        <p>${h(description)}</p>
        <div class="wx-guide-outing__links">${local}${actionLink("#vietoves", directoryLabel, "down")}</div>
      </div>
    </article>
  </div><p id="prognozes-ir-rodmenys" class="wx-credits"><a href="/oru-saltiniai/#metodika">Kaip skaityti prognozę, klimato vidurkius ir žiedadulkių rodiklius?</a></p>`;
}

const compassDirections = ["į šiaurę", "į šiaurės rytus", "į rytus", "į pietryčius", "į pietus", "į pietvakarius", "į vakarus", "į šiaurės vakarus"];

function settlementContext(where, height, station, observation) {
  if (!station && !height) return "";
  const [center, low, high] = height ?? [];
  const mark = low === high ? 50 : 4 + 92 * (center - low) / (high - low);
  const terrain = height ? `<article class="wx-local-profile__card" data-kind="surface">
    <h3>Paviršiaus aukštis</h3>
    <p class="wx-local-profile__value"><small>apie</small> ${center} <small>m virš jūros lygio</small></p>
    <p class="wx-local-profile__note">Prognozės atskaitos taškas</p>
    <svg class="wx-elevation-scale" viewBox="0 0 100 16" preserveAspectRatio="none" aria-hidden="true">
      <rect x="4" y="6" width="92" height="4" rx="2" fill="#c8ded2"/>
      <path d="M4 4v8M96 4v8" stroke="#637b70" stroke-width=".4"/>
      <path d="M${mark.toFixed(2)} 2v12" stroke="#125b48" stroke-width="1.1"/>
    </svg>
    <p class="wx-local-profile__range"><span>${low} m</span><span>${high} m</span></p>
    <p class="wx-local-profile__note">Aukščių intervalas mėginiuose iki 1 km nuo taško. Modelis apima medžius ir statinius.</p>
    <a class="wx-local-profile__source" href="/oru-saltiniai/#vietoves-aplinka">Copernicus DEM · metodika</a>
  </article>` : "";
  const metrics = [
    ["Oro temperatūra", observation?.airTemperature, "°C"],
    ["Drėgnis", observation?.relativeHumidity, "%"],
    ["Vėjas", observation?.windSpeed, "m/s"],
    ["Krituliai per valandą", observation?.precipitation, "mm"],
  ].filter(([, value]) => Number.isFinite(value));
  const origin = station ? (station.km < 0.1 ? "Mažiau nei 100 m nuo atskaitos taško" :
    `${distanceNumber.format(station.km)} km ${station.direction} nuo atskaitos taško`) : "";
  const measured = station ? `<article class="wx-local-profile__card" data-kind="station">
    <h3>Artimiausia LHMT meteorologijos stotis</h3>
    <p class="wx-local-profile__station">${h(station.name)}</p>
    <p class="wx-local-profile__note">${h(origin)}</p>
    ${metrics.length ? `<dl class="wx-local-profile__readings">${metrics.map(([label, value, unit]) =>
      `<div><dt>${label}</dt><dd>${weatherNumber(value)} ${unit}</dd></div>`).join("")}</dl>
      <p class="wx-local-profile__note">Matuota <time datetime="${new Date(observation.time).toISOString()}">${formatWeatherTime(observation.time)}</time> Lietuvos laiku.</p>` :
    '<p class="wx-local-profile__note">Naujausi stoties matavimai šiuo metu nepasiekiami.</p>'}
    <p class="wx-local-profile__note">Rodmenys galioja stoties vietoje. Vietovei rodoma atskira prognozė.</p>
    <a class="wx-local-profile__source" href="${stationSource(station)}">LHMT stoties duomenys (JSON)</a>
  </article>` : "";
  return `<section class="wx-section wx-local-profile" id="vietoves-aplinka" aria-labelledby="wx-local-profile-title">
    <div class="wx-section__head"><h2 id="wx-local-profile-title">Aukštis ir stoties matavimai${h(where)}</h2>
    <a class="wx-action" href="#vietoves"><span class="wx-action__label">Palyginti netoliese esančias vietoves</span>
    <span class="wx-action__end"><svg class="wx-action-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span></a></div>
    <div class="wx-local-profile__grid">${terrain}${measured}</div>
  </section>`;
}

// Use the site coordinate to choose climate stations. The second station
// shows spatial variation; neither value is a local rainfall measurement.
function precipitationPanel(place, month, station, other) {
  const mm = station.rainfall[month], second = other.rainfall[month];
  const delta = Math.abs(second - mm);
  const between = delta === 0 ? "Abiejose stotyse skelbiama vienoda mėnesio norma." :
    `Skirtumas tarp stočių · ${delta} mm per mėnesį, arba ${delta * 10} l dešimčiai kvadratinių metrų.`;
  const local = !place.municipality && namesakes.get(place.name)?.length > 1 ?
    `${placeNames(place).name} · ${settlementLabel(place)}` : journeyPoint(place).name;
  const from = point => point.km < 0.1 ? "arčiau nei už 100 m" :
    `${distanceNumber.format(point.km)} km ${point.direction}`;
  return `<article class="wx-water" data-water aria-labelledby="wx-water-title">
    <h3 id="wx-water-title">Kiek litrų vandens atitinka kritulių kiekis?</h3>
    <p>${h(local)} · ${monthNames[month].toLocaleLowerCase("lt")}. Palyginkite dvi artimiausias stotis, kurioms LHMT paskelbė 1991–2020 m. klimato normas.</p>
    <dl class="wx-water-stations">
      ${[station,other].map(s => `<div><dt>${h(s.name)}</dt><dd><strong>${s.rainfall[month]} mm</strong><small>${h(from(s))}</small></dd></div>`).join("")}
    </dl>
    <p>${between} Lyginami to paties mėnesio vidurkiai. Jūsų kieme gali iškristi kitoks kritulių kiekis.</p>
    <div class="wx-water-controls" hidden>
      <label>Duomenų šaltinis
        <select data-water-source>
          <option value="normal" data-mm="${mm}">${h(station.name)} · ${monthNames[month].toLocaleLowerCase("lt")}</option>
          <option value="second" data-mm="${second}">${h(other.name)} · ${monthNames[month].toLocaleLowerCase("lt")}</option>
          <option value="forecast" disabled>Artimiausių 6 val. prognozė</option>
          <option value="manual">Mano matavimas</option>
        </select>
      </label>
      <label>Plotas, m²<input data-water-area type="text" inputmode="decimal" maxlength="10" value="10" autocomplete="off"></label>
      <label hidden>Krituliai, mm<input data-water-mm type="text" inputmode="decimal" maxlength="9" autocomplete="off"></label>
    </div>
    <output class="wx-water-volume" aria-live="polite" aria-atomic="true">
      <strong>${h(waterAmount(10, mm).label)}</strong>
      <span>${h(station.name)} · ${monthNames[month]} · mėnesio norma</span>
    </output>
    <p class="wx-credits" data-water-status hidden></p>
    <p class="wx-credits">Vienas milimetras kritulių ant horizontalaus kvadratinio metro atitinka vieną litrą vandens. Sniegui skaičiuojamas ištirpusio vandens kiekis. Dalis vandens nuteka arba išgaruoja, todėl šis skaičius neparodo, kiek reikia laistyti. <a href="/sejos-kalendorius/">Sodo darbai pagal mėnesį</a> · <a href="https://www.bom.gov.au/resources/learn-and-explore/forecasting-knowledge-centre/rain-forecasting">Kaip matuojami krituliai</a></p>
  </article>`;
}

function stationNormals(place, month) {
  const [station, other] = climatePair(place);
  const distance = station.km < 0.1 ? "mažiau nei 100 m" : `${distanceNumber.format(station.km)} km`;
  const location = placeNames(place).genitive || `vietovės „${place.name}“`;
  const months = monthNames.map((name, index) => `<tr${index === month ? ' class="wx-climate-normals__selected"' : ''}><th scope="row">${name}</th><td>${weatherNumber(station.temperature[index])}</td><td>${station.rainfall[index]}</td></tr>`).join("");
  return `<section class="wx-section wx-climate-normals" id="klimato-normos" aria-labelledby="wx-station-normals-title">
    <h2 id="wx-station-normals-title">Mėnesio klimatas pagal LHMT stotį</h2>
    <p><strong>${h(station.name)}</strong> · ${distance} nuo ${h(location)} atskaitos taško tiesia linija.</p>
    <dl class="wx-climate-normals__summary" aria-label="1991–2020 m. normos. ${monthNames[month]}">
      <div><dt>${monthNames[month]} · vidutinė temperatūra</dt><dd>${weatherNumber(station.temperature[month])} °C</dd></div>
      <div><dt>${monthNames[month]} · krituliai per mėnesį</dt><dd>${station.rainfall[month]} mm</dd></div>
    </dl>
    <p class="wx-credits">1991–2020 m. vidurkiai stotyje. Renkantis kelionės datą jie padeda palyginti mėnesius. Konkrečios dienos sąlygoms žiūrėkite <a href="#oru-prognoze">orų prognozę</a>.</p>
    ${precipitationPanel(place, month, station, other)}
    <details class="wx-forecast-disclosure"><summary>Visų mėnesių temperatūra ir krituliai</summary>
      <table class="wx-climate-normals__table"><caption>1991–2020 m. klimato norma · ${h(station.name)}</caption>
      <thead><tr><th scope="col">Mėnuo</th><th scope="col">Temperatūra, °C</th><th scope="col">Krituliai, mm</th></tr></thead>
      <tbody>${months}</tbody><tfoot><tr><th scope="row">Metai</th><td>${weatherNumber(station.temperature[12])}</td><td>${station.rainfall[12]}</td></tr></tfoot></table>
    </details>
    <p class="wx-credits"><a href="${climateNormals.source}">LHMT klimato duomenys</a> · <a href="/oru-saltiniai/#stociu-klimato-normos">Kaip parenkama stotis</a></p>
  </section>`;
}

function outdoorReference(place, names, year) {
  const coordinates = { lat: place.latitude, lon: place.longitude };
  const referenceDays = ["03-20", "06-21", "09-22", "12-21"].map(day => {
    const date = `${year}-${day}`;
    return { date, ...solarFor(date, coordinates) };
  });
  const minutes = total => `${Math.floor(total / 60)} val. ${total % 60} min.`;
  const rows = referenceDays.map(({ date, sunrise, sunset, dayMinutes }) =>
    `<tr><th scope="row"><time datetime="${date}">${solarDate.format(new Date(`${date}T12:00:00Z`))}</time></th><td>${solarClock.format(sunrise)}</td><td>${solarClock.format(sunset)}</td><td>${minutes(dayMinutes)}</td></tr>`).join("");
  const difference = referenceDays[1].dayMinutes - referenceDays[3].dayMinutes;
  const distance = distanceFrom(place);
  const nearest = waterStations.reduce((best, station) => {
    const km = distance(station);
    return km < best.km ? { station, km } : best;
  }, { km: Infinity });
  const water = nearest.km <= 20 ? `<div class="wx-outdoor-reference__water" data-hydro-station="${h(nearest.station.code)}">
    <h3>Vandens stebėjimai netoliese</h3>
    <p><strong>${h(nearest.station.water)}</strong> · ${h(nearest.station.name)} · ${nearest.km < 0.1 ? "mažiau nei 100 m" : `${distanceNumber.format(nearest.km)} km`} tiesia linija nuo prognozės taško.</p>
    <p>LHMT skelbia šios stoties vandens lygį ir, kai matuojama, temperatūrą. Lygis centimetrais skaičiuojamas nuo stoties atskaitos žymos. Iš jo negalima spręsti apie gylį prie kranto.</p>
    <a href="${waterLevels}">Naujausi LHMT vandens telkinių duomenys</a>
    <a href="${hydroStations.source}/${h(nearest.station.code)}/observations/measured/latest">Šios stoties duomenys (JSON)</a>
  </div>` : "";
  return `<section class="wx-section wx-outdoor-reference" id="dienos-sviesa-ir-vanduo" aria-labelledby="wx-outdoor-title">
    <h2 id="wx-outdoor-title">${h(names.genitive || names.name)} dienos šviesa</h2>
    <p>Birželio 21 d. šviesioji dienos dalis šiame taške yra <strong>${minutes(difference)}</strong> ilgesnė nei gruodžio 21 d. Planuodami buvimą lauke grįžimo laiką derinkite su pasirinktos datos saulėlydžiu.</p>
    <table class="wx-outdoor-reference__table"><caption>${year} m. saulėtekio ir saulėlydžio palyginimas · Lietuvos laikas</caption>
      <thead><tr><th scope="col">Data</th><th scope="col">Saulė teka</th><th scope="col">Saulė leidžiasi</th><th scope="col">Trukmė</th></tr></thead><tbody>${rows}</tbody>
    </table>
    <p class="wx-credits">Laikai apskaičiuoti šioms koordinatėms ir atviram horizontui. Debesys ir kliūtys keičia šviesos sąlygas. <a href="${daylightMethod}">Saulėtekio apibrėžimas (USNO)</a> · <a href="/oru-saltiniai/#vietoves-sviesa-ir-vanduo">Kaip skaičiuojame</a></p>${water}
  </section>`;
}

function neighborhood(place, nearby, title) {
  if (!nearby.length) return "";
  const radius = Math.max(1, Math.ceil(nearby.at(-1).km));
  const lonScale = Math.cos(place.latitude * Math.PI / 180);
  const centerHeight = settlementHeight(place)?.[0];
  const points = nearby.map(({ candidate, km }) => {
    const east = (candidate.longitude - place.longitude) * lonScale;
    const north = candidate.latitude - place.latitude;
    const bearing = Math.atan2(east, north);
    const direction = compassDirections[(Math.round(bearing * 4 / Math.PI) + 8) % 8];
    const x = 96 + 65 * Math.sin(bearing) * km / radius;
    const y = 85 - 65 * Math.cos(bearing) * km / radius;
    return { candidate, km, direction, x: x.toFixed(2), y: y.toFixed(2) };
  });
  const links = points.map(({ candidate, km, direction }) => {
    const distance = km < 0.1 ? "<0,1 km" : distanceNumber.format(km) + " km";
    const height = settlementHeight(candidate)?.[0];
    const delta = height - centerHeight;
    const comparison = delta === 0 ? "toks pat aukštis" : `${Math.abs(delta)} m ${delta > 0 ? "aukščiau" : "žemiau"}`;
    const altitude = Number.isFinite(delta) ? `<small>Apie ${height} m · ${comparison}</small>` : "";
    return `<a href="${urlFor(candidate)}"><strong>${h(placeNames(candidate).name)}</strong><small>${h(distance)}${km > 0 ? " " + direction : ""}</small>${altitude}</a>`;
  }).join("");
  const pins = points.map(({ candidate, x, y }) =>
    `<circle cx="${x}" cy="${y}" r="3.6" fill="#267464" stroke="#fff" stroke-width="1.3"><title>${h(placeNames(candidate).name)}</title></circle>`).join("");
  return `<div class="wx-neighborhood"><figure><svg viewBox="0 0 192 168" width="192" height="168" role="img" aria-label="Vietovių padėtis prognozės taško atžvilgiu">
    <circle cx="96" cy="85" r="65" fill="#f6f8ee" stroke="#aec7bc"/><circle cx="96" cy="85" r="32.5" fill="none" stroke="#c3d6cb" stroke-dasharray="3 3"/>
    <path d="M96 20v130M31 85h130" fill="none" stroke="#d0ded4"/><g fill="#425c52" font-size="10" text-anchor="middle"><text x="96" y="14">Š</text><text x="171" y="89">R</text><text x="96" y="164">P</text><text x="21" y="89">V</text></g>
    ${pins}<circle cx="96" cy="85" r="4.5" fill="#de9b12" stroke="#503c0c" stroke-width="1.6"/></svg>
    <figcaption><strong>${h(place.name)}</strong><small>Išorinis žiedas · ${radius} km</small></figcaption></figure>
    <nav class="wx-place-links" aria-label="${h(title)}">${links}</nav></div>
    <p class="wx-credits">Atstumas ir kryptis apskaičiuoti tiesia linija tarp vietovių atskaitos taškų.</p>
    ${Number.isFinite(centerHeight) ? `<p class="wx-credits">Aukščių skirtumas skaičiuojamas nuo pasirinktos vietovės atskaitos taško (${h(place.name)}, apie ${centerHeight} m virš jūros lygio). <a href="/oru-saltiniai/#vietoves-aplinka">Kaip nustatomas paviršiaus aukštis?</a></p>` : ""}`;
}

const namesakes = Map.groupBy(settlements, p => p.name);
function settlementLabel(p) {
  const district = municipalities.get(p.district);
  const details = locationDetails(p, district);
  return [district.name, p.ward, details.homonym && details.qualifier !== p.ward ? details.qualifier : ""].filter(Boolean).join(" · ");
}

function comparePlaces(place, nearest) {
  const identity = p => p.solar || p.municipality ? placeNames(p).name : p.name + ' · ' + settlementLabel(p);
  const towns = [nearest, solarCity(place), weatherPlaces.get("vilnius"), weatherPlaces.get("klaipeda"), weatherPlaces.get("kaunas")];
  const targets = [...new Set(towns)].filter(p => p && p !== place && p.name !== place.name).slice(0, 3);
  const choices = targets.map(p =>
    `<a href="${h(urlFor(p))}" data-pair-target="${h(p.slug)}" data-pair-name="${h(identity(p))}">${h(placeNames(p).name)}</a>`
  ).join("");
  return `<p>Pirma vietovė – <strong data-pair-base>${h(identity(place))}</strong>. Pasirinkite kelionės tikslą ir palyginkite tos pačios dienos prognozes. Jei keliausite tik ryte, abiejose vietovėse peržiūrėkite ir valandinius duomenis.</p>
    <nav aria-label="Vietovės prognozėms palyginti" class="wx-pair-links">${choices}</nav>`;
}

function settlementChoices(place) {
  const matches = namesakes.get(place.name);
  if (!matches || matches.length < 2 || place.municipality) return "";
  const distance = distanceFrom(place);
  const others = matches.filter(p => p !== place).sort((a,b) => distance(a) - distance(b));
  const choices = others.map(p => {
    const km = distance(p);
    const where = km < 0.1 ? "mažiau nei 100 m" : `apie ${distanceNumber.format(km)} km`;
    return `<a href="${h(urlFor(p))}"><span>${h(settlementLabel(p))}</span><small>${where}</small></a>`;
  });
  return `<details class="wx-namesakes wx-forecast-disclosure" id="kita-vietove">
    <summary>${h(place.name)} · visos vietovės šiuo pavadinimu (${matches.length})</summary>
    <p>Dabar pasirinkta vietovė · <strong>${h(settlementLabel(place))}</strong>. Jei adrese nurodyta kita savivaldybė ar seniūnija, pasirinkite ją žemiau. Atstumai apskaičiuoti tiesia linija nuo pasirinkto taško.</p>
    <nav aria-label="Kitos vietovės tuo pačiu pavadinimu">${choices.join("")}</nav>
  </details>`;
}

function localDirectory(place, municipality, nearby) {
  const title = place.municipality ? `Orų prognozės vietovėse · ${districtName(place.name)}` : "Artimiausių vietovių prognozės";
  const districtLink = place.municipality ? actionLink("/orai/savivaldybes/", "Visos savivaldybės") : actionLink(urlFor(municipality), districtName(municipality.name));
  const listings = place.municipality ? municipalityDirectory(place) : neighborhood(place, nearby, title);
  return `<div class="wx-section__head"><h2 id="wx-directory-title">${h(title)}</h2>${districtLink}</div>${listings}`;
}

function referenceLinks(entries) {
  return `<nav class="wx-reference-links" aria-label="Susiję įrankiai ir šaltiniai">${entries.map(([href, label, note, icon, tone]) => {
    const direction = href.startsWith("https:") ? "external" : href.startsWith("#") ? "down" : "chevron";
    return `<a class="wx-action wx-action--tool" data-tone="${tone}" href="${h(href)}">
      <span class="wx-tool-art"><img src="/assets/visuals/${icon}.svg" width="36" height="36" alt="" aria-hidden="true" loading="lazy" decoding="async"></span>
      <span class="wx-action__label"><strong>${h(label)}</strong><small>${h(note)}</small></span>
      ${actionEnd(direction)}
    </a>`;
  }).join("")}</nav>`;
}

function localReferences(place, municipality) {
  const { latitude, longitude } = place;
  const point = `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=13/${latitude}/${longitude}`;
  const sun = solarCity(place);
  const county = countyName(municipality.county);
  return referenceLinks([
    [`/saule/${sun.solar}/`, `Saulėtekis ir saulėlydis ${sun.locative}`,
      sun === place ? "Saulės laikai ir dienos trukmė" : `Palyginimui · ${sun.name}`, "shell/sunrise", "amber"],
    [`/orai/miestai/#${countyId(county)}`, `${county.split(" ")[0]} apskrities miestų orai`,
      "Prognozės kelionės pradžiai ir tikslui", "shell/location", "green"],
    ["/ilgieji-savaitgaliai/", "Ilgųjų savaitgalių kalendorius", "Datos išvykai planuoti", "shell/long-weekend", "green"],
    [point, "Prognozės vieta žemėlapyje", "Atskaitos taškas „OpenStreetMap“", "shell/location", "blue"],
    [warnings, "LHMT perspėjimai", "Pavojingi orų reiškiniai", "shell/shield", "amber"],
    [climateReference, "Lietuvos klimatas", "LHMT klimato apžvalga", "shell/astronomy", "green"],
  ]);
}

function municipalityDirectory(place) {
  const sections = [
    ["Miestai ir miesteliai", candidate => candidate.solar || candidate.name.endsWith(" mstl.")],
    ["Kaimai", candidate => candidate.name.endsWith(" k.")],
    ["Viensėdžiai ir kitos vietovės", candidate => !candidate.solar && !/ (?:k|mstl)\.$/.test(candidate.name)],
  ];
  const candidates = byMunicipality.get(place.district);
  const groups = sections.map(([label, belongs]) => {
    const entries = candidates.filter(belongs);
    if (!entries.length) return "";
    return `<details class="wx-settlement-group"${entries.length <= 24 ? " open" : ""}><summary>${label}<span>${entries.length}</span></summary><nav class="wx-place-links" aria-label="${label}">${entries.map(candidate => link(candidate, placeNames(candidate).name)).join("")}</nav></details>`;
  }).join("");
  const cities = candidates.filter(candidate => candidate.solar);
  const example = cities.length === 1 ? `<p class="wx-coordinates">Jei planuojate kelionę į miestą, čia galite atverti ${link(cities[0], `${placeNames(cities[0]).genitive} prognozę`)}. Ji skirta miesto atskaitos taškui.</p>` : "";
  return `<p class="wx-coordinates">Vietovių su prognoze šiame sąraše: ${candidates.length}. Pasirinktos vietovės puslapyje galėsite palyginti jos prognozę, artimiausios stoties klimato normas ir aplinkinių vietovių orus.</p>${example}${groups}`;
}

// Prefer a distinct town in this county, with a choice of closer settlements.
const regionalTowns = ["vilnius","kaunas","klaipeda","panevezys","siauliai","alytus","taurage","marijampole","utena","telsiai"]
  .map(key => weatherPlaces.get(key)).filter(Boolean);
function journeyPoint(p) {
  const area = municipalities.get(p.district);
  const detail = locationDetails(p, area);
  const name = [placeNames(p).name, detail.homonym ? detail.qualifier : ""].filter(Boolean).join(" · ");
  return { name, lat:p.latitude, lon:p.longitude, href:urlFor(p) };
}

function tripSection(place, nearby, rain, now) {
  const from = journeyPoint(place);
  const county = municipalities.get(place.district).county;
  const distance = distanceFrom(place);
  const towns = regionalTowns.filter(t => distance(t)>=1)
    .sort((a,b) => Number(municipalities.get(b.district).county===county) - Number(municipalities.get(a.district).county===county)
      || distance(a) - distance(b));
  const close = nearby.map(row=>row.candidate)
    .filter(p=>p.name!==place.name && distance(p)>=0.1 && !regionalTowns.includes(p)).slice(0,4);
  // Favour a different local town over a distant regional centre for the two-hour example.
  // Only the nearest eligible town is used. Keep the first one on a tie.
  let local, nearest = Infinity;
  for (const town of forecastCities) {
    const km = distance(town);
    if (km >= 3 && km < nearest) {
      nearest = km;
      local = town;
    }
  }
  const nearbyTown = distance(towns[0]) <= 35 ? towns[0] : local;
  const options = [...new Set([nearbyTown, solarCity(place), local, ...close, ...towns])]
    .filter(p=>p && p!==place && distance(p)>=0.1).map(journeyPoint);
  const to = options[0];
  const {first,last,date,hour} = journeyDefaults(now);
  const row = journeyPlan({from,to,date,hour,duration:2,rain,now}, solarFor);
  if (!row) return "";
  const field = key => `<span data-trip="${key}">${h(row[key])}</span>`;
  const target = options.map(p => `<option value="${h(p.href)}" data-lat="${p.lat}" data-lon="${p.lon}">${h(p.name)}</option>`).join("");
  const times = Array.from({length:17},(_,i)=>i+5).map(n =>
    `<option value="${n}"${n===hour?" selected":""}>${String(n).padStart(2,"0")}:00</option>`).join("");
  const lengths = [1,2,3,4,5,6].map(n=>`<option value="${n}"${n===2?" selected":""}>${n} val.</option>`).join("");
  return `<section class="wx-section wx-trip" id="isvykos-laikas" data-local-outlook aria-labelledby="wx-trip-title">
    <h2 id="wx-trip-title">Ar užteks šviesos išvykai?</h2>
    <p class="wx-trip-route"><strong data-trip-from>${h(from.name)}</strong> <span aria-hidden="true">↔</span> <strong>${field("destination")}</strong><span>${field("distance")} tiesia linija į vieną pusę</span></p>
    <div class="wx-trip-controls" hidden>
      <label>Kelionės tikslas<select data-trip-to>${target}</select></label>
      <label>Išvykos data<input type="date" min="${first}" max="${last}" value="${date}" data-trip-date></label>
      <label>Išvykimas<select data-trip-hour>${times}</select></label>
      <label>Trukmė su grįžimu<select data-trip-length>${lengths}</select></label>
    </div>
    <p class="wx-trip-error" role="alert" hidden></p>
    <div class="wx-trip-result" data-fits="${row.fit}" aria-live="polite" aria-atomic="true">
      <div class="wx-trip-span">
        <span>Šviesu abiejose vietovėse</span><strong>${field("window")}</strong>
        <svg viewBox="0 0 1440 22" preserveAspectRatio="none" aria-hidden="true">
          <rect width="1440" height="22" fill="#193f4f"/>
          <rect data-trip-sun x="${row.begin}" width="${row.finish-row.begin}" height="22" fill="#f9ce67"/>
          <rect data-trip-plan x="${row.out}" width="${Math.min(1440,row.end)-row.out}" y="5" height="12" fill="#175947" stroke="white" stroke-width="2"/>
        </svg>
        <div class="wx-trip-scale" aria-hidden="true"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div>
        <span class="wx-trip-legend">Geltona juosta žymi dienos šviesą, o baltas rėmelis rodo išvykos laiką iki vidurnakčio.</span>
      </div>
      <div class="wx-trip-summary">
        <strong>${field("schedule")}</strong>
        <p>${field("result")}</p>
        <p>${field("latest")}</p>
        <p data-trip="rain">${h(row.rain)}</p>
      </div>
    </div>
    <div class="wx-trip-times"><span>Pradžios vietoje ${field("sourceHours")}</span><span>Kelionės tikslo vietoje ${field("targetHours")}</span>
      <a data-trip-link href="${h(to.href)}">Orų prognozė · ${h(to.name)}</a>
    </div>
    <p class="wx-credits">Skaičiuojame nuo vėlesnio saulėtekio iki ankstesnio saulėlydžio Lietuvos laiku. Įtraukiamos tik pilnos minutės. Trukmę rinkitės pagal tikrą maršrutą ir sustojimus. Debesys, reljefas ir miškas gali sumažinti apšviestumą. <a href="/oru-saltiniai/#vietoves-sviesa-ir-vanduo">Skaičiavimo metodas</a></p>
  </section>`;
}

function countyOverview(counties,cities,example) {
  const links=counties.map(([county,places])=>{
    const count=cities ? places.length : places.reduce((sum, p)=>sum+(byMunicipality.get(p.district)?.length||0),0);
    const label=cities ? "Miestų" : "Vietovių";
    return `<a href="#${countyId(county)}"><strong>${h(county)}</strong><span>${label} · ${count}</span></a>`;
  });
  return `<section class="wx-section wx-overview" data-local-outlook aria-labelledby="wx-overview-title">
    <h2 id="wx-overview-title">${cities?"Kurioje apskrityje yra miestas?":"Kaip rasti kaimą ar miestelį?"}</h2>
    <p>${cities?"Pasirinkite apskritį ir miestą. Jei planuojate išvyką už miesto, palyginkite orus su konkrečia vietove savivaldybės sąraše.":"Pasirinkite apskritį, tada savivaldybę ir gyvenvietę. Vienodų pavadinimų vietoves atskirsite pagal seniūniją arba koordinates. Savivaldybės rodmuo apibūdina vieną tašką."}</p>
    <nav aria-label="Apskritys">${links.join("")}</nav>${example}</section>`;
}

function renderDirectory(html, route) {
  const cities = route === "miestai";
  const heading = cities ? "Lietuvos miestų orai" : "Orai pagal Lietuvos savivaldybes";
  const description = cities ?
    "Lietuvos miestai pagal apskritis. Miesto puslapyje rasite šiandienos ir valandinius orus, prognozę iki 15 dienų, oro kokybės ir žiedadulkių rodiklius." :
    "Visos 60 Lietuvos savivaldybių pagal apskritis. Pasirinkite miestą, miestelį, kaimą ar viensėdį ir peržiūrėkite vietos temperatūrą, kritulius, vėją bei drėgnį.";
  const counties = [...(cities ? citiesByCounty : byCounty)].sort(([a], [b]) => collator.compare(a, b));
  const sections = counties.map(([county, places]) => {
    const related = cities ? "savivaldybes" : "miestai";
    return `<section class="wx-section" id="${countyId(county)}"><div class="wx-section__head"><h2>${h(county)}</h2>${actionLink(`/orai/${related}/#${countyId(county)}`, cities ? "Šios apskrities savivaldybės" : "Šios apskrities miestų orai")}</div><nav class="wx-area-grid" aria-label="${h(county)}">${places.map(place => link(place, cities ? place.name : districtName(place.name))).join("")}</nav></section>`;
  }).join("");
  const directoryLink = cities ? actionLink("/orai/savivaldybes/", "Savivaldybės, miesteliai ir kaimai") :
    actionLink("/orai/miestai/", "Visi Lietuvos miestai");
  const sources = referenceLinks([
    ["/orai/#wx-search-input", "Vietovės paieška", "Miestai, miesteliai ir kaimai", "shell/search-glass", "green"],
    [radar, "Kritulių radaras", "LHMT radarų žemėlapis", "weather-radar", "blue"],
    ["/oru-saltiniai/#duomenys", "Duomenys ir licencijos", "Orų ir vietovių šaltiniai", "shell/civic-directory", "amber"],
  ]);
  const example = cities ? `<h3>Kodėl skiriasi Klaipėdos ir Neringos prognozės?</h3>
    <p>Prieš išvykdami į Kuršių neriją atsiverskite <a href="/orai/klaipeda/">Klaipėdos</a> ir <a href="/orai/neringa/">Neringos</a> valandines lenteles. Pasirinkite tą pačią datą ir valandą. Palyginkite vėjo kryptį, gūsius ir kritulius. Jeigu prie vieno miesto rodoma sena suvestinė, patikrinkite atnaujinimo laiką, o lietaus judėjimą žiūrėkite <a href="${radar}">LHMT radare</a>.</p>` :
    `<h3>Kaip atskirti du Pakalniškių kaimus Zarasų rajone?</h3>
    <p>Vien rajono pavadinimo neužtenka. Zarasų rajone galite ieškoti Pakalniškių kaimo <a href="/orai/pakalniskiu-22976/">Zarasų seniūnijoje</a> arba <a href="/orai/pakalniskiu-22977/">Turmanto seniūnijoje</a>. Patikrinkite, kuri nurodyta kvietime. Jei seniūnijos nežinote, vietovės puslapyje atverkite prognozės tašką žemėlapyje ir palyginkite su kelionės adresu. <a href="/blogas/kaip-patikrinti-orus-pries-isvyka/">Dar vienas pavyzdys iš Visagino savivaldybės</a>.</p>`;
  const content = `<div class="weather-atlas wx-all"><header class="wx-hero wx-hero--directory"><div class="wx-hero__intro"><a class="wx-parent" href="/orai/">Orai Lietuvoje</a><h1 id="wx-place-title">${heading}</h1><p>${description}</p><nav class="wx-jump" aria-label="Vietovių pasirinkimas">${directoryLink}</nav></div></header>${countyOverview(counties,cities,example)}${sections}<section class="wx-section" aria-labelledby="wx-directory-sources"><h2 id="wx-directory-sources">Orų ir vietovių šaltiniai</h2>${sources}</section></div>`;
  const href = `/orai/${route}/`;
  const card = weatherSocial(route);
  const illustrated = content.replace("</header>", "</header>" + locationImage(card));
  const decorate = pageDecorator(heading, description, href, [[cities ? "Miestai" : "Savivaldybės", href]], card);
  return decorate(bracket(html.replace(placeTemplate, ""), "hub", illustrated));
}

export function hasWeatherRoute(route) {
  return directoryRoutes.has(route) || weatherPlaces.has(route);
}

function calculatedDaylight(place, date) {
  const sun = solarFor(date, { lat: place.latitude, lon: place.longitude });
  return `<article class="wx-instrument" data-instrument="daylight" id="wx-calculated-sun" data-date="${date}"><h3>Dienos šviesa · ${solarDate.format(new Date(date + "T12:00:00Z"))}</h3>
    <div class="wx-instrument__visual" aria-hidden="true"><svg class="wx-instrument__art" viewBox="0 0 148 108"><use href="#wx-inst-daylight"></use></svg></div>
    <dl class="wx-instrument__readings"><div><dt>Saulėtekis</dt><dd>${solarClock.format(sun.sunrise)}</dd></div><div><dt>Saulėlydis</dt><dd>${solarClock.format(sun.sunset)}</dd></div>
    <div><dt>Dienos trukmė</dt><dd>${Math.floor(sun.dayMinutes / 60)} val. ${sun.dayMinutes % 60} min.</dd></div></dl></article>`;
}

function applyReadings(html, slots, readings, now, place, view, isoToday) {
  const forecast = readings.forecast?.value;
  const current = currentReading(forecast, now);
  const days = (forecast?.days || []).filter(d => d.datetime >= isoToday && Number.isFinite(d.tempmin) && Number.isFinite(d.tempmax));
  const rain = rainBrief(readings.rain?.value, now);
  const road = roadBrief(readings.road?.value, now);
  const solarDays = readings.rain?.value?.slots?.length ? withLocalSun(forecast, {lat: place.latitude, lon: place.longitude}, solarFor, now) : forecast;
  const daylight = daylightMarkup(solarDays, readings.rain?.value, now);
  slots["daylight"] = daylight;
  if (daylight) html = html.replace('id="wx-daylight"', `id="wx-daylight" data-initial="${(Math.floor(now / 3600000) + 1) * 3600000}"`);
  slots["brief-day"] = briefContents(dayBrief(forecast, now), "Šiandienos temperatūra", readings.forecast?.previous);
  slots["brief-rain"] = briefContents(rain, "Krituliai per 12 val.", readings.rain?.previous);
  slots["brief-road"] = road ? briefContents(road, "Kelio stotelė", readings.road?.previous) :
    "<strong>Orai keliuose</strong><small>Peržiūrėti artimiausių stotelių duomenis</small>";
  const display = forecastDisplay(isoToday, view, readings);
  if (display.period > 15) html = html.replace('id="wx-climate-link" hidden', 'id="wx-climate-link" href="#wx-climate-title"');
  slots["period-nav"] = display.links;
  slots["day-cards"] = display.cards;
  slots["climate-view"] = display.climate;
  if (display.period > 15) {
    html = html.replace('id="wx-days-title" hidden', 'id="wx-days-title"')
      .replace('id="wx-days" class="wx-days"', 'id="wx-days" class="wx-days wx-days--extended"');
  }
  html = html.replace('id="wx-days"', `id="wx-days" data-date="${isoToday}" data-count="${display.count}"`);
  const noon = new Date(isoToday + "T12:00:00Z");
  const saturday = new Date(+noon + (6 - noon.getUTCDay()) * 86400000);
  const sunday = new Date(+saturday + 86400000);
  const weekend = [saturday, sunday].flatMap(date => {
    const row = days.find(d => d.datetime === date.toISOString().slice(0, 10));
    return row ? [dateLabel.format(date) + " · " + weatherNumber(row.tempmin) + "…" + weatherNumber(row.tempmax) + " °C"] : [];
  });
  const weekendStatus = weekend.length ? h(weekend.join(" / ")) : "Šio savaitgalio temperatūros suvestinės dar nėra.";
  html = html.replace('id="wx-weekend-status" class="wx-message" role="status">Įkeliama savaitgalio prognozė…',
    () => `id="wx-weekend-status" class="wx-message" role="status"${weekend.length ? ' data-initial-date="' + isoToday + '"' : ""}>${weekendStatus}`);
  const values = [];
  if (Number.isFinite(current?.humidity)) values.push("Oro drėgnis " + weatherNumber(current.humidity) + " %");
  if (Number.isFinite(current?.windspeed)) values.push("Vėjas " + weatherNumber(current.windspeed / 3.6) + " m/s");
  if (values.length) values.push(readingSource(current) + " " + formatWeatherTime(current.datetimeEpoch * 1000));
  html = html.replace("Įkeliami orų rodikliai…", () => values.length ? h(values.join(" · ")) : "Saulės laikas apskaičiuotas pagal vietovės koordinates.");
  html = html.replace('<div class="wx-metrics" id="wx-metrics"></div>',
    () => '<div class="wx-metrics" id="wx-metrics">' + calculatedDaylight(place, isoToday) + '</div>');
  html = html.replace('id="wx-air-level" class="wx-exposure__level" role="status">Įkeliama…',
    'id="wx-air-level" class="wx-exposure__level" role="status"><a href="https://airindex.eea.europa.eu/AQI/">Oro kokybės žemėlapis</a>');
  html = html.replace('id="wx-pollen-level" class="wx-exposure__level" role="status">Įkeliama…',
    'id="wx-pollen-level" class="wx-exposure__level" role="status"><a href="https://pasyfo.eu/ziedadulkiu-prognozes">Žiedadulkių žemėlapis</a>');
  html = html.replace(/<p id="wx-live-reading"[^>]*>[^<]*<\/p>/, () => current ?
    `<p id="wx-live-reading" class="wx-live__reading" data-initial="${(current.datetimeEpoch + 5400) * 1000}" aria-live="polite">${weatherNumber(current.temp)} °C</p>` :
    '<p id="wx-live-reading" aria-live="polite">Dabartinės temperatūros nėra</p>');
  if (current) {
    const kind = readingSource(current);
    const stamp = formatWeatherTime(current.datetimeEpoch * 1000);
    const source = forecast.source === "Visual Crossing Weather" ? '<a href="https://www.visualcrossing.com/weather-api/">Visual Crossing Weather</a>' : h(forecast.source || "");
    const detail = [current.icon && label(current.icon), Number.isFinite(current.feelslike) && "Pojūtis " + weatherNumber(current.feelslike) + " °C"].filter(Boolean).join(" · ");
    html = html.replace('<p class="wx-timestamp" id="wx-timestamp" hidden></p>', () => `<p class="wx-timestamp" id="wx-timestamp">${readings.forecast.previous ? "Ankstesni duomenys · " : ""}${kind} ${stamp}${source ? " · " + source : ""}</p>`);
    if (detail) html = html.replace('<p id="wx-live-detail" hidden></p>', () => `<p id="wx-live-detail">${h(detail)}</p>`);
    if (current.icon) {
      const sky = condition(current.icon);
      html = html.replace('id="orai-siandien" data-sky="cloud"', () => `id="orai-siandien" data-sky="${sky}" data-light="${readingLight(current, forecast)}"`);
      html = html.replace('<span id="wx-live-icon" hidden></span>', () => `<span id="wx-live-icon"><svg class="wx-condition-icon" viewBox="0 0 64 64" aria-hidden="true"><use href="#wx-sky-${sky}"></use></svg></span>`);
    }
  }
  if (rain) {
    const nextHour = (Math.floor(now / 3600000) + 1) * 3600000;
    html = html.replace('id="wx-rain-summary"', `id="wx-rain-summary" data-initial="${nextHour}"`);
  }
  if (road) html = html.replace('id="wx-road-status"', `id="wx-road-status" data-initial="${road.time + 21600000}"`);
  const rainText = rain ? rain.value + ". " + rain.detail + "." : "Valandinės kritulių prognozės šiuo metu nėra.";
  html = html.replace("Įkeliama valandinė kritulių prognozė…", () => h(rainText));
  html = html.replace("Ieškoma artimiausių stotelių…", () => road ? h([road.value, road.detail, road.timeLabel + " " + formatWeatherTime(road.time)].join(" · ")) : "Šiuo metu vietos stotelių matavimų nėra.");
  html = html.replace('id="wx-forecast-status" role="status">Įkeliama prognozė…',
    () => `id="wx-forecast-status" role="status"${display.status ? "" : " hidden"}>${h(display.status)}`);
  if (forecast?.source) {
    html = html.replace('id="wx-provider-credit" hidden', 'id="wx-provider-credit"');
    if (forecast.source === "Visual Crossing Weather") {
      html = html.replace(/(id="wx-visual-crossing-credit"[^>]*?) hidden/, "$1");
    } else {
      html = html.replace('id="wx-provider-credit">', () => `id="wx-provider-credit"><span>Dienos prognozė · ${h(forecast.source)}</span>`);
    }
  }
  return html;
}

// Only the place template varies. Do not copy the common styles and header
// for every insertion. Retain at most one immutable shell per isolate.
let compiled;
function prepareShell(source) {
  if (compiled?.source === source) return compiled;
  const template = source.match(placeTemplate);
  if (!template?.[1].includes("<!--wx-place-title--><!--/wx-place-title-->"))
    throw Error("Weather location template is missing");
  const shell = source.replace(placeTemplate, "");
  const open = shell.indexOf("<!--wx-hub-->");
  const close = shell.indexOf("<!--/wx-hub-->");
  if (open < 0 || close < open) throw Error("Weather page shell is missing");
  const prefix = shell.slice(0, open);
  const suffix = shell.slice(close + "<!--/wx-hub-->".length);
  // The styles and site navigation are shared by every location. Keep the
  // metadata, structured data and visible breadcrumbs in the editable parts.
  const parts = prefix.split(/(<style\b[^>]*>[\s\S]*?<\/style>|<body\b[^>]*>[\s\S]*?(?=<nav class="breadcrumbs"|<script type="application\/ld\+json">|<title>|<meta |<link rel="canonical"))/gi);
  compiled = { source, parts, suffix, template: template[1] };
  return compiled;
}

export function renderWeatherPage(...args) {
  return weatherParts(...args)?.join("") ?? null;
}

export function weatherParts(html, route, readings = {}, now = Date.now(), view = {}, binary = false) {
  if (!hasWeatherRoute(route)) return null;
  if (directoryRoutes.has(route)) {
    if (!html.includes("<!--wx-hub-->") || !html.includes("<!--/wx-hub-->"))
      throw Error("Weather page shell is missing");
    return [renderDirectory(html, route)];
  }
  const shell = prepareShell(html);
  html = shell.template;
  const slots = Object.create(null);
  const place = weatherPlaces.get(route);
  const municipality = municipalities.get(place.district);
  const names = placeNames(place);
  const details = locationDetails(place, municipality);
  const nearby = nearbyPlaces(place);
  const where = names.where ? " " + names.where : " · " + names.name;
  const heading = `Orai${where}`;
  const height = settlementHeight(place);
  const station = readings.station?.place ?? stationFor(place);
  const href = urlFor(place);
  const title = details.qualifier ? `${names.genitive || names.name} orai šiandien ir 15 dienų (${details.qualifier})` :
    `${heading} šiandien ir 15 dienų prognozė`;
  const location = details.homonym ? `${municipality.name}, ${details.qualifier}` : place.ward || municipality.name;
  const description = height && station ?
    `${heading} (${location}). Valandinė prognozė, paviršiaus aukštis apie ${height[0]} m ir artimiausios LHMT stoties (${station.name}) matavimai.` :
    details.qualifier ?
    `Orai${where} (${details.homonym ? municipality.name + ", " : ""}${details.qualifier}). Valandinė temperatūra, krituliai, drėgnis ir vėjas. Prognozė iki 15 dienų, oro kokybė ir žiedadulkės.` :
    `Orai${where} šiandien, rytoj ir savaitgalį. Prognozė iki 15 dienų, valandiniai krituliai, vėjas ir drėgnis, oro kokybė bei žiedadulkės.`;
  const trail = [["Savivaldybės", "/orai/savivaldybes/"]];
  if (!place.municipality) trail.push([districtName(municipality.name), urlFor(municipality)]);
  trail.push([names.name, href]);
  // Pre-encode only the shared sections, never any location data.
  const parts = binary ? (shell.bytes ??= shell.parts.map((chunk, i) =>
    i % 2 ? new Blob([chunk]) : chunk)) : shell.parts;
  const card = weatherSocial(route);
  const decorate = pageDecorator(title, description, href, trail, card, place);
  const header = parts.map((chunk, index) => index % 2 || !chunk ? chunk : decorate(chunk));
  html = html.replace('data-weather-place="vilnius"', () => `data-weather-place="${place.slug}" data-latitude="${place.latitude}" data-longitude="${place.longitude}"`);
  const alternatives = settlementChoices(place);
  const area = alternatives ? ` <span class="wx-title-area">${h(settlementLabel(place))}</span>` : "";
  slots["place-title"] = `<h1 id="wx-place-title">${h(heading)}${area}</h1>`;
  const context = place.municipality ? `<a href="/orai/savivaldybes/#${countyId(municipality.county)}">${h(countyName(municipality.county))}</a>` :
    alternatives ? link(municipality, "Savivaldybės prognozė") :
    [place.ward && h(place.ward), link(municipality, districtName(municipality.name))].filter(Boolean).join(" · ");
  const closest = nearby.find(({ candidate }) => candidate.name !== place.name)?.candidate;
  const homonymNote = details.homonym && closest ?
    `<p class="wx-coordinates">Šio atskaitos taško kaimynystėje yra ${link(closest, placeNames(closest).name)}.</p>` : "";
  slots["place-context"] = `<p class="wx-place-context">${context}${alternatives ? ' · <a href="#kita-vietove">Kitas adresas?</a>' : ""}</p>`;
  slots["intro"] = (place.municipality ? "<p>Prognozė savivaldybės atskaitos taškui.</p>" : "") + homonymNote;
  const isoToday = localDay.format(now);
  html = applyReadings(html, slots, readings, now, place, view, isoToday);
  slots["settlement-context"] = settlementContext(where, height, station, readings.station?.observation);
  const climateMonth = Number((view.month || isoToday).slice(5, 7)) - 1;
  slots["station-normals"] = stationNormals(place, climateMonth);
  slots["outdoor-reference"] = tripSection(place, nearby, readings.rain?.value, now) + outdoorReference(place, names, isoToday.slice(0, 4));
  slots["weekend"] = `<h2 id="wx-weekend-title">Savaitgalio orai${h(where)}</h2>`;
  slots["environment"] = `<h2 id="wx-environment-title">Oro kokybė ir žiedadulkės${h(where)}</h2>`;
  const weekendIntro = names.where ? `Planuojate savaitgalį ${names.where}?` : `Savaitgalio prognozė vietovei „${names.name}“.`;
  slots["weekend-intro"] = `<p id="wx-weekend-summary" class="wx-weekend__summary" data-location="${h(where)}" aria-live="polite">${h(weekendIntro)} Palyginkite šeštadienio ir sekmadienio temperatūrą, kritulius bei vėjo gūsius.</p>`;
  slots["forecast"] = `<h2 id="wx-forecast-title" tabindex="-1">Orų prognozė${h(where)}</h2>`;
  slots["road"] = `<h2 id="wx-roads-title">Orai keliuose${h(where)}</h2>`;
  slots["directory"] = alternatives + localDirectory(place, municipality, nearby);
  slots["guide"] = localGuide(place, names, href, closest);
  slots["pair"] = comparePlaces(place, closest);
  slots["location-image"] = locationImage(card);
  slots["references"] = localReferences(place, municipality);
  const content = html.replace(/<!--wx-([a-z-]+)-->[\s\S]*?<!--\/wx-\1-->/g,
    (original, name) => slots[name] ?? original);
  return [...header, content, shell.suffix];
}
