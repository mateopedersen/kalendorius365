// Compare calendar dates, not array positions. This accepts actual daily
// forecasts only. Normals and the long-range calendar have different units.
function datedDays(data, first) {
  if (data?.stale || !["MET Norway", "LHMT / Meteo LT", "Visual Crossing Weather"].includes(data?.source) ||
      !Array.isArray(data.days) || data.days[0]?.datetime !== first || !/^\d{4}-\d\d-\d\d$/.test(first)) return new Map();
  const start = Date.parse(first + "T12:00:00Z");
  if (!Number.isFinite(start) || new Date(start).toISOString().slice(0, 10) !== first) return new Map();
  const end = new Date(start + 14 * 86400000).toISOString().slice(0, 10);
  const days = new Map();
  for (const day of data.days) {
    const date = day?.datetime;
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || date < first || date > end ||
        day.climate || day.stats || day.normal || (day.source && !["fcst","comb"].includes(day.source))) continue;
    const parsed = Date.parse(date + "T12:00:00Z");
    if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== date) continue;
    if (Number.isFinite(day.tempmin) && Number.isFinite(day.tempmax) && day.tempmin <= day.tempmax) days.set(date,day);
  }
  return days;
}

export function commonDays(left, right, today) {
  const a = datedDays(left, today), b = datedDays(right, today);
  return [...a.keys()].filter(date => b.has(date)).sort().map(date => [date, a.get(date), b.get(date)]);
}

// Local clock labels can be repeated in October. Match actual instants.
export function commonHours(days, now = Date.now()) {
  const start = Math.floor(now / 3600000) * 3600;
  function column(i) {
    const slots = new Map();
    for (const row of days) {
      if (!Array.isArray(row[i].hours)) continue;
      for (const h of row[i].hours) {
        if (!Number.isInteger(h?.datetimeEpoch) || h.datetimeEpoch < start || h.datetimeEpoch >= start + 12 * 3600 ||
            !Number.isFinite(h.temp) || (h.source && h.source !== "fcst")) continue;
        slots.set(h.datetimeEpoch,h);
      }
    }
    return slots;
  }
  const a = column(1), b = column(2);
  return [...a.keys()].filter(t => b.has(t)).sort((x,y) => x-y).map(t => [t,a.get(t),b.get(t)]);
}

export function setupComparison(root, { enableSearch, currentDate, formatDay, slug, load, measure, wind }) {
  const panel = root.querySelector("#palyginti");
  if (!panel) return () => {};
  const field = selector => panel.querySelector("[data-pair-" + selector + "]");
  const tools = field("tools"), base = field("base"), result = field("result");
  if (!tools || !base || !result) return () => {};
  const form = tools.querySelector("form");
  const status = field("status"), metric = field("metric"), output = field("data");
  const period = field("period");
  const localTime = new Intl.DateTimeFormat("lt-LT", {timeZone:"Europe/Vilnius",day:"numeric",month:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  const localOffset = new Intl.DateTimeFormat("lt-LT", {timeZone:"Europe/Vilnius",timeZoneName:"shortOffset"});
  const destination = field("other"), reference = field("credits");
  let generation = 0, saved, rows = [], pending = false, expires = 0;
  const node = (tag, value) => {
    const el = document.createElement(tag);
    if (value !== undefined) el.textContent = value;
    return el;
  };
  const range = day => measure(day.tempmin) + " … " + measure(day.tempmax);
  const displays = {
    temperature: ["Žemiausia ir aukščiausia paros temperatūra (°C)", range],
    rain: ["Prognozuojamas paros kritulių kiekis (mm)", day => measure(day.precip)],
    gust: ["Stipriausi prognozuojami vėjo gūsiai (m/s)", day => wind(day.windgust).replace(/ m\/s$/, "")],
  };

  function render() {
    if (!saved || !rows.length) return;
    const hourly = period.value === "hours";
    const entries = hourly ? commonHours(rows) : rows;
    let [caption, display] = displays[metric.value];
    if (hourly) {
      caption = {temperature:"Oro temperatūra (°C)",rain:"Krituliai per valandą (mm)",gust:"Vėjo gūsiai (m/s)"}[metric.value];
      if (metric.value === "temperature") display = hour => measure(hour.temp);
    }
    status.textContent = hourly ? "Artimiausios 12 valandų Lietuvos laiku. Matote tik abiem vietovėms pateiktas valandas." :
      "Rodomos tik abiem vietovėms paskelbtos prognozės. Bendrų datų skaičius – " + rows.length + ".";
    if (!entries.some(([,a,b]) => display(a) !== "–" || display(b) !== "–")) {
      output.replaceChildren(node("p","Šiam laikotarpiui pasirinkto rodmens nėra. Pakeiskite laikotarpį arba rodmenį."));
      return;
    }
    const table = node("table");
    table.createCaption().textContent = caption;
    const header = table.createTHead().insertRow();
    for (const name of [hourly ? "Laikas" : "Data", base.textContent, saved.name]) {
      const cell = node("th",name);
      cell.scope = "col";
      header.append(cell);
    }
    const body = table.createTBody();
    const labels = entries.map(([date]) => hourly ? localTime.format(date * 1000) : formatDay(date));
    for (const [i,[date,a,b]] of entries.entries()) {
      const row = body.insertRow();
      const day = node("th");
      let label = labels[i];
      if (hourly && labels.indexOf(label) !== labels.lastIndexOf(label)) {
        label += " " + localOffset.formatToParts(date * 1000).find(p => p.type === "timeZoneName").value;
      }
      const when = node("time",label);
      when.dateTime = hourly ? new Date(date * 1000).toISOString() : date;
      day.scope = "row";
      day.append(when);
      row.append(day,node("td",display(a)),node("td",display(b)));
    }
    output.replaceChildren(table);
  }

  function clear() {
    generation++;
    saved = undefined;
    rows = [];
    pending = false;
    result.hidden = true;
    status.textContent = "";
    for (const a of panel.querySelectorAll("[data-pair-target]")) a.removeAttribute("aria-current");
  }

  async function compare(target, name, refresh = false) {
    if (!/^(?:savivaldybes\/)?[a-z0-9-]+$/.test(target)) return;
    if (!refresh) clear();
    if (target === slug) {
      status.textContent = "Šią vietovę jau atvėrėte. Pasirinkite kitą vietovę.";
      return;
    }
    const ticket = ++generation;
    const date = currentDate();
    saved = {target,name,date};
    pending = true;
    for (const a of panel.querySelectorAll("[data-pair-target]")) {
      if (a.dataset.pairTarget === target) a.setAttribute("aria-current","true");
    }
    if (!refresh || rows[0]?.[0] !== date) {
      result.hidden = true;
      status.textContent = "Įkeliama antros vietovės prognozė…";
    }
    try {
      const [a,b] = await Promise.all([load(slug),load(target)]);
      if (generation !== ticket) return;
      if (date !== currentDate()) {
        pending = false;
        return compare(target, name);
      }
      rows = commonDays(a,b,date);
      if (!rows.length) throw Error("No matching forecast days");
      render();
      reference.textContent = (a.source === b.source ? "Abiejų prognozių šaltinis – " + a.source :
        "Šaltiniai pagal stulpelius – " + a.source + " ir " + b.source) +
        ". Brūkšnys reiškia, kad rodmuo nepateiktas. Klimato vidurkiai neįtraukti.";
      destination.href = "/orai/" + target + "/";
      destination.textContent = "Visa prognozė · " + name;
      result.hidden = false;
      expires = Date.now() + 180000;
    } catch {
      if (generation !== ticket) return;
      result.hidden = true;
      rows = [];
      const link = node("a", name);
      link.href = "/orai/" + target + "/";
      status.replaceChildren("Šiuo metu trūksta naujų duomenų palyginimui. Atsiverskite vietovę atskirai – ",link,".");
      expires = Date.now() + 180000;
    } finally {
      if (generation === ticket) pending = false;
    }
  }

  enableSearch(form, place => {
    void compare(place.slug, [place.name, place.district].filter(Boolean).join(" · "));
  });
  form.addEventListener("input", clear);
  for (const anchor of panel.querySelectorAll("[data-pair-target]")) {
    anchor.addEventListener("click", event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      form.reset();
      form.querySelector("ul").hidden = true;
      form.querySelector("[role=status]").hidden = true;
      void compare(anchor.dataset.pairTarget,anchor.dataset.pairName);
    });
  }
  metric.addEventListener("change",render);
  period.addEventListener("change",render);
  tools.hidden = false;
  function refresh() {
    if (saved && panel.open && !pending && !document.hidden &&
        (saved.date !== currentDate() || expires <= Date.now())) void compare(saved.target, saved.name,true);
  }
  panel.addEventListener("toggle",refresh);
  return refresh;
}
