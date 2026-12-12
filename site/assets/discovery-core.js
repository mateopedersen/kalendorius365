const DAY_MS = 86400000;

// Favorites keep the unversioned route. Navigation and calendar exports must
// always use an internal holiday path, even if the source link is malformed.
export function commemorationPath(path, year) {
  const match = /^\/sventes\/([a-z0-9]+(?:-[a-z0-9]+)*)\/$/.exec(path);
  if (!match) return "/sventes/";
  const slug = encodeURIComponent(match[1]);
  const selected = String(year);
  const suffix = /^\d{4}$/.test(selected) ? "?metai=" + encodeURIComponent(selected) : "";
  return "/sventes/" + slug + "/" + suffix;
}

function validDate(value) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) throw new Error("Patikrinkite datą.");
  const instant = Date.parse(value + "T00:00:00Z");
  if (!Number.isFinite(instant) || new Date(instant).toISOString().slice(0, 10) !== value) throw new Error("Patikrinkite datą.");
  return instant;
}

export function shiftIsoDate(value, amount) {
  return new Date(validDate(value) + amount * DAY_MS).toISOString().slice(0, 10);
}

/** Fold an iCalendar content line without splitting a UTF-8 character. */
export function foldIcsLine(line) {
  const encoder = new TextEncoder();
  let output = "";
  let segment = "";
  let bytes = 0;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) {
      output += segment + "\r\n ";
      segment = "";
      bytes = 1;
    }
    segment += character;
    bytes += size;
  }
  return output + segment;
}

export function thirdFridayOfMay(year) {
  if (!Number.isInteger(year) || year < 1900 || year > 2200) throw new Error("Patikrinkite metus.");
  const first = new Date(Date.UTC(year, 4, 1)).getUTCDay();
  const firstFriday = 1 + ((5 - first + 7) % 7);
  return year + "-05-" + String(firstFriday + 14).padStart(2, "0");
}

function extendSide(boundary, direction, leaveAllowance, holidayDates) {
  let edge = boundary;
  let addedDays = 0;
  let leaveDays = 0;
  const leaveDates = [];
  for (let step = 0; step < 12; step += 1) {
    const next = shiftIsoDate(edge, direction);
    const weekday = new Date(validDate(next)).getUTCDay();
    if (weekday === 0 || weekday === 6 || holidayDates.has(next)) {
      edge = next;
      addedDays += 1;
      continue;
    }
    if (leaveDays >= leaveAllowance) break;
    edge = next;
    addedDays += 1;
    leaveDays += 1;
    leaveDates.push(next);
  }
  return { edge, addedDays, leaveDays, leaveDates };
}

/** Extends a published long weekend with up to five weekday leave days. */
function extendedWeekendCandidates(start, end, maximumLeaveDays = 1, { holidayDates = new Set(), leaveYear = null } = {}) {
  validDate(start);
  validDate(end);
  if (end < start) throw new Error("Laikotarpio pabaiga negali būti ankstesnė už pradžią.");
  if (!Number.isInteger(maximumLeaveDays) || maximumLeaveDays < 0 || maximumLeaveDays > 5) throw new Error("Galima palyginti nuo 0 iki 5 atostogų dienų.");

  const baseDays = Math.round((validDate(end) - validDate(start)) / DAY_MS) + 1;
  const candidates = [];
  for (let beforeBudget = 0; beforeBudget <= maximumLeaveDays; beforeBudget += 1) {
    const afterBudget = maximumLeaveDays - beforeBudget;
    const before = extendSide(start, -1, beforeBudget, holidayDates);
    const after = extendSide(end, 1, afterBudget, holidayDates);
    const candidate = {
      start: before.edge,
      end: after.edge,
      daysOff: baseDays + before.addedDays + after.addedDays,
      leaveDays: before.leaveDays + after.leaveDays,
      leaveDates: [...before.leaveDates, ...after.leaveDates].sort(),
    };
    if (leaveYear && candidate.leaveDates.some(date => !date.startsWith(String(leaveYear) + "-"))) continue;
    candidates.push(candidate);
  }
  return candidates;
}

/** Extends a published break without spending leave on statutory holidays. */
export function recommendExtendedWeekend(start, end, maximumLeaveDays = 1, options = {}) {
  const candidates = extendedWeekendCandidates(start, end, maximumLeaveDays, options);
  candidates.sort((a, b) => b.daysOff - a.daysOff || a.leaveDays - b.leaveDays || a.start.localeCompare(b.start));
  return candidates[0] || { start, end, daysOff: Math.round((validDate(end) - validDate(start)) / DAY_MS) + 1, leaveDays: 0, leaveDates: [] };
}

/** Allocates one annual leave budget across distinct long weekends. */
export function recommendAnnualWeekendPlan(events, maximumLeaveDays = 0, leaveYear = null, options = {}) {
  if (!Array.isArray(events)) throw new Error("Reikia pateikti savaitgalių sąrašą.");
  if (!Number.isInteger(maximumLeaveDays) || maximumLeaveDays < 0 || maximumLeaveDays > 5) {
    throw new Error("Galima paskirstyti nuo 0 iki 5 atostogų dienų.");
  }
  const ordered = events.map((event) => {
    validDate(event.start);
    validDate(event.end);
    if (event.end < event.start) throw new Error("Laikotarpio pabaiga negali būti ankstesnė už pradžią.");
    return { ...event, baseDays: Math.round((validDate(event.end) - validDate(event.start)) / DAY_MS) + 1 };
  }).sort((a, b) => a.start.localeCompare(b.start));
  const memo = new Map();

  function bestPlan(index, remaining, lastEnd) {
    if (index >= ordered.length || remaining === 0) return { recommendations: [], leaveDays: 0, extraDays: 0, restDays: 0 };
    const key = index + "|" + remaining + "|" + lastEnd;
    if (memo.has(key)) return memo.get(key);
    const event = ordered[index];
    let best = bestPlan(index + 1, remaining, lastEnd);
    for (let allowance = 1; allowance <= remaining; allowance += 1) {
      for (const recommendation of extendedWeekendCandidates(event.start, event.end, allowance, { ...options, leaveYear })) {
      if (recommendation.leaveDays === 0 || recommendation.start <= lastEnd) continue;
      if (leaveYear && !recommendation.leaveDates.every((date) => date.startsWith(String(leaveYear) + "-"))) continue;
      const next = bestPlan(index + 1, remaining - recommendation.leaveDays, recommendation.end);
      const current = {
        recommendations: [{ ...event, ...recommendation, extraDays: recommendation.daysOff - event.baseDays }, ...next.recommendations],
        leaveDays: recommendation.leaveDays + next.leaveDays,
        extraDays: recommendation.daysOff - event.baseDays + next.extraDays,
        restDays: recommendation.daysOff + next.restDays,
      };
      if (current.extraDays > best.extraDays ||
        (current.extraDays === best.extraDays && current.leaveDays < best.leaveDays) ||
        (current.extraDays === best.extraDays && current.leaveDays === best.leaveDays &&
          current.recommendations.map((item) => item.start).join(",") < best.recommendations.map((item) => item.start).join(","))) best = current;
    }
    }
    memo.set(key, best);
    return best;
  }

  return bestPlan(0, maximumLeaveDays, "");
}
