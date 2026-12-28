// All dates in local civil time. Use the same astronomy implementations that
// drive the public tools. No API keys, forecast data or server clock required.
import { readFileSync } from "node:fs";
import { appointments } from "./observing.mjs";
import { weatherPlaces } from '../lib/weather-places.mjs';
import { solarFor } from "../site/assets/phase-5-6-8-core.js";
import { Astronomy } from "../site/assets/lunar/astronomy-engine.js";
const { cities } = JSON.parse(readFileSync(new URL("../data/astronomy/sun-cities.json",import.meta.url),"utf8"));
const clock = new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Vilnius",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const dateString = new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Vilnius",year:"numeric",month:"2-digit",day:"2-digit"});
const dates = [];
for(let t=Date.UTC(2027,0,1); t<Date.UTC(2031,0,1); t+=86400000) dates.push(new Date(t).toISOString().slice(0,10));
const registry = {}, nights = {};
const places = new Map([...weatherPlaces.values()].filter(p=>p.solar).map(p=>[p.solar,p]));
for (const {id,name,locative,latitude:lat,longitude:lon} of cities) {
  const observer = new Astronomy.Observer(lat,lon,0);
  const light = {};
  for(const day of dates){
    if(id!=="vilnius" && day>"2027-12-31") break;
    const sun=solarFor(day,{lat,lon});
    // The intervals include only full minutes of daylight.
    if(day<"2028-01-01"){
      const rise=clock.format(Math.ceil(sun.sunrise/60000)*60000);
      const set=clock.format(Math.floor(sun.sunset/60000)*60000);
      light[day]=[rise,set];
    }
    if(id!=="vilnius")continue;
    const t=new Date(Math.ceil(sun.civilEnd/300000)*300000);
    if(dateString.format(t)!==day) throw new Error("Dusk falls on a different civil day "+day);
    const eq=Astronomy.Equator(Astronomy.Body.Moon,t,observer,true,true);
    const hor=Astronomy.Horizon(t,observer,eq.ra,eq.dec,"normal");
    const phase=Astronomy.Illumination(Astronomy.Body.Moon,t);
    if(![hor.altitude,hor.azimuth,phase.phase_fraction].every(Number.isFinite)) throw new Error("Invalid observation "+day);
    nights[day]={time:clock.format(t),elevation:Number(hor.altitude.toFixed(2)),az:Math.round(hor.azimuth)%360,lit:Math.round(100*phase.phase_fraction)};
  }
  const point=places.get(id);
  if (!point || point.name!==name) throw new Error("Weather location mismatch: "+id);
  registry[id]={name,locative,lat,lon,light,weather:point.slug};
}
if(Object.keys(nights).length!==1461 || Object.keys(registry).length!==103) throw new Error("Incomplete astronomy series");
// Tropical sign boundaries are 30 degree steps in apparent geocentric
// ecliptic longitude, not the irregular IAU constellation boundaries.
const ingress = {};
for (let year=1900; year<=2031; year++) {
  const limits = [];
  for (let index=0; index<12; index++) {
    const month=(index+2)%12;
    const start=new Date(Date.UTC(year, month, 1));
    const result=Astronomy.SearchSunLongitude(index*30, start, 31)?.date;
    if (!result || result.getUTCMonth()!==month) throw new Error("Unresolved solar longitude "+index+" "+year);
    limits.push(result.toISOString());
  }
  ingress[year]=limits;
}
const visits = appointments(registry, places, clock, dateString);
process.stdout.write(JSON.stringify({nights,registry,ingress,visits}));
