const pad = n => String(n).padStart(2, "0");
const clock = value => pad(Math.floor(value / 60)) + ":" + pad(value % 60);

export function series(days, weekday) {
  const matching = days.filter(day => day[1] === weekday);
  const available = matching.filter(day => !day[4]);
  const format = ([date, ,year,week,holiday]) =>
    [date, `${year} / ${pad(week)}`, holiday || "Galima planuoti"];
  return {
    answer: `Tinkamų datų skaičius: ${available.length} iš ${matching.length}. Šventės praleidžiamos.`,
    rows: matching.map(format),
    csv: available.map(format),
    dates: available.map(day => day[0]),
  };
}

// Compare complete intervals only. Exact leave budget, earliest tie-break.
// UTC date keys were derived from Vilnius calendar days at build time.
export function rest(days, start) {
  const slice = days.filter(day => day[0] >= start);
  const best = [null, null, null];
  for (let i = 0; i < slice.length; i++) {
    const leave = [];
    for (let j = i; j < slice.length; j++) {
      if (slice[j][1]) leave.push(slice[j][0]);
      const k = leave.length;
      if (k > 2) break;
      const length = j - i + 1;
      if (!best[k] || best[k][2] < length) {
        best[k] = [k, `${slice[i][0]} – ${slice[j][0]}`, length, leave.join(", ") || "Nereikia"];
      }
    }
  }
  return {
    answer: best[0] ? `Ilgiausia pertrauka be atostogų dienų trunka ${best[0][2]} d.`
      : "Iki laikotarpio pabaigos liko tik darbo dienos.",
    rows: best.filter(Boolean)
  };
}

export function moon(data, minimum, all = false) {
  const groups = Array.from({length:12}, () => []);
  let matches = 0;
  for (const row of data.nights) {
    if (row[2] < minimum || row[4] <= 0) continue;
    matches++;
    groups[Number(row[0].slice(5, 7))-1].push(row);
  }
  const picked = all ? groups.flat() : groups.flatMap(group => group.sort((a,b) => b[2]-a[2]).slice(0, data.month ? 3 : 1));
  const total = all ? `Visi vakarai, kai pasiekiama pasirinkta riba, išrikiuoti pagal datą. Iš viso: ${matches}.` : data.month ? `Ribą pasiekusių vakarų skaičius: ${matches}. Rodome iki trijų aukščiausių padėčių.` :
    `Rodome po vieną vakarą iš kiekvieno tinkamo mėnesio. Tokių mėnesių skaičius: ${picked.length}.`;
  return {
    answer: matches ? total : "Šiuo metu po prieblandos Mėnulis pasirinktos ribos nepasiekia. Pasirinkite mažesnį aukštį arba kitą laiką.",
    rows: picked.map(([date,time,alt,az,lit]) =>
      [date,time,alt.toFixed(2).replace(".", ",")+"°",az+"°",lit+" %"])
  };
}

export function ranges(numbers) {
  const result = [];
  for (const n of numbers) {
    const previous = result[result.length - 1];
    if (previous && n === previous[1] + 1) previous[1] = n;
    else result.push([n,n]);
  }
  return result.map(([a,b]) => a === b ? String(a) : `${a}–${b}`).join(", ") || "Nė vienos";
}

export function sun(data, start, duration) {
  const [hour,minute] = start.split(":").map(Number);
  const from = hour * 60 + minute;
  const end = from + duration;
  if (end > 1440) return {
    answer:"Išvyka tęstųsi po vidurnakčio. Tamsoje praleistumėte bent dalį laiko. Pasirinkite ankstesnę pradžią arba trumpesnę trukmę.",
    rows:[]
  };
  const months = "Sausis Vasaris Kovas Balandis Gegužė Birželis Liepa Rugpjūtis Rugsėjis Spalis Lapkritis Gruodis".split(" ");
  const csv = [];
  const rows = data.months.map((times, m) => {
    const fits = [];
    times.forEach(([rise,setting],d) => {
      if (from < rise || end > setting) return;
      fits.push(d+1);
      csv.push([`2027-${pad(m+1)}-${pad(d+1)}`,start,clock(end),clock(rise),clock(setting)]);
    });
    return [months[m], fits.length, ranges(fits)];
  });
  return {
    answer: `${data.where} nuo ${start} iki ${clock(end)} šviesu tiek dienų per metus: ${csv.length} iš 365.`,
    rows, csv, headers: ["Data","Pradžia","Pabaiga","Nuo pirmos visos minutės","Iki paskutinės visos minutės"]
  };
}

export function ingress(data,year,zone) {
  if (!Number.isInteger(year) || year < 1900 || year > 2030 || !["utc","local"].includes(zone)) {
    throw new RangeError("Neteisingi metai arba laiko juosta.");
  }
  const utc=zone === "utc";
  const label=utc ? "UTC" : "Lietuvos laiku";
  const stamp=pair=>new Date(pair[utc ? 1 : 0]*60000).toISOString().slice(0,16).replace("T"," ");
  const from=year-1900;
  const rows=data.spans
    ? data.spans.slice(from,from+4).map(pair=>pair.map(stamp))
    : data.years[from].map((t,i)=>[data.names[i],stamp(t)]);
  const answer=data.spans ? `${data.name} · ${label} nuo ${year} m.` : `${year} m. · ${label}`;
  const headers=data.spans
    ? ["Ženklas", "Ženklo pradžia ("+label+")", "Kito ženklo pradžia ("+label+")"]
    : ["Ženklas", "Pradžia ("+label+")"];
  return {answer,rows,headers,csv:data.spans ? rows.map(r=>[data.name,...r]) : rows};
}

export function annual(data,kind,values) {
  if (kind==="cycles") {
    const {first,every,weekday}=values;
    const rows=[];
    let overlaps=0;
    if (![first,every,weekday].every(Number.isInteger) || every<1 || first<1 || weekday<1 || weekday>7)
      throw new RangeError("Patikrinkite savaitės numerį ir pasikartojimą.");
    for(let i=first; i<=data.days.length/7; i+=every) {
      const day=data.days[(i-1)*7+weekday-1];
      if (data.holidays[day]) overlaps++;
      rows.push([i,day,data.holidays[day]||"Galima planuoti"]);
    }
    return {rows,answer:`Pasikartojimų skaičius: ${rows.length}. Su šventėmis sutampa: ${overlaps}.`};
  }
  if (kind==="windows") {
    const {minimum,schedule}=values;
    const rows=data[schedule].filter(row=>row[2]>=minimum);
    return {rows,answer:rows.length
      ? `Bent ${minimum} d. iš eilės, dirbant ${schedule} d. per savaitę. Laikotarpių skaičius: ${rows.length}.`
      : "Tokio ilgio pertraukų nėra. Pasirinkite mažesnį dienų skaičių."};
  }
  if (kind!=="capacity") throw new RangeError("Nežinomas skaičiavimas.");
  const {start,end}=values;
  const days=data.days.filter(([day])=>day>=start && day<=end);
  if(!days.length) return {rows:[], answer:"Pabaiga negali būti ankstesnė už pradžią."};
  const rows=[1,2].map(idx=>{
    const worked=days.filter(day=>day[idx]>0);
    // Saturday belongs only to the six-day pattern. Normal hours for it
    // are 5, not 7. UTC weekday prevents a browser timezone shift.
    const short=worked.filter(day=>day[idx]<(idx===1?8:new Date(day[0]+"T12:00Z").getUTCDay()===6?5:7));
    return [idx===1?"5 d.":"6 d.",worked.length,short.length,worked.reduce((s,d)=>s+d[idx],0)];
  });
  const headers=["Data","Valandos, 5 d. savaitė","Valandos, 6 d. savaitė"];
  return {rows, csv:days, headers,answer:`Abi datos įskaitytos. Lyginamų kalendorinių dienų skaičius: ${days.length}.`};
}
