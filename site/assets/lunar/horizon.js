import { Astronomy as A } from "./astronomy-engine.js";
import { noonInVilnius, ZONE } from "./lunar-engine.js";

const hour = 3600000;
const day = 24 * hour;
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: ZONE, hourCycle: "h23", hour: "2-digit", minute: "2-digit"
});
const points = ["šiaurė", "šiaurės rytai", "rytai", "pietryčiai", "pietūs", "pietvakariai", "vakarai", "šiaurės vakarai"];

export function civilBounds(date) {
  // In Lithuania in 2027–30 the clock changes before noon but never after.
  // Use the previous day's offset at the start, and today's at the end.
  const noon = +noonInVilnius(date);
  const previous = new Date(Date.parse(date + "T12:00Z") - day).toISOString().slice(0, 10);
  const start = +noonInVilnius(previous) + 12 * hour;
  const end = noon + 12 * hour;
  return { start, end, hours: (end - start) / hour };
}

function pointAt(instant, observer, bounds) {
  const d = new Date(instant);
  const eq = A.Equator(A.Body.Moon, d, observer, true, true);
  const azimuth = Math.round(A.Horizon(d, observer, eq.ra, eq.dec).azimuth) % 360;
  const rounded = Math.round(instant / 60000) * 60000;
  // Keep an event that rounds across midnight on its original civil day.
  const time = rounded >= bounds.end ? "24:00" : clock.format(rounded);
  const localHour = Number(clock.format(instant).slice(0, 2));
  const utcOffset = (localHour - d.getUTCHours() + 24) % 24;
  return { time, utcOffset, instant: d.toISOString(), azimuth, direction: points[Math.round(azimuth / 45) % 8] };
}

export function moonCrossings(date, latitude, longitude) {
  const observer = new A.Observer(latitude, longitude, 0);
  const bounds = civilBounds(date);
  function events(direction) {
    const found = [];
    // The Moon may never cross in one direction in a civil day. On a
    // 25-hour day there can even be a second event of the same kind.
    let cursor = bounds.start - 1000;
    while (cursor < bounds.end) {
      const match = A.SearchRiseSet(A.Body.Moon, observer, direction,
        new Date(cursor), (bounds.end - cursor) / day);
      if (!match || +match.date >= bounds.end) break;
      const instant = +match.date;
      if (!Number.isFinite(instant) || instant < cursor) throw new Error("Netinkamas Mėnulio laikas");
      if (instant >= bounds.start) found.push(pointAt(instant, observer, bounds));
      if (bounds.end - instant < 20 * hour) break;
      cursor = instant + 60000;
    }
    return found;
  }
  return { date, hours: bounds.hours, rise: events(1), set: events(-1) };
}

export function crossingSummary(events, hours) {
  if (!events.length) return { time: "Nėra", bearing: "Šią parą" };
  return {
    time: events.map(e => e.time + (hours === 24 ? "" : " (UTC+" + e.utcOffset + ")")).join(", "),
    bearing: events.map(e => e.azimuth + "° · " + e.direction).join(", ")
  };
}

export function moonTableCSV(dates, place) {
  const header = "Data;Miestas;Įvykis;Lietuvos laikas;Poslinkis val. nuo UTC;Azimutas (°);Kryptis";
  const rows = [header];
  for (const date of dates) {
    const { rise, set } = moonCrossings(date, place.lat, place.lon);
    for (const [kind, events] of [["Patekėjimas", rise], ["Nusileidimas", set]]) {
      if (!events.length) rows.push([date, place.name, kind, "Nėra", "", "", ""].join(";"));
      for (const e of events) rows.push([date, place.name, kind, e.time, e.utcOffset, e.azimuth, e.direction].join(";"));
    }
  }
  return "\uFEFF" + rows.join("\r\n") + "\r\n";
}

// Resolve the wall clock in Lithuania, irrespective of the viewer's timezone.
// A local minute can occur zero times (spring), once, or twice (autumn).
export function moonPositions(date, time, latitude, longitude) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new RangeError("Netinkamas laikas");
  const {start, end} = civilBounds(date);
  const observer = new A.Observer(latitude, longitude, 0);
  const wall = Date.parse(date + "T" + time + ":00Z");
  const result = [];
  for (const offset of [3, 2]) {
    const instant = new Date(wall - offset * hour);
    if (+instant < start || +instant >= end || clock.format(instant) !== time) continue;
    const position = body => {
      const eq = A.Equator(body, instant, observer, true, true);
      return A.Horizon(instant, observer, eq.ra, eq.dec, "normal");
    };
    const moon = position(A.Body.Moon);
    const azimuth = Math.round(moon.azimuth) % 360;
    result.push({
      offset, azimuth, direction: points[Math.round(azimuth / 45) % 8],
      altitude: +moon.altitude.toFixed(1),
      illumination: Math.round(A.Illumination(A.Body.Moon, instant).phase_fraction * 100),
      solarAltitude: +position(A.Body.Sun).altitude.toFixed(1)
    });
  }
  return result;
}
