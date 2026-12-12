import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { civilBounds, moonCrossings, moonTableCSV } from "../site/assets/lunar/horizon.js";

const { cities } = JSON.parse(readFileSync(new URL("../data/astronomy/sun-cities.json", import.meta.url)));
const city = id => cities.find(row => row.id === id);
const when = (date,id) => moonCrossings(date, city(id).latitude, city(id).longitude);

test("Local days include the March and October time changes", () => {
  assert.equal(civilBounds("2027-03-28").hours, 23);
  assert.equal(civilBounds("2028-02-29").hours, 24);
  assert.equal(civilBounds("2030-10-27").hours, 25);
  const {rise,set}=when("2027-03-28","vilnius");
  assert.deepEqual([rise[0].utcOffset,set[0].utcOffset],[2,3]);
  assert.throws(()=>civilBounds("2029-02-29"));
});

test("UTC events agree with independent USNO one-day readings, including a leap day", () => {
  // aa.usno.navy.mil/api/rstt/oneday?date=YYYY-MM-DD&coords=LAT,LON&tz=0
  // USNO rounds to the minute. The model and the definition of refraction
  // may also differ slightly. Compare the actual instant, not a formatted date.
  for (const [date,id,rise,set] of [
    ["2027-03-28","zarasai","00:02","05:38"],
    ["2027-10-31","vilnius","08:10","14:54"],
    ["2028-02-29","vilnius","05:41","21:01"],
    ["2029-11-08","vilnius","08:44","15:55"]
  ]) {
    const result=when(date,id);
    for (const [key,stamp] of [["rise",rise],["set",set]]) {
      assert.equal(result[key].length,1);
      const diff = Date.parse(result[key][0].instant)-Date.parse(date+"T"+stamp+":00Z");
      assert.ok(Math.abs(diff)<=90000, date + " " + key);
    }
  }
});

test("Near-midnight events are assigned to the correct day and city", () => {
  assert.equal(when("2027-06-21","vilnius").rise[0].time,"23:45");
  assert.equal(when("2027-06-21","klaipeda").rise.length,0);
  assert.equal(when("2027-06-22","klaipeda").rise[0].time,"00:08");
  assert.equal(when("2028-10-25","vilnius").set.length,0);
  assert.equal(when("2028-10-26","vilnius").set[0].time,"00:16");
});

test("Printed and downloaded records include no-event days and use local offsets", () => {
  const {latitude:lat,longitude:lon,name}=city("klaipeda");
  const csv=moonTableCSV(["2027-06-21","2027-06-22"],{lat,lon,name});
  assert.match(csv,/2027-06-21;Klaipėda;Patekėjimas;Nėra;;;/);
  assert.match(csv,/2027-06-22;Klaipėda;Patekėjimas;00:08;3;/);
  for(const line of csv.trim().split("\r\n"))assert.equal(line.split(";").length,7);
});

test("Across Lithuania, every displayed event belongs to the requested local day", () => {
  for(const {id} of cities)for(const date of ["2027-01-01","2028-03-26","2029-10-28","2030-12-31"]){
    const {start,end}=civilBounds(date);
    const {rise,set}=when(date,id);
    for(const event of [...rise,...set]){
      assert.ok(Date.parse(event.instant)>=start && Date.parse(event.instant)<end);
      assert.ok(event.azimuth>=0&&event.azimuth<360);
      assert.match(event.time,/^\d\d:\d\d$/);
    }
  }
});
