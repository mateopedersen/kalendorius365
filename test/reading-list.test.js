import test from "node:test";
import assert from "node:assert/strict";
import { storedPages, byTitle } from "../site/assets/shell/reading-list.js";

const story = {path:"/blogas/kelias/", name:"Baltijos kelias rugpjūčio 23 d."};
const city = {path:"/orai/klaipeda/",name:"Orų prognozė Klaipėdoje"};
test("the reading list never restores a query, fragment, script URL, cross-site link or arbitrary fields", () => {
  const invalid = ["/paieska/?q=privatu","//example.org/","/blogas/#title","/assets/x/","/../",
    "/a\\b/","javascript:alert(1)","/%2e/","https://example.org/",""].map(path => ({path,name:"A"}));
  assert.deepEqual(storedPages(JSON.stringify([null, ...invalid,{...city,value:"field"},city,story,
    {path:"/",name:"a\nb"},{path:"/",name:""},{path:"/",name:12}])),[city,story]);
  assert.throws(() => storedPages("["),SyntaxError);
  assert.throws(() => storedPages("{}"),TypeError);
});
test("readers can filter in any word order, with or without Lithuanian accents", () => {
  assert.deepEqual(byTitle([city,story],"KLAIpEdoje  orų"),[city]);
  assert.deepEqual(byTitle([story,city],"rugpjucio baltijos"),[story]);
  assert.deepEqual(byTitle([story,city],"kelias orai"),[]);
});
test("a restored list is capped and can contain the homepage", () => {
  assert.deepEqual(storedPages('[{"path":"/","name":"Pradžia"}]'),[{path:"/",name:"Pradžia"}]);
  assert.equal(storedPages(JSON.stringify(Array.from({length:120},(_,i) => ({path:"/abc-"+i+"/",name:"abc"})))).length,100);
});
