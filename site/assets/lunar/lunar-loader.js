const scope = document.querySelector(".lunar-app");
const interactiveControl = "[data-lunar-date], [data-all-ics], [data-event-ics], .lunar-preview-button, [data-print-image]";
let modulePromise;
let moduleLoaded = false;

function loadLunarTools() {
  if (moduleLoaded) return Promise.resolve(true);
  modulePromise ||= import("./lunar.js").then(() => {
    moduleLoaded = true;
    const panel = scope.querySelector("#menulio-horizontas");
    if (panel instanceof Element) {
      // The calendar and its downloads must remain usable if the optional
      // location tool cannot load. It reads the calendar's selected day.
      import("./horizon-panel.js").then(({setupHorizon}) => setupHorizon(scope)).catch(() => {
        const note = panel.querySelector("[data-horizon-status]");
        if (note) note.hidden = false;
      });
    }
    return true;
  }).catch(() => {
    modulePromise = undefined;
    const phase = scope?.querySelector("[data-live-phase]");
    if (phase) phase.textContent = "Vaizdas šiuo metu nepasiekiamas";
    return false;
  });
  return modulePromise;
}

if (scope) {
  if (scope.querySelector("#menulio-horizontas") && new URL(location.href).searchParams.has("data")) loadLunarTools();
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        loadLunarTools();
      }
    });
    for (const target of scope.querySelectorAll(".lunar-selected, [data-live-moon], #menulio-horizontas")) {
      observer.observe(target);
    }
  } else {
    window.setTimeout(loadLunarTools, 5000);
  }

  scope.addEventListener("pointerover", (event) => {
    if (event.target instanceof Element && event.target.closest(interactiveControl)) loadLunarTools();
  }, { passive: true });

  scope.addEventListener("focusin", (event) => {
    if (event.target instanceof Element && (event.target.closest(interactiveControl) || event.target.matches("[data-selected-date]"))) loadLunarTools();
  });

  scope.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target.closest(interactiveControl) : null;
    if (!target || moduleLoaded) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    loadLunarTools().then((loaded) => {
      if (!loaded) return;
      target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
    });
  }, true);

  scope.addEventListener("keydown", (event) => {
    if (moduleLoaded || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    if (!(event.target instanceof Element) || !event.target.closest("[data-lunar-date]")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const key = event.key;
    loadLunarTools().then((loaded) => {
      if (loaded) event.target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
  }, true);

  scope.addEventListener("change", (event) => {
    if (moduleLoaded || !(event.target instanceof Element) || !event.target.matches("[data-selected-date]")) return;
    event.stopImmediatePropagation();
    const target = event.target;
    loadLunarTools().then((loaded) => {
      if (loaded) target.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }, true);
}

// The two-date comparison works even when a texture or the astronomy module is unavailable.
const pair = scope?.querySelector("[data-pair-select]")?.closest(".lunar-pair-tool");
if (pair) {
  const dates = new Map();
  for (const b of scope.querySelectorAll("[data-lunar-date]")) {
    dates.set(b.dataset.lunarDate, {
      date: b.dataset.lunarDate, pct: b.dataset.noonPct,
      phase: b.dataset.stage, image: b.querySelector("img").src,
    });
  }
  const format = new Intl.DateTimeFormat("lt-LT", { timeZone: "UTC", month: "long", day: "numeric" });
  const items = Array.from(pair.querySelectorAll("[data-sample-day]"));
  const controls = items.map(c => c.querySelector("select"));
  const reset = pair.querySelector("[data-pair-reset]");
  const reflect = () => {
    const selected = controls.map(c => dates.get(c.value));
    for (const [i, frame] of items.entries()) {
      frame.querySelector("strong").textContent = selected[i].pct + " %";
      frame.querySelector("span").textContent = selected[i].phase;
      frame.querySelector("img").src = selected[i].image;
    }
    const [a, b] = selected;
    // Compare the displayed tenths, not more precise values hidden from the reader.
    const difference = Math.abs(Number(b.pct.replace(",", ".")) - Number(a.pct.replace(",", ".")));
    const number = difference.toFixed(1).replace(".", ",");
    pair.querySelector("output").textContent = a.date === b.date
      ? "Pasirinkote tą pačią datą."
      : difference < 0.05 ? "Suapvalintos reikšmės sutampa."
      : "Skirtumas procentiniais punktais – " + number + ".";
    reset.disabled = items.every((item, i) => item.dataset.sampleDay === selected[i].date);
  };
  for (const [idx, control] of controls.entries()) {
    for (const key of dates.keys()) {
      control.add(new Option(format.format(new Date(key + "T12:00:00Z")), key));
    }
    control.value = items[idx].dataset.sampleDay;
    control.addEventListener("change", reflect);
    control.hidden = false;
  }
  reset.onclick = () => {
    controls.forEach((c, i) => { c.value = items[i].dataset.sampleDay; });
    reflect();
    controls[0].focus();
  };
  reflect();
  items.forEach(item => { item.querySelector("time").hidden = true; });
  pair.querySelector(".lunar-pair-actions").hidden = false;
}
