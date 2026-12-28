import { isDaysOffQuery, loadSearchIndex, normalizeSearchText, searchPages } from "./search-engine.js";
import { findWeatherPlaces, loadWeatherSearch, weatherQuery } from "./weather-search.js";

const collator = new Intl.Collator("lt", { numeric: true });
const weatherHome = "/orai/";
const compare = (a, b) => a.score === b.score
  ? collator.compare(a.title, b.title) || collator.compare(a.url, b.url)
  : b.score - a.score;
const browseCache = new WeakMap();
const passages = new WeakMap();
let readingIndex;

export function prepareReadings(data) {
  if (!Array.isArray(data)) throw TypeError("Skaitinių rodyklė netinkama");
  return data.map(entry => {
    if (!Array.isArray(entry) || entry.length !== 5 || !entry.every(x => typeof x === "string" && x.trim())
        || !/^\/(?:[a-z0-9-]+\/)*$/.test(entry[0])) throw TypeError("Skaitinio nuoroda netinkama");
    const [path, parent, title, ...paragraphs] = entry;
    const item = {title, parent, url:path+"#skaitytojui", category:"readings"};
    passages.set(item, [title, parent, ...paragraphs].map(value => ({
      value, words: normalizeSearchText(value).split(" "),
    })));
    return item;
  });
}

function readingMatches(pages, normalized) {
  const terms = [...new Set(normalized.split(" ").filter(Boolean))];
  const includes = (words, term) => words.some(word => word === term || (term.length >= 3 && word.startsWith(term)));
  const results = [];
  for (const item of pages) {
    const parts = passages.get(item);
    if (!parts || !terms.every(term => parts.some(({words}) => includes(words,term)))) continue;
    const counts = parts.map(({words}) => terms.filter(term => includes(words, term)).length);
    const text = parts[counts[3] > counts[2] ? 3 : 2].value;
    const raw = text.split(/\s+/);
    const found = raw.findIndex(value => terms.some(term => includes(normalizeSearchText(value).split(" "),term)));
    const first = Math.max(0,found-7), end = first+26;
    const description = (first ? "… " : "") + raw.slice(first,end).join(" ") + (end < raw.length ? " …" : "");
    const score = counts[0]*6 + counts[1]*2 + counts[2]+counts[3];
    results.push({...item,description,score});
  }
  return results.sort(compare);
}

function sortedBrowse(items) {
  let sorted = browseCache.get(items);
  if (!sorted) {
    sorted = [...items].sort((a, b) => collator.compare(a.title, b.title) || collator.compare(a.url, b.url));
    browseCache.set(items, sorted);
  }
  return sorted;
}

export async function loadSearchCatalogue(category = "all", query = "") {
  if (category === "readings") {
    readingIndex ??= fetch(new URL("./data/readings.json",import.meta.url),{ credentials:"same-origin" })
      .then(response => {
        if (!response.ok) throw Error("Skaitinių rodyklės nepavyko įkelti");
        return response.json();
      }).then(prepareReadings).catch(error => { readingIndex = undefined; throw error; });
    return {pages:await readingIndex};
  }
  const words = normalizeSearchText(String(query ?? "").slice(0, 256)).split(" ");
  const includesWeather = category === "weather" || (category === "all" && !isDaysOffQuery(words));
  const [pages, weather] = await Promise.all([
    loadSearchIndex(),
    includesWeather ? loadWeatherSearch().catch(error => {
      if (category === "weather") throw error;
      return null;
    }) : null,
  ]);
  return { pages, weather, weatherUnavailable: includesWeather && !weather };
}

export function searchCatalogue({ pages, weather }, query, { category = "all" } = {}) {
  const normalized = normalizeSearchText(String(query ?? "").slice(0, 256));
  if (category === "readings") return normalized || !String(query ?? "").trim() ? readingMatches(pages, normalized) : [];
  const weatherOnly = category === "weather";
  const includesWeather = category === "all" || weatherOnly;
  if (!normalized) {
    if (String(query ?? "").trim()) return [];
    const staticItems = sortedBrowse(pages).filter(item => category === "all" || item.category === category);
    return includesWeather && weather ? [...staticItems, ...sortedBrowse(weather.browse)] : staticItems;
  }
  if (!includesWeather) return searchPages(pages, query, { category });

  const intent = weatherQuery(query);
  const matches = findWeatherPlaces(weather, intent, weatherOnly);
  const hub = pages.find(item => item.url === weatherHome);
  if (intent.directory && intent.directory !== "country" && weather &&
    (weatherOnly || intent.explicit || intent.directory === "municipalities")) {
    const directory = intent.directory === "municipalities" ? weather.directory[1] : weather.directory[0];
    return [directory, ...(hub ? [hub] : [])];
  }
  if (matches.length && (intent.explicit || weatherOnly)) return matches;
  if (hub && (intent.forecast || (!intent.location && intent.explicit && intent.section?.anchor !== "savaitgalio-orai"))) {
    return [{ ...hub, score: 180 }, ...(weather?.directory || [])];
  }

  const staticMatches = searchPages(pages, query, { category });
  return matches.length ? [...staticMatches, ...matches].sort(compare) : staticMatches;
}
