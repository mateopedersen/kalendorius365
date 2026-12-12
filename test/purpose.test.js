import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { annual, ingress, series, rest, moon, sun, ranges } from "../site/assets/shell/purpose-core.js";
import { exportICS, importICS } from "../site/assets/ics.js";

const plans = JSON.parse(readFileSync(new URL("../site/_data/decisions.json", import.meta.url),"utf8"));
const entries = kind => Object.entries(plans).filter(([,plan]) => plan.kind===kind);
const parse = plan => JSON.parse(plan.dataset);

test("103 sun, 52 lunar, 52 holiday and 52 calendar plans match their no-script tables", () => {
  assert.equal(entries("sun").length,103);
  for (const kind of ["series","rest","moon"]) assert.equal(entries(kind).length,52);
  for (const [path,plan] of Object.entries(plans)) {
    if (!plan.dataset) continue;
    const input = parse(plan);
    let actual;
    if (plan.kind === "windows") actual=annual(input,plan.kind,{schedule:5,minimum:plan.choice});
    if (plan.kind === "capacity") actual=annual(input,plan.kind,{start:plan.start,end:plan.end});
    if (plan.kind === "cycles") actual=annual(input,plan.kind,{first:plan.first,every:2,weekday:plan.choice});
    if (plan.kind === "ingress") actual=ingress(input,plan.choice,"local");
    if (plan.kind === "series") actual=series(input.days,plan.choice);
    if (plan.kind === "moon") actual=moon(input,plan.choice);
    if (plan.kind === "rest") actual=rest(input.days,plan.start);
    if (plan.kind === "sun") actual=sun(input,plan.start,Number(plan.length));
    assert.ok(actual?.rows?.length,path);
    assert.deepEqual(actual.rows.map(row=>row.map(String)),plan.table.rows.map(row=>row.map(String)),path);
  }
});

test("series skip only holidays, keep leap day and Jan ISO rollover, and import as one-day events", () => {
  for (const [,plan] of entries("series")) {
    const days=parse(plan).days;
    const all=Array.from({length:7},(_,idx)=>series(days,idx+1)).flatMap(r=>r.dates);
    assert.deepEqual(all.sort(),days.filter(d=>!d[4]).map(d=>d[0]));
  }
  const start = series(parse(plans["/2027/sausis/"]).days,5);
  assert.equal(start.rows[0][1],"2026 / 53");
  assert.deepEqual(start.dates,["2027-01-08","2027-01-15","2027-01-22","2027-01-29"]);
  const leap=series(parse(plans["/2028/vasaris/"]).days,2);
  assert.equal(leap.dates.at(-1),"2028-02-29");
  const events=leap.dates.map(date=>({id:date, title:"Grupė, II; Æ", description:"Būrelis", start:date,end:date,allDay:true,repeat:"none",important:false,category:0}));
  const { imported:parsed, rejected }=importICS(exportICS(events));
  assert.deepEqual(rejected,[]);
  assert.deepEqual(parsed.map(e=>e.start),leap.dates);
  assert.ok(parsed.every(e=>e.start===e.end && e.title===events[0].title));
});

test("leave counts stop at the month boundary, keep holidays and weekends free and update a late start", () => {
  const christmas = parse(plans["/sventes/2030/"]).days;
  assert.deepEqual(rest(christmas,"2030-01-01").rows[2],[2,"2030-12-21 – 2030-12-29",9,"2030-12-23, 2030-12-27"]);
  assert.deepEqual(rest(christmas,"2030-12-31").rows,[[1,"2030-12-31 – 2030-12-31",1,"2030-12-31"]]);
  for(const [,plan] of entries("rest")){
    const days=parse(plan).days;
    for(const start of [plan.start,days[9][0],plan.end]) {
      const {rows}=rest(days,start);
      for(const [cost,period,total,dates] of rows){
        const [a,b]=period.split(" – ");
        assert.ok(start<=a && a<=b && b<=plan.end);
        const inRange=days.filter(d=>a<=d[0] && d[0]<=b);
        assert.equal(total,inRange.length);
        const booked = inRange.filter(d=>d[1]);
        assert.equal(booked.length,cost);
        assert.equal(booked.map(d=>d[0]).join(", ")||"Nereikia", dates);
        for(let j=0;j<=days.length-total-1;j++) {
          if(days[j][0]>=start) assert.ok(days.slice(j,j+total+1).filter(d=>d[1]).length>cost);
        }
      }
    }
  }
});

test("a horizon filter is not a phase filter and cannot promise a sighting",()=>{
  const july=parse(plans["/menulio-kalendorius/2027/liepa/"]);
  assert.equal(moon(july,10).rows.length,0);
  assert.equal(moon(july,5).rows[0][0],"2027-07-11");
  const june=parse(plans["/menulio-kalendorius/2030/birzelis/"]);
  assert.equal(moon(june,20).rows.length,0);
  assert.deepEqual(moon({nights:[["2030-11-01","16:00",35,150,0]],month:11},5).rows,[]);
  assert.equal(parse(plans["/menulio-kalendorius/2028/"]).nights.length,366);
});

test("the full lunar view keeps every qualifying evening in date order, including a low full moon", () => {
  const jan = parse(plans["/menulio-kalendorius/2027/sausis/"]);
  const all = moon(jan,5,true).rows;
  assert.ok(all.length > 3);
  assert.deepEqual(all.filter(r=>r[0]==="2027-01-14" || r[0]==="2027-01-22"),[
    ["2027-01-14","17:05","41,98°","178°","37 %"],
    ["2027-01-22","17:20","5,14°","62°","100 %"]
  ]);
  assert.equal(moon(jan,10,true).rows.some(r=>r[0]==="2027-01-22"),false);
  for (const [,plan] of entries("moon")) {
    const data = parse(plan);
    const dates = moon(data,10,true).rows.map(row=>row[0]);
    assert.deepEqual(dates,data.nights.filter(n=>n[2]>=10 && n[4]>0).map(row=>row[0]).sort());
  }
});

test("only complete intervals count, including boundary minutes and disjoint ranges",()=>{
  assert.equal(ranges([1,2,4,8,9,10]),"1–2, 4, 8–10");
  const data={months:[[[420,1140],[421,1140],[420,1139]]],where:"Kaune"};
  assert.deepEqual(sun(data,"07:00",720).csv,[["2027-01-01","07:00","19:00","07:00","19:00"]]);
  assert.equal(sun(data,"23:45",21).rows.length,0);
  for (const [,plan] of entries("sun")){
    const city=parse(plan);
    assert.equal(city.months.flat().length,365);
    assert.equal(sun(city,"00:00",5).csv.length,0);
    assert.equal(sun(city,"12:00",15).csv.length,365);
  }
});

test("each tropical interval ends at the next beginning, including January of the next year", () => {
  const route = "/zodiakas/";
  const signs = JSON.parse(readFileSync(new URL("../site/_data/horoscope_signs.json",import.meta.url),"utf8"));
  for (const zone of ["utc","local"]) {
    for (let year=1900;year<=2030;year++) {
      const spans=signs.map(({key})=>ingress(parse(plans["/horoskopai/"+key+"/"]),year,zone).rows[0]);
      for (let i=0;i<12;i++) {
        const row = spans[i];
        assert.ok(row[1]>row[0]);
        if (i!==9) assert.equal(row[1],spans[(i+1)%12][0]);
        else if(year<2030) assert.equal(row[1], ingress(parse(plans["/horoskopai/vandenis/"]),year+1,zone).rows[0][0]);
      }
      if(plans[route]) assert.deepEqual(ingress(parse(plans[route]),year,zone).rows.map(row=>row[1]),spans.map(row=>row[0]).sort());
    }
  }
  const aries = parse(plans["/horoskopai/avinas/"]);
  assert.equal(ingress(aries,2027,"utc").rows[0][0],"2027-03-20 20:25");
  assert.equal(ingress(aries,2027,"local").rows[0][0],"2027-03-20 22:25");
  assert.throws(()=>ingress(aries,2031,"utc"),RangeError);
});

test("payroll boundaries, alternate weeks, schedule-dependent rest runs and 2027 ministry totals",()=>{
 const cap=parse(plans["/darbo-dienos/2027/"]);
 const count=(start,end)=>annual(cap,"capacity",{start,end}).rows;
 assert.deepEqual(count("2027-01-01","2027-12-31"),[["5 d.",252,7,2009],["6 d.",302,10,2004]]);
 // The holiday on Saturday is not an extra shift. December 23 and 31 both end one hour early.
 assert.deepEqual(count("2027-12-20","2027-12-31"),[["5 d.",9,2,70],["6 d.",9,2,61]]);
 assert.equal(count("2027-12-20","2027-01-01").length,0);
 const days=parse(plans["/nedarbo-dienos/2029/"]);
 assert.deepEqual(annual(days,"windows",{schedule:5,minimum:5}).rows,[["2029-12-22","2029-12-26",5]]);
 assert.deepEqual(annual(days,"windows",{schedule:6,minimum:4}).rows,[["2029-12-23","2029-12-26",4]]);
 const iso=parse(plans["/savaites/2030/"]);
 assert.equal(annual(iso,"cycles",{first:1,every:2,weekday:1}).rows[0][1],"2029-12-31");
 assert.throws(()=>annual(iso,"cycles",{first:1,every:0,weekday:1}));
 for (let y=2027;y<=2030;y++) {
  const days=parse(plans["/darbo-dienos/"+y+"/"]).days;
  const blocks=parse(plans["/nedarbo-dienos/"+y+"/"]);
  for(const schedule of [5,6]){
    const covered=blocks[schedule].flatMap(([start,end])=>days.filter(d=>d[0]>=start&&d[0]<=end).map(d=>d[0]));
    assert.deepEqual(covered,days.filter(d=>!d[schedule-4]).map(d=>d[0]));
  }
 }
});

test("each name day guide belongs to its month and its examples appear in the published list", () => {
  const raw = JSON.parse(readFileSync(new URL("../site/assets/data/namedays/calendar.json",import.meta.url),"utf8"));
  const examples = [
    ["01-06", "Kasparas"], ["02-29","Gustis"], ["03-04","Kazimieras"],
    ["04-23","Jurgita"], ["05-04","Monika"], ["06-24","Jonas"], ["07-06","Mindaugas"],
    ["08-15","Rugilė"], ["09-12","Marija"], ["10-04","Pranas"], ["11-30","Andrius"], ["12-24","Ieva"]
  ];
  for (const [date, name] of examples) {
    const [slug] = raw.months[Number(date.slice(0,2))-1];
    const guide = plans["/vardadieniai/"+slug+"/"];
    assert.ok(raw.records.find(r=>r.date===date).names.includes(name),date);
    // Lithuanian cases change the ending. Compare the distinctive stem.
    assert.ok([guide.title, guide.intro, ...guide.steps].join(" ").includes(name.slice(0,-2)),slug);
  }
});
