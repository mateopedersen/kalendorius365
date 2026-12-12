"""Local calendar explanations and paired noon samples from the published lunar data."""
import csv
from datetime import date
from html import escape
import re

from core import ROOT, GENITIVE, SLUGS


def examples(years, data):
    notes = {}
    rows = {r['date_local']: r for r in data['records']}
    with (ROOT / 'data/editorial/moon-pairs.psv').open(encoding='utf-8') as stream:
        for key, first, second, question, text in csv.reader(stream, delimiter='|'):
            y, m = map(int, key.split('-'))
            if (y, m) in notes or not question.endswith('?') or not text.strip():
                raise ValueError(f'Invalid lunar comparison: {key}')
            dates = (f'{y}-{first}', f'{y}-{second}')
            if not dates[0] < dates[1] or (m and any(not d.startswith(key + '-') for d in dates)):
                raise ValueError(f'Inconsistent lunar dates: {key}')
            allowed = {v for e in data['events'] if e['local_date'].startswith(str(y))
                       for v in (e['local_time'], e['utc'][11:16])}
            # A monthly example may explain a cross-month or UTC boundary.
            for e in data['events']:
                if e['local_date'] in (f'{y-1}-12-31', f'{y+1}-01-01'):
                    allowed.update([e['local_time'], e['utc'][11:16]])
            times = set(re.findall(r'\b\d\d:\d\d\b', text))
            if times - allowed:
                raise ValueError(f'Unknown lunar phase instant {times - allowed} in {key}')
            notes[y, m] = (question, text, [rows[d] for d in dates])
    if set(notes) != {(y, m) for y in years for m in range(13)}:
        raise ValueError('A lunar example is missing or outside supported years')
    for col in (0, 1):
        if len({note[col] for note in notes.values()}) != len(notes):
            raise ValueError('Duplicate lunar copy')
    return notes


def render_pair(note, month, image_url, pct):
    question, text, rows = note
    cards = []
    for idx, row in enumerate(rows):
        d = date.fromisoformat(row['date_local'])
        label = f'{GENITIVE[d.month - 1]} {d.day} d.'
        open_date = (f'<time datetime="{d}">{label.capitalize()}</time>' if month else
                     f'<a href="/menulio-kalendorius/{d.year}/{SLUGS[d.month-1]}/">{label.capitalize()}</a>')
        side = 'Pirmoji' if not idx else 'Antroji'
        control = f'<select hidden aria-label="{side} palyginimo data" data-pair-select></select>' if month else ''
        cards.append(f'''<div data-sample-day="{d}">
<img src="{image_url(d.isoformat())}" loading="lazy" decoding="async" width="128" height="128" alt="" aria-hidden="true">
<div>{open_date}{control}<strong>{pct(row["illumination_fraction"])} %</strong><span>{escape(row["phase_label_lt"])}</span></div>
</div>''')
    controls = ('''<div class="lunar-pair-actions" hidden>
<output aria-live="polite" aria-atomic="true"></output>
<button type="button" class="lunar-button" data-pair-reset>Grąžinti pavyzdį</button>
</div>''' if month else '')
    return f'''<section class="lunar-pair" aria-labelledby="lunar-pair-title">
<div><h2 id="lunar-pair-title">{escape(question)}</h2><p>{escape(text)}</p></div>
<div class="lunar-pair-tool">
<h3>{'Palyginkite dvi dienas' if month else 'Dvi datos metų kalendoriuje'}</h3>
<p>Apšviesta disko dalis 12:00 Lietuvos laiku</p>
<div class="lunar-pair-images">{''.join(cards)}</div>{controls}</div>
</section>'''
