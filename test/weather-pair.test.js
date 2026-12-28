import test from "node:test";
import assert from "node:assert/strict";
import { commonDays, commonHours } from "../site/assets/shell/weather-pair.js";

const first = "2026-12-28";
const forecast = days => ({source:"MET Norway", days});
const day = (datetime, rest = {}) => ({datetime, source:"fcst",tempmin:-1,tempmax:2,...rest});
const sample = forecast([day(first),day("2026-12-29"),day("2026-12-31"),day("2027-01-01")]);

test("pairs use real dates across New Year, not offsets or climate normals", () => {
  const y = forecast([day(first,{precip:0}),day("2026-12-30"),day("2027-01-01"),
    day("2026-12-31",{normal:{}}),day("2026-12-29",{source:"stats"})]);
  const rows = commonDays(sample,y,first);
  assert.deepEqual(rows.map(row => row[0]), [first,"2027-01-01"]);
  assert.equal(rows[0][1].precip,undefined);
  assert.equal(rows[0][2].precip,0);
});

test("comparison refuses unusable dates, forecasts from an older day and stale or unrelated data", () => {
  for (const y of [null,{}, {...sample,stale:true},{...sample,source:"Unknown"},forecast([day("2026-12-27"),day(first)]),
      forecast([day(first,{tempmin:5})]),forecast([day(first,{tempmax:null})])]) {
    assert.equal(commonDays(sample,y,first).length,0);
  }
  for (const date of ["2026-02-30","2026-13-21","NaN",null]) {
    const data = forecast([day(date)]);
    assert.deepEqual(commonDays(data,data,date),[]);
  }
});

test("a 45 day response cannot supply more than 15 actual days", () => {
  const days = Array.from({length:45}, (_,i) =>
    day(new Date(Date.parse(first) + i * 86400000).toISOString().slice(0,10)));
  const data = forecast([...days,...days]);
  assert.equal(commonDays(data,data,first).length,15);
});

test("the repeated clock hour in Vilnius is compared by instant, including incomplete hours", () => {
  const stamp = Date.parse("2026-10-25T00:00:00Z") / 1000;
  const slot = n => ({datetimeEpoch:stamp+n*3600,datetime:"03:00",temp:n+1,source:"fcst"});
  const left = [slot(-1),slot(0),slot(1),slot(2),slot(3),slot(4),slot(12)];
  const right = [slot(1),slot(0),slot(-1),slot(12),{...slot(2),temp:null},{...slot(3),source:"obs"}];
  const data = [["2026-10-25",{hours:left},{hours:right}],["2026-10-26",{},{}]];
  const rows = commonHours(data,stamp*1000+60000);
  assert.deepEqual(rows.map(([t,a,b]) => [t,a.temp,b.temp]),[[stamp,1,1],[stamp+3600,2,2]]);
});
