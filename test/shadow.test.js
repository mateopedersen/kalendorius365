import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { Astronomy } from "../site/assets/lunar/astronomy-engine.js";
import { groundShadow, sunClock } from "../site/assets/sunrise-readings.js";

const source = name => readFileSync(new URL("../data/" + name, import.meta.url), "utf8");
const { cities } = JSON.parse(source("astronomy/sun-cities.json"));
const samples = source("editorial/shadow-samples.psv").trim().split("\n").map(line => line.split("|"));
const vilnius = {lat:54.687,lon:25.28};
test("Every city has two verifiable daylight examples in Lithuania's civil time", () => {
  assert.deepEqual(samples.map(([id]) => id).sort(), cities.map(c => c.id).sort());
  for (const [id, height, d1, t1, d2, t2] of samples) {
    const {latitude:lat,longitude:lon} = cities.find(c => c.id === id);
    assert.notEqual(d1+t1, d2+t2, id);
    const observer = new Astronomy.Observer(lat,lon,0);
    for (const [date,clock] of [[d1,t1],[d2,t2]]) {
      const {length, altitude, direction} = groundShadow(date,{lat,lon},clock,Number(height));
      const instant = ["02","03"].map(tz => new Date(date+"T"+clock+":00+"+tz+":00")).find(t => sunClock(t) === clock);
      assert(instant,id);
      const eq = Astronomy.Equator("Sun",instant,observer,true,true);
      const horizontal = Astronomy.Horizon(instant,observer,eq.ra,eq.dec);
      assert(Math.abs(horizontal.altitude - altitude) < .1, id+" "+date+" "+clock+" altitude");
      assert(Math.abs((horizontal.azimuth + 360 - direction) % 360 - 180) < .12,id+" bearing");
      assert(Math.abs(length * Math.tan(horizontal.altitude * Math.PI / 180)/height - 1) < .02, id+" length");
    }
  }
});

test("Midnight, low sun, invalid controls, and both clock changes", () => {
  for (const t of ["00:00","03:30","07:00","23:00"]) assert.equal(groundShadow("2027-12-22",vilnius,t,2),null);
  for (const h of [0,-1,NaN,101]) assert.throws(()=>groundShadow("2027-05-01",vilnius,"14:00",h),RangeError);
  for (const clock of ["24:00","9:66",""]) assert.throws(()=>groundShadow("2027-05-01",vilnius,clock,2),RangeError);
  for (const [a,b] of [["2027-03-27","2027-03-28"],["2027-10-30","2027-10-31"]]) {
    const changed = a.startsWith("2027-03");
    const first = groundShadow(a,vilnius,"10:00",2);
    const next = groundShadow(b,vilnius,changed?"11:00":"09:00",2);
    assert(Math.abs(next.direction-first.direction) < 2);
    assert(Math.abs(first.length-2*groundShadow(a,vilnius,"10:00",1).length)<.001);
  }
});

test("The two shadow lengths cited for each city match its actual interactive presets", () => {
  const files = readdirSync(new URL("../data/editorial/readings/", import.meta.url));
  const cases = files.filter(f=>/^solar-\d+\.psv$/.test(f))
    .flatMap(f=>source("editorial/readings/"+f).trim().split("\n")).map(s=>s.split("|"));
  const places = new Map(cases.map(([path,,body])=>[path,body]));
  assert.equal(places.size, samples.length);
  for (const [id, height, d1, t1, d2, t2] of samples) {
    const {latitude:lat,longitude:lon} = cities.find(c=>c.id===id);
    const body = places.get("/saule/"+id+"/");
    for (const [date, clock] of [[d1,t1],[d2,t2]]) {
      const metres = groundShadow(date,{lat,lon},clock,Number(height)).length.toFixed(2).replace(".",",");
      assert.ok(body.includes(metres),id+" "+clock+" "+metres);
    }
  }
});
