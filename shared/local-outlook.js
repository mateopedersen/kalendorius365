// Dates are Lithuanian civil days. The selectors offer whole hours after 05:00,
// so a selected hour is never repeated or skipped at the clock change.
const HOUR = 3600000;
const zone = "Europe/Vilnius";
const vilnius = new Intl.DateTimeFormat("en-CA", {
  timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
});
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const ltDate = new Intl.DateTimeFormat("lt-LT", { timeZone: "UTC", dateStyle: "long" });
const number = new Intl.NumberFormat("lt-LT", { useGrouping: false, maximumFractionDigits: 1 });
const precipitation = new Intl.NumberFormat("lt-LT", { useGrouping: false, maximumFractionDigits: 2 });
const noon = day => Date.parse(day + "T12:00:00Z");
const following = (day, offset) => new Date(noon(day) + 24 * HOUR * offset).toISOString().slice(0,10);
const timeOfDay = t => String(Math.floor(t / 60)).padStart(2,"0") + ":" + String(t % 60).padStart(2,"0");
function span(n) {
  const hours = Math.floor(n / 60), rest = n % 60;
  return [hours && hours + " val.", (rest || !hours) && rest + " min."].filter(Boolean).join(" ");
}
export function journeyDefaults(now = Date.now()) {
  const first = vilnius.format(now);
  const next = Math.ceil(now / HOUR) * HOUR;
  const hour = Number(clock.format(next).slice(0,2));
  const later = hour > 13 || vilnius.format(next) !== first;
  return { first, last: following(first,365), date: later ? following(first,1) : first, hour: later ? 10 : Math.max(10,hour) };
}
function distance(a,b) {
  const rad = x => x * Math.PI / 180;
  const s = Math.sin(rad(b.lat-a.lat)/2)**2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon-a.lon)/2)**2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(s)));
}
export function departureRain(start, rain, now) {
  const issue = Date.parse(rain?.updatedAt);
  if (!Number.isFinite(issue) || issue > now + 300000 || issue < now - 24 * HOUR ||
      start < now || start >= now + 36 * HOUR || !Array.isArray(rain?.slots)) return "";
  const row = rain.slots.find(s => s.time === start);
  if (!Number.isFinite(row?.mm) || row.mm < 0) return "";
  const mm = row.mm > 0 && row.mm < 0.01 ? "mažiau nei 0,01" : precipitation.format(row.mm);
  return `Išvykimo vietoje nuo ${clock.format(start)} iki ${clock.format(start+HOUR)} prognozuojama ${mm} mm kritulių. Prognozė atnaujinta ${ltDate.format(noon(vilnius.format(issue)))} ${clock.format(issue)}.`;
}
export function journeyPlan({from,to,date,hour,duration,rain,now=Date.now()}, solarFor) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(noon(date)) || following(date,0)!==date ||
      ![from,to].every(p=>Number.isFinite(p?.lat) && Number.isFinite(p?.lon)) ||
      !Number.isInteger(hour) || hour<5 || hour>21 || !Number.isInteger(duration) || duration<1 || duration>6) return null;
  // Keep only full minutes of shared daylight. Never round the return limit later.
  // Reference for daytime clock values only, not the instant of local midnight.
  const localMidnight = noon(date) - Number(clock.format(noon(date)).slice(0,2)) * HOUR;
  const endpoints = [from,to].map(point=>{
    const s = solarFor(date,point);
    return {rise:Math.ceil((s.sunrise-localMidnight)/60000),set:Math.floor((s.sunset-localMidnight)/60000)};
  });
  const begin = Math.max(...endpoints.map(row=>row.rise));
  const finish = Math.min(...endpoints.map(row=>row.set));
  if (!Number.isFinite(begin) || !Number.isFinite(finish) || begin>=finish) return null;
  const out = hour*60, end = out+duration*60;
  const before = begin-out, after = finish-end;
  const start = localMidnight+hour*HOUR;
  const when = start<now ? "Pasirinkta valanda jau praėjo. " : "";
  const fit = before<=0 && after>=0;
  const outcome = fit
    ? (after ? `Iki ankstesnio saulėlydžio ${start<now?"liko":"liks"} ${span(after)}` : "Grįžimas sutampa su saulėlydžiu.")
    : before>0 ? `Pradžia per anksti. Vėlesnis saulėtekis ${timeOfDay(begin)}.`
    : `Grįžimas ${span(-after)} po ankstesnio saulėlydžio.`;
  const latest = finish-duration*60;
  const limit = latest<begin ? "Visai išvykai šviesaus laiko nepakanka." :
    `Vėliausia pradžia be laiko atsargos ${timeOfDay(latest)}.`;
  const km = distance(from,to);
  return {
    fit, begin, finish, out, end, start, endpoints,
    origin:from.name, destination:to.name, distance:km<0.1?"mažiau nei 100 m":number.format(km)+" km",
    window:timeOfDay(begin)+"–"+timeOfDay(finish),
    sourceHours:timeOfDay(endpoints[0].rise)+"–"+timeOfDay(endpoints[0].set),
    targetHours:timeOfDay(endpoints[1].rise)+"–"+timeOfDay(endpoints[1].set),
    schedule:ltDate.format(noon(date))+" · "+timeOfDay(out)+"–"+timeOfDay(end%1440)+(end>=1440?" (kitą dieną)":""),
    result:when+outcome, latest:limit, rain:departureRain(start,rain,now),
  };
}

// A forecast amount is the water equivalent over a horizontal surface.
// The next six complete hourly intervals exclude a partially elapsed hour.
// Iterate UTC instants, not local clock labels, on daylight saving weekends.
const offsetTime = new Intl.DateTimeFormat("lt-LT", {
  timeZone: zone, hour:"2-digit", minute:"2-digit", hourCycle:"h23", timeZoneName:"shortOffset",
});
function forecastClock(t) {
  const value = clock.format(t);
  return [t - HOUR, t + HOUR].some(near => clock.format(near) === value)
    ? offsetTime.format(t) : value;
}
export function rainWindow(outlook, now = Date.now()) {
  const issue = Date.parse(outlook?.updatedAt);
  if (!Number.isFinite(now) || !Number.isFinite(issue) || now - issue > 24 * HOUR ||
      issue > now + 300000 || !Array.isArray(outlook?.slots)) return null;
  const start = Math.ceil(now / HOUR) * HOUR;
  const end = start + 6 * HOUR;
  const amounts = new Map();
  for (const slot of outlook.slots) {
    if (!Number.isInteger(slot?.time) || slot.time < start || slot.time >= end) continue;
    if (slot.time % HOUR || amounts.has(slot.time) || !Number.isFinite(slot.mm) || slot.mm < 0) return null;
    amounts.set(slot.time, slot.mm);
  }
  let mm = 0;
  for (let time = start; time < end; time += HOUR) {
    if (!amounts.has(time)) return null;
    mm += amounts.get(time);
  }
  if (!waterAmount(1, mm)) return null;
  const stamp = t => ltDate.format(noon(vilnius.format(t))) + " " + forecastClock(t);
  const until = vilnius.format(end) === vilnius.format(start) ? forecastClock(end) : stamp(end);
  return { mm, start, end, interval: `${stamp(start)} iki ${until}`, issue: stamp(issue) };
}

export function waterAmount(area, mm) {
  if (!Number.isFinite(area) || area < 0.1 || area > 10000 ||
      !Number.isFinite(mm) || mm < 0 || mm > 2000) return null;
  const litres = area * mm;
  const show = value => value > 0 && value < 0.01 ? "<0,01" : precipitation.format(value);
  return { litres, label: `${show(mm)} mm × ${show(area)} m² ≈ ${show(litres)} l` };
}
