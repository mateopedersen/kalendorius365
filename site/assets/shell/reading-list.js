// Store only stable, public page names. The reader's query, form values,
// selected date and live readings never belong in a bookmark or an export.
const KEY = "kalendorius365:skaitiniai:v1";
const ORIGIN = "https://kalendorius365.lt";
const MAX = 100;
const isRoute = path => typeof path === "string" && path.length <= 420 &&
  /^\/(?:[a-z0-9-]+\/)*$/.test(path) && !path.startsWith("/assets/");
const text = val => val.replace(/\s+/gu, " ").trim();
const normalize = val => val.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function storedPages(value) {
  const data = JSON.parse(value || "[]");
  if (!Array.isArray(data)) throw new TypeError("Invalid reading list");
  const paths = new Set();
  return data.filter(item => {
    if (!isRoute(item?.path) || paths.has(item.path) || typeof item.name !== "string"
        || !item.name.trim() || item.name.length > 260 || /[\u0000-\u001f]/.test(item.name)) return false;
    paths.add(item.path);
    return true;
  }).slice(0, MAX).map(({ path, name }) => ({ path, name }));
}

export function byTitle(pages, query) {
  const words = normalize(query).split(/\s+/u);
  return pages.filter(item => words.every(word => normalize(item.name).includes(word)));
}

function download(filename, lines) {
  const file = new Blob([lines.join("\n\n") + "\n"], { type: "text/plain;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function init() {
  const controls = document.querySelector("[data-reading-controls]");
  if (!controls) return;
  const path = location.pathname;
  if (!isRoute(path)) return;
  const name = text(document.title).replace(/\s*[|–-]\s*Kalendorius365(?:\.lt)?$/i, "").slice(0, 260);
  const save = controls.querySelector("[data-reading-save]");
  const go = controls.querySelector("[data-reading-list]");
  const message = controls.querySelector("[data-reading-feedback]");
  const shelf = document.getElementById("isiminta");
  const feedback = shelf?.querySelector("[data-reading-feedback]");
  const input = shelf?.querySelector("[data-reading-filter]");
  const list = shelf?.querySelector("[data-reading-items]");
  const exportList = shelf?.querySelector("[data-reading-export]");
  const leaf = document.getElementById("skaitytojui");
  const read = () => storedPages(localStorage.getItem(KEY));
  let pages = [];
  let selected = [];

  if (leaf) {
    const take = controls.querySelector("[data-reading-download]");
    take.hidden = false;
    take.addEventListener("click", () => {
      const lines = [...leaf.querySelectorAll("h2,p")].map(e => text(e.textContent));
      const sources = [...leaf.querySelectorAll("p a")].map(a =>
        text(a.textContent) + "\n" + new URL(a.getAttribute("href"), ORIGIN).href);
      download((path.split("/").filter(Boolean).join("-") || "kalendorius") + ".txt",
        [...lines, ...sources, name + "\n" + ORIGIN + path]);
    });
  }

  function showItems() {
    if (!shelf) return;
    selected = byTitle(pages, input.value);
    const nodes = selected.map(({ path: target, name: label }, i) => {
      const row = document.createElement("li");
      const link = document.createElement("a");
      link.textContent = label;
      link.href = target;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Pašalinti";
      remove.setAttribute("aria-label", "Pašalinti iš sąrašo „" + label + "“");
      remove.addEventListener("click", () => {
        if (!change(target, false, feedback)) return;
        const buttons = list.querySelectorAll("button");
        (buttons[Math.min(i, buttons.length - 1)] || (pages.length ? input : shelf)).focus();
      });
      row.append(link, remove);
      return row;
    });
    list.replaceChildren(...nodes);
    shelf.querySelector("[data-reading-summary]").textContent = pages.length
      ? "Rodoma " + selected.length + " iš " + pages.length + "."
      : "Kol kas nieko neįsiminėte. Prie patikusio teksto ar po vietovės prognoze pasirinkite „Įsiminti puslapį“.";
    input.closest("label").hidden = !pages.length;
    exportList.hidden = !selected.length;
    list.hidden = !selected.length;
    if (!selected.length && pages.length) feedback.textContent = "Nerasta. Pabandykite trumpesnį pavadinimą.";
  }

  function refresh() {
    try {
      pages = read();
      const onList = pages.some(row => row.path === path);
      save.setAttribute("aria-pressed", String(onList));
      save.querySelector("span").textContent = onList ? "Pašalinti iš įsimintų" : "Įsiminti puslapį";
      go.textContent = "Įsiminti puslapiai (" + pages.length + ")";
      if (!pages.length && input) input.value = "";
      showItems();
    } catch {
      const error = "Nepavyko perskaityti sąrašo. Patikrinkite naršyklės saugyklos nuostatas.";
      message.textContent = error;
      if (feedback) feedback.textContent = error;
    }
  }

  function change(target, add, status) {
    try {
      const remaining = read().filter(item => item.path !== target);
      if (add && remaining.length >= MAX) {
        status.textContent = "Sąraše telpa " + MAX + " puslapių. Prieš pridėdami naują, pašalinkite nebereikalingą.";
        return false;
      }
      if (add) remaining.unshift({ path, name });
      if (remaining.length) localStorage.setItem(KEY, JSON.stringify(remaining));
      else localStorage.removeItem(KEY);
      if (feedback) feedback.textContent = "";
      message.textContent = "";
      status.textContent = add ? "Įsiminta šioje naršyklėje." : "Nuoroda pašalinta.";
      refresh();
      return true;
    } catch {
      status.textContent = "Sąrašas nepakeistas. Patikrinkite, ar naršyklė leidžia saugoti duomenis.";
      return false;
    }
  }

  save.addEventListener("click", () => change(path, save.getAttribute("aria-pressed") !== "true", message));
  if (shelf) {
    shelf.hidden = false;
    input.addEventListener("input", () => {
      feedback.textContent = "";
      showItems();
    });
    exportList.addEventListener("click", () => {
      if (selected.length) download("mano-puslapiai.txt", selected.map(item => item.name + "\n" + ORIGIN + item.path));
    });
  }
  addEventListener("storage", e => {
    if (e.key === KEY || e.key === null) {
      message.textContent = "";
      if (feedback) feedback.textContent = "";
      refresh();
    }
  });
  addEventListener("pageshow", event => { if (event.persisted) refresh(); });
  refresh();
  controls.hidden = false;
  if (shelf && location.hash === "#isiminta") {
    shelf.focus({ preventScroll:true });
    shelf.scrollIntoView();
  }
}
if (typeof document !== "undefined") init();
