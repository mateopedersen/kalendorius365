import { moonCrossings, moonPositions, crossingSummary, moonTableCSV } from "./horizon.js";

export function setupHorizon(scope) {
  const root = scope.querySelector("#menulio-horizontas");
  if (!root) return null;
  const find = selector => root.querySelector(selector);
  const city = find("[data-horizon-city]");
  const picker = find("[data-horizon-date]");
  const rows = Array.from(root.querySelectorAll("[data-horizon-day]"));
  const dates = rows.map(row => row.dataset.horizonDay);
  const selected = scope.querySelector("[data-selected-date]");
  const grid = scope.querySelector(".lunar-month-table");
  const selectDate = date => {
    selected.value = date;
    selected.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const sample = find("[data-try-horizon]");
  const sheet = find(".moon-crossings__month");
  const heading = find("[data-horizon-heading]");
  const exportButton = find("[data-horizon-save]");
  const query = new URL(location.href).searchParams;
  const month = new Intl.DateTimeFormat("lt-LT", {
    timeZone: "UTC", year: "numeric", month: "long"
  });
  const label = new Intl.DateTimeFormat("lt-LT", {
    timeZone: "UTC", year: "numeric", month: "long", day: "numeric"
  });
  const clock = find("[data-moment-clock]");
  const results = find("[data-moment-result]");
  const slot = find("[data-moment]");
  const examples = find(".moon-when__examples");
  const storedTime = query.get("laikas");
  if (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(storedTime)) clock.value = storedTime;
  const storedCity = query.get("miestas");
  if (Array.from(city.options).some(o => o.value === storedCity)) city.value = storedCity;
  // A manually entered day takes precedence over the URL on slow connections.
  const initialDate = selected.value !== selected.defaultValue && dates.includes(selected.value)
    ? selected.value : dates.includes(query.get("data")) ? query.get("data") : selected.value;
  const place = () => {
    const option = city.selectedOptions[0];
    return { name: option.textContent, lat: Number(option.dataset.lat), lon: Number(option.dataset.lon) };
  };
  let rowsCity = city.value === "vilnius" ? city.value : null;
  let cacheCity, renderedDay;
  const cache = new Map();
  function at(date) {
    if (cacheCity !== city.value) {
      cache.clear();
      cacheCity = city.value;
    }
    if (!cache.has(date)) {
      const { lat, lon } = place();
      cache.set(date, moonCrossings(date, lat, lon));
    }
    return cache.get(date);
  }
  function updateTable() {
    if (!sheet.open || city.value === rowsCity) return;
    for (const row of rows) {
      const result = at(row.dataset.horizonDay);
      row.cells[1].textContent = crossingSummary(result.rise, result.hours).time;
      row.cells[2].textContent = crossingSummary(result.set, result.hours).time;
    }
    rowsCity = city.value;
  }
  function updatePosition(date) {
    results.replaceChildren();
    if (!clock.value || !clock.validity.valid) {
      results.textContent = "Pasirinkite valandą ir minutes.";
      return;
    }
    const {lat, lon} = place();
    const readings = moonPositions(date, clock.value, lat, lon);
    if (!readings.length) {
      results.textContent = "Šią naktį laikrodis pasukamas iš 03:00 į 04:00. Pasirinkite kitą laiką.";
      return;
    }
    if (readings.length === 2) results.textContent = "Šią naktį pasirinkta valanda kartojasi.";
    for (const row of readings) {
      const group = document.createElement("div");
      group.className = "moon-when__row";
      const ring = document.createElement("span");
      ring.className = "moon-when__dial";
      ring.setAttribute("aria-hidden", "true");
      ring.style.setProperty("--bearing", row.azimuth + "deg");
      ring.textContent = "Š";
      const copy = document.createElement("div");
      const title = document.createElement("strong");
      const height = row.altitude.toFixed(1).replace(".", ",");
      const moment = readings.length > 1 ? clock.value + " (UTC+" + row.offset + ")" : clock.value;
      title.textContent = moment + " · " + (row.altitude < 0 ? "Centras žemiau horizonto" : row.direction)
        + " · " + height + "°";
      const line = document.createElement("p");
      line.textContent = "Azimutas " + row.azimuth + "°. Apšviesta " + row.illumination
        + " % disko." + (row.solarAltitude > 0 ? " Saulė virš horizonto." : "");
      copy.append(title, line);
      group.append(ring, copy);
      results.append(group);
    }
  }
  function refresh(date, persist = true) {
    if (!dates.includes(date)) return;
    const result = at(date);
    const d = new Date(date + "T12:00:00Z");
    picker.value = date;
    renderedDay = date;
    const { name } = place();
    heading.textContent = name + " · " + label.format(d);
    find("[data-horizon-caption]").textContent = name + " · " + month.format(d);
    for (const key of ["rise", "set"]) {
      const summary = crossingSummary(result[key], result.hours);
      find("[data-horizon-" + key + "]").textContent = summary.time;
      find("[data-bearing-" + key + "]").textContent = summary.bearing;
    }
    find("[data-horizon-solar]").href = "/saule/" + encodeURIComponent(city.value) + "/?data=" + date;
    for (const row of rows) {
      if (row.dataset.horizonDay === date) row.setAttribute("aria-current", "date");
      else row.removeAttribute("aria-current");
    }
    updateTable();
    updatePosition(date);
    if (persist) {
      const url = new URL(location.href);
      url.searchParams.set("miestas", city.value);
      url.searchParams.set("data", date);
      if (clock.value && clock.value !== clock.defaultValue) url.searchParams.set("laikas", clock.value);
      else url.searchParams.delete("laikas");
      if (url.href !== location.href) history.replaceState(history.state, "", url);
    }
  }
  sheet.addEventListener("toggle", updateTable);
  city.addEventListener("change", () => refresh(picker.value));
  picker.addEventListener("change", () => selectDate(picker.value));
  clock.addEventListener("change", () => refresh(picker.value));
  for (const option of examples.querySelectorAll("[data-moment-day]")) {
    option.addEventListener("click", () => {
      const {momentCity, momentDay, momentTime} = option.dataset;
      city.value = momentCity;
      clock.value = momentTime;
      selectDate(momentDay);
      // The day might be unchanged, but the place/time can still be new.
      refresh(momentDay);
      const target = slot.querySelector("h3");
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "center" });
    });
  }
  sample.addEventListener("click", () => {
    selectDate(sample.dataset.tryHorizon);
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: "center" });
  });
  exportButton.addEventListener("click", () => {
    const filename = "menulio-laikai-" + dates[0].slice(0, 7) + "-" + city.value + ".csv";
    globalThis.Calendar365Downloads.save(moonTableCSV(dates, place()), filename, "text/csv;charset=utf-8");
  });
  find(".moon-crossings__choices").hidden = false;
  sample.hidden = false;
  exportButton.hidden = false;
  // Synchronize clicks, arrow keys and the native date picker after the
  // calendar resolves the choice. Texture redraws must never reset the day.
  const observer = new MutationObserver(() => {
    const date = grid.querySelector('[data-lunar-date][aria-pressed="true"]')?.dataset.lunarDate;
    if (date && date !== renderedDay) refresh(date);
  });
  observer.observe(grid, { attributes: true, subtree: true, attributeFilter: ["aria-pressed"] });
  selected.addEventListener("change", () => {
    if (!dates.includes(selected.value)) selected.value = picker.value;
  });
  const current = dates.includes(initialDate) ? initialDate : dates[0];
  refresh(current, selected.value !== selected.defaultValue);
  slot.hidden = false;
  examples.hidden = false;
  if (selected.value !== current) selectDate(current);
}
