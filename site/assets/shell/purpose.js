import { annual, ingress, series, rest, moon, sun } from "./purpose-core.js";
import { exportICS } from "../ics.js";

function setup(root) {
  const data = JSON.parse(root.dataset.plan);
  const kind = root.dataset.purpose;
  const form = root.querySelector("[data-plan-controls]");
  const answer = root.querySelector("[data-plan-answer]");
  const save = root.querySelector(".lt-plan__save");
  const body = root.querySelector("tbody");
  const headers = Array.from(root.querySelectorAll("thead th"),cell=>cell.textContent);
  const csv = root.querySelector("[data-plan-csv]");
  const ics = root.querySelector("[data-plan-ics]");
  const key = location.pathname.split("/").filter(Boolean).join("-");
  const calculate = {
    capacity: f => annual(data,kind,{start:f.get("start"),end:f.get("end")}),
    windows: f => annual(data,kind,{schedule:Number(f.get("schedule")),minimum:Number(f.get("minimum"))}),
    cycles: f => annual(data,kind,{first:Number(f.get("first")),every:Number(f.get("every")),weekday:Number(f.get("weekday"))}),
    ingress: f => ingress(data,Number(f.get("year")),f.get("zone")),
    series: f => series(data.days,Number(f.get("weekday"))),
    rest: f => rest(data.days,f.get("start")),
    moon: f => moon(data,Number(f.get("minimum")),f.get("view")==="all"),
    sun: f => sun(data,f.get("start"),Number(f.get("length")))
  };
  let current;
  function download(text, type, name) {
    try {
      globalThis.Calendar365Downloads.save(text, name, type);
    } catch (error) {
      answer.textContent = error.message;
    }
  }
  function refresh() {
    const fields = new FormData(form);
    if (!form.checkValidity()) {
      answer.textContent = kind === "cycles" ? "Pasirinkite savaitę ir intervalą pagal nurodytas ribas." :
        kind === "capacity" ? `Pasirinkite datas nuo ${data.days[0][0]} iki ${data.days[data.days.length-1][0]}.` :
        kind === "ingress" ? "Įveskite metus nuo 1900 iki 2030." : kind === "rest"
        ? `Pasirinkite datą nuo ${data.days[0][0]} iki ${data.days[data.days.length-1][0]}.`
        : "Nurodykite pradžios laiką ir trukmę nuo 1 iki 1440 minučių.";
      body.replaceChildren();
      save.hidden = true;
      current = null;
      return;
    }
    current = calculate[kind](fields);
    const fragment = document.createDocumentFragment();
    for (const row of current.rows) {
      const tr = document.createElement("tr");
      row.forEach((cell,index) => {
        const node = document.createElement(index ? "td" : "th");
        if (!index) node.scope="row";
        node.textContent = cell;
        tr.appendChild(node);
      });
      fragment.appendChild(tr);
    }
    body.replaceChildren(fragment);
    root.querySelector(".lt-plan__scroll").scrollTop = 0;
    answer.textContent = current.answer;
    save.hidden = !(current.csv || current.rows).length;
  }
  form.addEventListener("submit",e => { e.preventDefault(); refresh(); });
  form.addEventListener("input",e => { if (e.target.name !== "summary") refresh(); });
  form.addEventListener("change",e => { if (e.target.name !== "summary") refresh(); });
  form.addEventListener("reset",() => window.setTimeout(refresh,0));
  csv.addEventListener("click",() => {
    if (!current) return;
    const rows = [current.headers || headers, ...(current.csv || current.rows)];
    const text = rows.map(row => row.map(value => '"' + String(value).replace(/"/g,'""') + '"').join(";")).join("\r\n");
    download("\uFEFF" + text + "\r\n","text/csv;charset=utf-8", key + ".csv");
  });
  ics?.addEventListener("click",() => {
    if (!current?.dates?.length) return;
    const title = String(new FormData(form).get("summary")||"").trim() || "Susitikimas";
    const events = current.dates.map(date => ({
      id: "series-" + date + "-" + encodeURIComponent(title),
      title, allDay:true, start:date, end:date, category:0, important:false, repeat:"none",
      description:"Lietuvos švenčių dienos praleistos. Patikrinkite savo tvarkaraštį."
    }));
    download(exportICS(events),"text/calendar;charset=utf-8", key + ".ics");
  });
  refresh();
  form.hidden = false;
}

document.querySelectorAll("[data-purpose][data-plan]").forEach(setup);
