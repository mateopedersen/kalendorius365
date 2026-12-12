import assert from "node:assert/strict";
import test from "node:test";
import { journeyDefaults, journeyPlan, departureRain } from "../shared/local-outlook.js";
import { solarFor } from "../site/assets/phase-5-6-8-core.js";

const from = {name:"Vilnius", lat:54.6872, lon:25.2797};
const to = {name:"Klaipėda", lat:55.7033, lon:21.1443};
const base = {from,to,date:"2027-12-22",hour:10,duration:2,now:Date.parse("2027-12-21T09:00Z")};
const plan = (vars={}) => journeyPlan({...base,...vars},solarFor);

test("a joint trip must start after both sunrises and end before both sunsets",()=>{
  const p=plan(), q=plan({to:from,from:to});
  assert.ok(p.fit && p.begin>8*60 && p.finish<16*60);
  assert.equal(p.begin,p.endpoints[1].rise);
  assert.equal(p.finish,p.endpoints[0].set);
  assert.equal(p.window,q.window);
  assert.equal(p.distance,q.distance);
  assert.equal(p.distance,"285,7 km");
  assert.equal(plan({hour:8}).fit,false);
  assert.equal(plan({hour:15}).fit,false);
  assert.equal(plan({hour:21,duration:5}).end,1560);
  assert.match(plan({hour:21,duration:5}).schedule,/kitą dieną/);
  assert.equal(plan({date:"2028-02-29"}).fit,true);
  assert.equal(plan({date:"2027-02-29"}),null);
  assert.equal(plan({duration:0}),null);
  assert.equal(plan({hour:3}),null);
  assert.equal(plan({to:{}}),null);
});
test("Lithuanian departure time stays aligned with the hourly model on clock-change Sundays",()=>{
  for(const [date,t] of [["2027-03-27","08"],["2027-03-28","07"],["2027-10-30","07"],["2027-10-31","08"]]){
    const start=Date.parse(date+"T"+t+":00:00Z");
    const now=start-3600000;
    const p=plan({date,now,rain:{updatedAt:new Date(now).toISOString(),slots:[{time:start,mm:1.25}]}});
    assert.equal(p.start,start);
    assert.match(p.rain,/10:00 iki 11:00.*1,25 mm/);
    assert.match(p.schedule,/10:00–12:00/);
  }
});
test("unknown or outdated rainfall cannot be reported as zero",()=>{
  const now=base.now,start=now+3600000;
  const report=(mm,delta=0)=>({updatedAt:new Date(now+delta).toISOString(),slots:[{time:start,mm}]});
  assert.match(departureRain(start,report(0),now),/0 mm/);
  assert.match(departureRain(start,report(0.001),now),/mažiau nei 0,01/);
  for (const r of [null,{},report(null),report(-1),report("0"),report(0,-90000000),report(2,3600000)])
    assert.equal(departureRain(start,r,now),"");
  assert.equal(departureRain(start+3600000,report(0),now),"");
  assert.equal(departureRain(start,report(0),start+1),"");
});
test("the default day follows Vilnius and moves into the new year after the afternoon",()=>{
  const day=t=>journeyDefaults(Date.parse(t));
  assert.equal(day("2026-12-31T14:15:00Z").date,"2027-01-01");
  assert.equal(day("2026-12-31T21:59:00Z").date,"2027-01-01");
  assert.equal(day("2026-12-31T22:00:00Z").first,"2027-01-01");
  assert.equal(day("2027-05-10T07:01:00Z").hour,11);
  assert.equal(day("2028-02-28T15:01:00Z").date,"2028-02-29");
});
