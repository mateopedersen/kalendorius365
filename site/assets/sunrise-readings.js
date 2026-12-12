import { solarFor, solarPositionAt } from "./phase-5-6-8-core.js";
import { TZ } from "./calendar.js";

const dateLabel = new Intl.DateTimeFormat("lt-LT", {
  timeZone: "UTC", year: "numeric", month: "long", day: "numeric",
});
const timeLabel = new Intl.DateTimeFormat("lt-LT", {
  timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export const sunDateLabel = date => dateLabel.format(new Date(`${date}T12:00:00Z`));
export const sunClock = instant => timeLabel.format(instant);
export const daylightLabel = minutes => `${Math.floor(minutes / 60)} val. ${String(minutes % 60).padStart(2, "0")} min.`;

export function dateAfter(date, days) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

export function solarWeek(date, city, first = solarFor(date, city)) {
  const lastDate = "2100-12-31";
  const rows = [];
  let last = first;
  for (let offset = 0; offset < 7; offset++) {
    const day = dateAfter(date, offset);
    if (day > lastDate) break;
    const times = offset === 0 ? first : solarFor(day, city);
    last = times;
    rows.push({
      date: day,
      label: sunDateLabel(day),
      sunrise: sunClock(times.sunrise),
      sunset: sunClock(times.sunset),
      noon: sunClock(times.noon),
      civilStart: sunClock(times.civilStart),
      civilEnd: sunClock(times.civilEnd),
      civilStartAt: new Date(times.civilStart).toISOString(),
      civilEndAt: new Date(times.civilEnd).toISOString(),
      sunriseAt: new Date(times.sunrise).toISOString(),
      sunsetAt: new Date(times.sunset).toISOString(),
      daylight: daylightLabel(times.dayMinutes),
    });
  }
  const difference = last.dayMinutes - first.dayMinutes;
  let comparison = "";
  if (rows.length > 1) {
    comparison = difference === 0
      ? "Pirmąją ir paskutinę lentelės dieną šviesus paros metas trunka vienodai, skaičiuojant minučių tikslumu."
      : `Paskutinę lentelės dieną šviesus paros metas yra ${Math.abs(difference)} min. ${difference > 0 ? "ilgesnis" : "trumpesnis"} nei pirmąją.`;
  }
  return { rows, comparison };
}

// Lithuania has one continuous interval of daylight. Work on whole UTC
// minutes, then format in Europe/Vilnius. A nearest-minute rounding of the
// rise can put the centre of the Sun just below the requested clearance.
export function sunAboveAngle(date, city, angle, times = solarFor(date, city)) {
  if (!Number.isFinite(angle) || angle < 0.1 || angle > 89.9) {
    throw new RangeError("Pasirinkite kampą nuo 0,1° iki 89,9°.");
  }
  const start = Math.ceil(times.sunrise / 60000);
  const end = Math.floor(times.sunset / 60000);
  const at = minute => solarPositionAt(date, minute * 60000, city);
  const height = minute => at(minute).altitude;
  const firstTrue = (lo, hi, test) => {
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (test(mid)) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };
  // A change in solar declination can move the highest sampled point
  // slightly away from clock noon and even from the meridian transit.
  const peak = firstTrue(start, end, m => height(m) >= height(m + 1));
  const max = height(peak);
  if (max < angle) return { max, first: null, last: null };
  const record = (m, firstCrossing) => {
    const instant = m * 60000;
    const offset = firstCrossing
      ? `${Math.round((instant - times.sunrise) / 60000)} min. po saulėtekio`
      : `${Math.round((times.sunset - instant) / 60000)} min. iki saulėlydžio`;
    return { instant, offset, time: sunClock(instant), azimuth: Math.round(at(m).azimuth * 10) / 10 };
  };
  const first = firstTrue(start, peak, m => height(m) >= angle);
  const last = firstTrue(peak + 1, end, m => height(m) < angle) - 1;
  return { max, first: record(first, true), last: record(last, false) };
}

export function horizonAngle(height, distance) {
  if (![height, distance].every(n => Number.isFinite(n) && n > 0)) return null;
  const tenths = Math.ceil(Math.atan2(height, distance) * 1800 / Math.PI - 1e-10);
  return tenths > 899 ? null : Math.max(1, tenths) / 10;
}

// Projection of an upright segment onto level ground, using geometric altitude.
// At Lithuanian latitudes a stable direct shadow cannot occur in the repeated
// or skipped 03:00 hour. From 04:00 the UTC offset is the same as at noon.
export function groundShadow(date, city, wallTime, height) {
  if (!Number.isFinite(height) || height < .1 || height > 100 || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(wallTime)) {
    throw new RangeError("Nurodykite laiką ir aukštį nuo 0,1 iki 100 m.");
  }
  const [hour, minute] = wallTime.split(":").map(Number);
  if (hour < 4) return null;
  const noon = Date.parse(date + "T12:00:00Z");
  const civilHour = Number(sunClock(noon).slice(0, 2));
  const instant = noon + ((hour - civilHour) * 60 + minute) * 60000;
  const { altitude, azimuth } = solarPositionAt(date, instant, city);
  if (altitude < 3) return null;
  const length = height / Math.tan(altitude * Math.PI / 180);
  return { length, altitude, direction: (azimuth + 180) % 360 };
}
