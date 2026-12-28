import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {prepareReadings,searchCatalogue} from "../site/assets/search-catalogue.js";

const docs = JSON.parse(readFileSync("site/assets/data/readings.json","utf8"));
const pages = prepareReadings(docs);
const find = query => searchCatalogue({pages},query,{category:"readings"});
test("reading results reach the passage itself and find text outside the page title", () => {
  const result = find("sauja recept");
  assert.ok(result.some(x => x.url === "/2027/gruodis/#skaitytojui" && x.description.includes("sauja")));
  assert.ok(find("2028 vasar ketvirt").some(x => x.url === "/2028/vasaris/#skaitytojui"));
  assert.equal(find("[]<>").length,0);
  assert.deepEqual(find("spausdintą"),find("spausdinta"));
});
test("all indexed reading excerpts correspond to unique destinations", () => {
  assert.equal(new Set(find("").map(x=>x.url)).size,docs.length);
  assert.ok(find("").every(x=>x.title && x.parent && !x.description.includes("<a ") && x.description.length<500));
  for (const bad of [[],["//invalid.tld/","a","b","c","d"],["/path/","a",null,"c","d"]])
    assert.throws(()=>prepareReadings([bad]),TypeError);
});

test("every page in the main sitemap publishes the passage included in reading search", () => {
  const sitemap = readFileSync("public/sitemap.xml","utf8");
  const routes = [...sitemap.matchAll(/<loc>https:\/\/kalendorius365\.lt(\/[^<]*)<\/loc>/g)].map(m => m[1]);
  assert.ok(routes.length > 0);
  assert.deepEqual(docs.map(([path]) => path).sort(), routes.sort());
  const entities = {"&lt;":"<","&gt;":">","&quot;":'"',"&#x27;":"'","&amp;":"&"};
  for (const [route, , title, ...text] of docs) {
    const html = readFileSync('public'+route+'index.html',"utf8");
    const parts = html.split('id="skaitytojui"');
    assert.equal(parts.length, 2, route);
    const note = parts[1].split("</section>")[0];
    assert.match(note, /<a href="https:\/\//, route);
    assert.match(note, /<a href="\/[^/]/, route);
    assert.match(html, /data-reading-save/, route);
    // The lunar itinerary and save controls follow the two indexed paragraphs.
    const copy = note.split("<div")[0];
    const rendered = [...copy.matchAll(/<(h2|p)\b[^>]*>([\s\S]*?)<\/\1>/g)].map(m =>
      m[2].replace(/<[^>]+>/g,"").replace(/&(?:lt|gt|quot|#x27|amp);/g, key=>entities[key]));
    assert.deepEqual(rendered,[title,...text],route);
  }
});
