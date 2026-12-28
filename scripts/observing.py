"""Publish the editor's 48 half-hour observing ideas in Lithuanian and iCalendar."""
import datetime as dt
import html
import re
from pathlib import Path

DEST = Path(__file__).resolve().parents[1] / 'site'
PREFIX = '/assets/menulio-stebejimai/'
ROOT = '/menulio-kalendorius/'


def escaped(text):
    return text.replace('\\', '\\\\').replace('\n', '\\n').replace(',', '\\,').replace(';', '\\;')


def folded(text):
    """RFC 5545 lines are at most 75 octets, including continuation spaces."""
    part = ''
    for ch in text:
        if len((part + ch).encode()) > 75:
            yield part
            part = ' '
        part += ch
    yield part


def entry(v, article):
    start = dt.datetime.strptime(v['utc'], '%Y-%m-%dT%H:%MZ')
    end = start + dt.timedelta(minutes=30)
    url = 'https://kalendorius365.lt' + v['url'] + '#skaitytojui'
    body = html.unescape(re.sub('<[^>]*>', '', '\n\n'.join(article['text'])))
    text = '\n\n'.join([article['title'], body, 'Orų prognozė: https://kalendorius365.lt/orai/' + v['weather'] + '/',
                        'Savarankiško stebėjimo pasiūlymas. Reikės giedro dangaus ir atviro horizonto.'])
    return [
        'BEGIN:VEVENT', 'UID:menulio-pusvalandis-' + v['day'][:7] + '@kalendorius365.lt',
        'DTSTAMP:20261228T101014Z', 'DTSTART:' + start.strftime('%Y%m%dT%H%M%SZ'),
        'DTEND:' + end.strftime('%Y%m%dT%H%M%SZ'), 'TRANSP:TRANSPARENT',
        'SUMMARY:' + escaped('Mėnulio stebėjimas ' + v['locative']),
        'LOCATION:' + escaped(v['name'] + ', Lietuva'), 'URL:' + url,
        'DESCRIPTION:' + escaped(text), 'END:VEVENT'
    ]


def file_for(key, entries):
    name = PREFIX + 'menulio-stebejimai-' + key + '.ics'
    out = DEST / name.lstrip('/')
    out.parent.mkdir(exist_ok=True)
    lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'CALSCALE:GREGORIAN',
             'PRODID:-//Kalendorius365//Menulio stebejimai//LT']
    for group in entries:
        lines.extend(group)
    lines.append('END:VCALENDAR')
    out.write_bytes(''.join(piece + '\r\n' for line in lines for piece in folded(line)).encode('utf-8'))
    return name


def publish(pages, visits, months):
    bundles = {}
    for raw in visits:
        v = raw.copy()
        date = dt.date.fromisoformat(v['day'])
        year = str(date.year)
        slug, month, genitive = months[date.month-1]
        page = ROOT + year + '/' + slug + '/'
        v.update(url=page, label=f'{date.year} m. {genitive} {date.day} d.', month=month)
        event = entry(v, pages[page]['note'])
        v['calendar'] = file_for(v['day'][:7], [event])
        pages[page]['visit'] = v
        bundles.setdefault(year, []).append((event, v))
    years = []
    for year, records in bundles.items():
        if len(records) != 12:
            raise ValueError(f'Missing observation for {year}')
        link = file_for(year, [record[0] for record in records])
        path = ROOT + year + '/'
        pages[path].update(visits=[record[1] for record in records], visits_calendar=link)
        years.append({'year':year,'path':path,'link':link})
    pages[ROOT]['visits_years'] = years
