"""Local Moon rising/setting examples. Printed times are checked against the same civil records."""
from datetime import date, timedelta
from html import escape
from functools import lru_cache
import json
import re

from core import GENITIVE, ROOT
from observations import TWILIGHT_SOURCE


@lru_cache(maxsize=1)
def cities():
    data = json.loads((ROOT / 'data/astronomy/sun-cities.json').read_text(encoding='utf-8'))
    return ''.join(
        f'<option value="{c["id"]}" data-lat="{c["latitude"]}" data-lon="{c["longitude"]}"'
        f'{" selected" if c["id"] == "vilnius" else ""}>{escape(c["name"])}</option>'
        for c in data['cities']
    )


def examples(years, observations, events):
    notes = {}
    for row in (ROOT / 'data/editorial/moon-horizons.psv').read_text(encoding='utf-8').splitlines():
        key, question, paragraph = row.split('|')
        day = date.fromisoformat(key)
        month = day.year, day.month
        if month in notes or key not in observations or not question.endswith('?'):
            raise ValueError(f'Check the monthly horizon example for {key}')
        allowed = {e['local_time'] for e in events if e['local_date'] == key}
        for d in (key, (day + timedelta(days=1)).isoformat()):
            if d in observations:
                for city in ('vilnius', 'klaipeda'):
                    if d == key:
                        allowed.update(observations[d][city][k] for k in ('sunrise', 'sunset'))
                    for event in ('rise', 'set'):
                        allowed.update(re.findall(r'\d{2}:\d{2}', observations[d][city][event]['time']))
        unknown = set(re.findall(r'\b\d{2}:\d{2}\b', paragraph)) - allowed
        if unknown:
            raise ValueError(f'{key} has unverified times: {unknown}')
        notes[month] = day, question, paragraph
    if set(notes) != {(y, m) for y in years for m in range(1, 13)}:
        raise ValueError('Incomplete monthly horizon guide')
    for i in (1, 2):
        if len({e[i] for e in notes.values()}) != len(notes):
            raise ValueError('Duplicate lunar horizon guide')
    return notes


@lru_cache(maxsize=1)
def observation_times():
    names = {city['id']:city['name'] for city in json.loads(
        (ROOT / 'data/astronomy/sun-cities.json').read_text(encoding='utf-8')
    )['cities']}
    result = {}
    for line in (ROOT / 'data/editorial/moon-hours.psv').read_text(encoding='utf-8').splitlines():
        city, first, t1, _, _, _, second, t2, _, _, _ = line.split('|')
        dates = (date.fromisoformat(first), date.fromisoformat(second))
        key = (dates[0].year, dates[0].month)
        if first[:7] != second[:7] or key in result or (first, t1) >= (second, t2):
            raise ValueError(f'Inconsistent observation dates for {first}')
        buttons = []
        for day, clock in zip(dates, [t1, t2]):
            if not re.fullmatch(r'(?:[01][0-9]|2[0-3]):[0-5][0-9]', clock):
                raise ValueError(f'Invalid time in {line}')
            label = f'{names[city]} · {GENITIVE[day.month-1]} {day.day} d. {clock}'
            buttons.append(f'<button type="button" class="lunar-button" data-moment-day="{day}" '
                           f'data-moment-city="{escape(city)}" data-moment-time="{clock}">{escape(label)}</button>')
        result[key] = ''.join(buttons)
    return result


def panel(note, records):
    example, question, story = note
    month = GENITIVE[example.month - 1]
    city = 'Vilnius'
    first_day, row = records[0]
    details = ''.join(
        f'<div><dt>{label}</dt><dd><strong data-horizon-{code}>{row["vilnius"][code]["time"]}</strong>'
        f'<span data-bearing-{code}>{row["vilnius"][code]["bearing"]}</span></dd></div>'
        for code, label in [('rise', 'Patekėjimas'), ('set', 'Nusileidimas')]
    )
    choices = ''.join(f'<option value="{day}">{month.capitalize()} {int(day[-2:])} d.</option>'
                      for day, _ in records)
    table = ''.join(
        f'<tr data-horizon-day="{day}"><th scope="row"><time datetime="{day}">{int(day[-2:])} d.</time></th>'
        f'<td>{daily["vilnius"]["rise"]["time"]}</td><td>{daily["vilnius"]["set"]["time"]}</td></tr>'
        for day, daily in records
    )
    return f'''<section id="menulio-horizontas" aria-labelledby="horizon-heading" class="lunar-horizon">
<div class="moon-field-note">
<h2 id="horizon-heading">Kada Mėnulis teka ir leidžiasi?</h2>
<h3>{escape(question)}</h3>
<p>{escape(story)}</p>
<button class="lunar-button" type="button" data-try-horizon="{example}" hidden>Rodyti {month} {example.day} d. laikus</button>
{{{{ page.reading_example }}}}
<div class="moon-when__examples" role="group" aria-label="Palyginkite abu stebėjimo laikus" hidden>{observation_times()[example.year, example.month]}</div>
<details><summary>Kaip nustatyti kryptį?</summary>
<p>Azimutą skaičiuokite nuo tikrosios šiaurės pagal laikrodžio rodyklę. Rytai yra ties 90°, pietūs ties 180°, vakarai ties 270°. Skaičiuojame viršutinio disko krašto pasirodymą arba išnykimą ties lygiu horizontu, įvertinę įprastą atmosferos šviesos lūžį. Pastatai ir vietovės reljefas gali užstoti diską.</p>
<p>„Nėra“ reiškia, kad tą vietos parą toks įvykis neįvyksta. Patikrinkite gretimą dieną. Laikas suapvalintas iki minutės. 24:00 žymi tos paros pabaigą. Keičiantis laikui nurodytas ir poslinkis nuo UTC.</p>
<a href="{TWILIGHT_SOURCE}">JAV karinio jūrų laivyno observatorijos (USNO) paaiškinimas</a>
</details>
</div>
<div class="moon-crossings">
<p role="status" data-horizon-status hidden>Nepavyko įkelti miestų pasirinkimo. Lentelėje pateikti Vilniaus laikai.</p>
<div class="moon-crossings__choices" hidden>
<label>Miestas<select data-horizon-city>{cities()}</select></label>
<label>Mėnesio diena<select data-horizon-date>{choices}</select></label>
</div>
<div aria-live="polite" aria-atomic="true">
<h3 data-horizon-heading tabindex="-1">{city} · {example.year} m. {month} 1 d.</h3>
<dl>{details}</dl>
</div>
<p class="lunar-fine">Lietuvos laikas. Ryte gali leistis išvakarėse patekėjęs Mėnulis.</p>
<section class="moon-when" data-moment hidden>
  <h3 tabindex="-1">Mėnulis pasirinktą valandą</h3>
  <label>Laikas Lietuvoje <input aria-describedby="moon-time-note" data-moment-clock type="time" required value="21:00"></label>
  <div data-moment-result role="status" aria-atomic="true"></div>
  <p id="moon-time-note">Aukštis skaičiuojamas iki disko centro. Kryptis matuojama nuo šiaurės. Debesys, medžiai ir pastatai gali užstoti vaizdą.</p>
</section>
<a data-horizon-solar href="/saule/vilnius/?data={first_day}">Saulės laikai tą pačią dieną</a>
<details class="moon-crossings__month">
<summary>Viso mėnesio laikai</summary>
<table><caption data-horizon-caption>{city} · {example.year} m. {month} mėn.</caption>
<thead><tr><th scope="col">Diena</th><th scope="col">Pateka</th><th scope="col">Leidžiasi</th></tr></thead>
<tbody>{table}</tbody></table>
</details>
<button class="lunar-button" type="button" data-horizon-save hidden>Atsisiųsti mėnesio laikus (CSV)</button>
</div>
</section>'''
