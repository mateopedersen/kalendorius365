// These are personal observation ideas, not scheduled public events or weather forecasts.
// Check the numbers behind each reading against the same ephemeris as the lunar calendar.
import {readFileSync} from "node:fs";
import {Astronomy as A} from "../site/assets/lunar/astronomy-engine.js";

export function appointments(registry, places, clock, dateString) {
  const rows = readFileSync(new URL("../data/editorial/observing.psv", import.meta.url), "utf8");
  const visits = [];
  const months = new Set();
  const cities = new Set();
  for (const line of rows.split(/\r?\n/)) {
    if (!line || line.startsWith("#")) continue;
    const [utc, city, ...pinned] = line.split("|");
    const {name, locative, lat, lon} = registry[city];
    const observer = new A.Observer(lat, lon, 0);
    const start = new Date(utc);
    const end = new Date(start.getTime()+1800000);
    const day = dateString.format(start), month = day.slice(0, 7);
    const weather = places.get(city)?.slug;
    if (!/^20(2[789]|30)-\d\d-\d\d$/.test(day) || day !== dateString.format(end)
        || !weather || months.has(month) || cities.has(city)) {
      throw new Error("Expected one half-hour in a different city each month: "+line);
    }
    function horizon(t, body) {
      const eq = A.Equator(body, t, observer, true, true);
      return A.Horizon(t, observer, eq.ra, eq.dec, "normal");
    }
    for (const at of [start, new Date(+start+900000), end]) {
      if (horizon(at, A.Body.Sun).altitude > -4 || horizon(at, A.Body.Moon).altitude < 11) {
        throw new Error("Check daylight or lunar elevation: "+line);
      }
    }
    const positions = [start, end].flatMap(t => {
      const moon = horizon(t, A.Body.Moon);
      return [Math.round(moon.azimuth)%360, Math.round(moon.altitude)];
    });
    const lit = Math.round(A.Illumination(A.Body.Moon, start).phase_fraction*100);
    if ([...positions,lit].join("|") !== pinned.join("|")) {
      throw new Error("Review observing guide, sky positions changed: "+line);
    }
    months.add(month);
    cities.add(city);
    visits.push({day, city, name, locative, weather, utc, positions, lit,
                 from:clock.format(start), until:clock.format(end)});
  }
  if (visits.length !== 48) throw new Error("Missing observation month");
  return visits.sort((a,b) => a.day.localeCompare(b.day));
}
