import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";

const read = path => readFileSync("site" + path, "utf8");
const pages = JSON.parse(read("/_data/decisions.json"));
const readCalendar = path => {
  const text = read(path);
  assert.ok(text.split("\r\n").every(s => Buffer.byteLength(s) <= 75));
  assert.ok(text.endsWith("END:VCALENDAR\r\n"));
  return text.replaceAll("\r\n ","").match(/BEGIN:VEVENT\r\n.*?END:VEVENT/gs);
};
const clock = new Intl.DateTimeFormat("en-GB", {timeZone:"Europe/Vilnius",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const iso = stamp => stamp.toISOString().replace(/[-:]/g,"").replace(".000Z","Z");

test("48 readings describe 48 distinct cities with one local half-hour per month", () => {
  const years = pages["/menulio-kalendorius/"].visits_years;
  assert.deepEqual(years.map(x => x.year), ["2027","2028","2029","2030"]);
  const unique = new Set(), cities = new Set();
  for (const year of years) {
    const list = pages[year.path].visits;
    assert.equal(list.length,12);
    for (const [idx, entry] of list.entries()) {
      assert.equal(entry.day.slice(0,7), year.year+"-"+String(idx+1).padStart(2,"0"));
      assert.deepEqual(pages[entry.url].visit,entry);
      const start = new Date(entry.utc);
      const end = new Date(start.getTime() + 1800000);
      assert.equal(clock.format(start),entry.from);
      assert.equal(clock.format(end),entry.until);
      const pack = readCalendar(entry.calendar);
      assert.equal(pack.length,1);
      const body = pack[0];
      for (const line of ["DTSTART:"+iso(start),"DTEND:"+iso(end),"LOCATION:"+entry.name+"\\, Lietuva",
                          "URL:https://kalendorius365.lt"+entry.url+"#skaitytojui","TRANSP:TRANSPARENT"]) {
        assert.ok(body.includes("\r\n"+line+"\r\n"),line);
      }
      assert.ok(body.includes("/orai/"+entry.weather+"/"));
      assert.ok(body.includes("DESCRIPTION:"));
      assert.doesNotMatch(body, /<a href|undefined|NaN/);
      unique.add(body.match(/UID:(.+?)\r/)[1]);
      cities.add(entry.city);
    }
  }
  assert.equal(unique.size,48);
  assert.equal(cities.size,48);
});

test("calendar bundles preserve monthly UIDs, times and descriptions byte for byte",()=>{
  for (const year of pages["/menulio-kalendorius/"].visits_years) {
    const annual=pages[year.path];
    assert.equal(annual.visits_calendar,year.link);
    assert.deepEqual(readCalendar(year.link),annual.visits.flatMap(v=>readCalendar(v.calendar)));
  }
});
