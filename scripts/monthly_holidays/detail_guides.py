"""Render recurring days as canonical, source-linked guides reusable in every year."""
from datetime import date, timedelta
from html import escape as esc
import csv
import hashlib
import json

from holiday_catalog import EVENTS, MONTHS, REGISTRY, ROOT, WD, YEARS, date_text, occurrence, path, rule_text

ORIGIN = 'https://kalendorius365.lt'
EDITION_CUTOFF = date(2026, 12, 11)
CATEGORIES = {
    'legally_commemorative': 'Atmintina diena',
    'traditional_cultural': 'Tradicija',
    'international_observance': 'Tarptautinė diena',
}
# Verified against the original file's author field. Some other guide credits
# identify an archive or an uploader, so a credit alone does not prove authorship.
# Keep the documented source credit and the person or institution named by
# the original record separate. Ambiguous historical records have no creator.
PHOTO_CREATORS = json.loads((ROOT / 'scripts/monthly_holidays/photograph_creators.json').read_text())
REVIEWED_CREATORS = {
    'https://commons.wikimedia.org/wiki/File:Lithuanian_multipart_song_(sutartin%C4%97)_about_king_Sudaitis_written_down_by_Mykolas_Mie%C5%BEinis,_ca_1849.webp': {'@type': 'Person', 'name': 'Mykolas Miežinis'},
    'https://commons.wikimedia.org/wiki/File:%C5%A0v._Mergel%C4%97s_Marijos_Lietuvos_laisv%C4%97s_koply%C4%8Dia.JPG': {'@type': 'Person', 'name': 'Vilensija'},
    'https://commons.wikimedia.org/wiki/File:Boy_fishing,_Nida_harbour,_Nida,_Lithuania.jpg': {'@type': 'Person', 'name': 'Karel Frydrýšek'},
    'https://commons.wikimedia.org/wiki/File:Ula_river.jpg': {'@type': 'Person', 'name': 'Wojsyl'},
}
VISIT_LINKS = {
    'prokuraturos-diena': ('Kovo 11-ąja', '/sventes/kovo-11-oji/'),
    'tarptautine-valstybes-tarnautoju-diena': ('Jonines', '/sventes/jonines/'),
}


def escape(text):
    return esc(str(text), quote=True)


def route(slug):
    return f'/sventes/{slug}/'


def anchor(href, label, css=''):
    return f'<a class="{css}" href="{escape(href)}">{escape(label)}</a>'


def reading_notes(records):
    with (ROOT / 'data/holiday-guide-notes.tsv').open() as file:
        rows = list(csv.reader(file, delimiter='\t'))
    expected = {record['slug'] for record in records if not record['event'].startswith('folk-')}
    if len(rows) != len(expected) or {row[0] for row in rows} != expected:
        raise ValueError('Each researched holiday needs one individual reading note')
    notes = {}
    for slug, title, paragraph, href, label in rows:
        if not title or not paragraph or (href == '-') != (label == '-'):
            raise ValueError(f'Incomplete reading note: {slug}')
        if href != '-' and (not href.startswith('/') or href.startswith('//')):
            raise ValueError(f'Expected a local related page: {slug}')
        related = f'<p>{anchor(href, label)}</p>' if href != '-' else ''
        notes[slug] = f'<section class="hg-text hg-reading-note" data-reading-note="{slug}"><h2>{escape(title)}</h2><p>{escape(paragraph)}</p>{related}</section>'
    return notes


def schedule_note(day, engine):
    """Describe this exact occurrence, including coincident public holidays."""
    stamp = day.isoformat()
    feast = [h['name'] for h in engine['holidays'] if h['date'] == stamp]
    if feast:
        return f"Šventinė diena pagal Darbo kodeksą. Tą pačią dieną minima: {' ir '.join(feast)}."
    if day.weekday() > 4:
        return "Savaitgalis. Dirbantiems nuo pirmadienio iki penktadienio tai poilsio diena."
    work = engine['work5'][day.month-1]
    if stamp in work['shortened']:
        return "Šventės išvakarės. Pagal įprastą penkių dienų grafiką dirbama viena valanda trumpiau."
    return "Darbo diena pagal įprastą penkių dienų savaitę."


def year_window(dates, record, event, fold_ics, ics_escape, engines):
    rows, calendar_occurrences = [], []
    for day in dates:
        year = day.year
        following = day + timedelta(days=1)
        calendar_href = path(day.month, year) + '#ivykis-' + event['id'] if year in YEARS else f'/?data={day}'
        calendar_label = f'{year} m. {MONTHS[day.month - 1][2]} šventės' if year in YEARS else 'Rodyti kalendoriuje'
        ics = f'/assets/holiday-guides-ics/{record["slug"]}-{year}.ics'
        values = [
            'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kalendorius365//Lietuvos datos//LT', 'CALSCALE:GREGORIAN',
            'BEGIN:VEVENT', f'UID:{record["slug"]}-{year}@kalendorius365.lt', 'DTSTAMP:20261120T090000Z',
            f'DTSTART;VALUE=DATE:{day:%Y%m%d}', f'DTEND;VALUE=DATE:{following:%Y%m%d}',
            'SUMMARY:' + ics_escape(record['title']), 'DESCRIPTION:' + ics_escape(record['summary']),
            'URL:' + ORIGIN + route(record['slug']), 'TRANSP:TRANSPARENT', 'END:VEVENT', 'END:VCALENDAR',
        ]
        target = ROOT / 'site' / ics[1:]
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(('\r\n'.join(fold_ics(value) for value in values) + '\r\n').encode())
        calendar_occurrences.append({'start': str(day), 'end_exclusive': str(following), 'ics': ics})
        rows.append(f'''<section class="hg-date-panel" id="metai-{year}" data-hg-year="{year}" data-hg-label="{escape(date_text(day))}">
<div class="hg-date-panel__top">
  <div class="hg-date-tile" aria-hidden="true"><span>{MONTHS[day.month - 1][2]}</span><b>{day.day:02d}</b></div>
  <div><h3><time datetime="{day}">{escape(date_text(day))}</time></h3><p>{WD[day.weekday()].capitalize()}</p></div>
  {anchor(calendar_href, calendar_label, 'hg-btn hg-btn--outline')}
<p class="hg-work-day">{escape(schedule_note(day, engines[year]))}</p>
</div>
{anchor('#prideti-i-kalendoriu', 'Pridėti į kalendorių', 'hg-btn hg-btn--outline')}
</section>''')
    return ''.join(rows), calendar_occurrences


def image_markup(photo, slug):
    if photo is None:
        return ''
    return f'''<figure class="hg-photo">
  <img src="{escape(photo['src'])}" srcset="{escape(photo['small'])} {photo['small_width']}w, {escape(photo['src'])} {photo['width']}w" sizes="(max-width: 670px) 90vw, 46vw" width="{photo['width']}" height="{photo['height']}" alt="{escape(photo['caption'])}" decoding="async" fetchpriority="high">
  <figcaption><p>{escape(photo['caption'])}</p><p>{anchor(photo['commons_url'], photo['author'])} · {anchor(photo['license_url'], photo['license'])} · {anchor('/nuotrauku-licencijos/#' + slug, 'Nuotraukos duomenys')}</p></figcaption>
</figure>'''


def render_details(records, engines, links, fold_ics, ics_escape):
    notes = reading_notes(records)
    photo_path = ROOT / 'data/holiday-guide-photos.json'
    photos = json.loads(photo_path.read_text())
    if photos.keys() != {record['slug'] for record in records if not record['event'].startswith('folk-')}:
        raise ValueError('Each new holiday guide requires an approved photo')
    for slug, photo in photos.items():
        for field, checksum in (('src', 'sha256'), ('small', 'small_sha256')):
            src = ROOT / 'site' / photo[field].lstrip('/')
            if hashlib.sha256(src.read_bytes()).hexdigest() != photo[checksum]:
                raise ValueError(f'Photo no longer matches reviewed bytes: {slug}')
    credits = []
    for record in records:
        slug = record['slug']
        event = EVENTS[record['event']]
        title = record['title']
        destinations = [item for item in links[event['id']] if item[1] != route(slug)]
        guide_years = tuple(year for year in (2026, *YEARS) if year >= event.get('first_year', year))
        dates = [occurrence(event, year, engines[year]) for year in guide_years]
        current_dates = [day for day in dates if day > EDITION_CUTOFF]
        first = current_dates[0]
        # A guide may still start in December of the outgoing year. Only
        # refer to published work/month routes, and label their real year.
        link_day = next(day for day in current_dates if day.year in YEARS)
        archive_dates = [day for day in dates if day <= EDITION_CUTOFF]
        display_dates = current_dates + archive_dates
        photo = photos.get(slug)
        year_navigation = ''.join(
            anchor(f'#metai-{day.year}', f'{day.year} (archyvas)' if day <= EDITION_CUTOFF else str(day.year), 'hg-year')
            for day in display_dates
        )
        edition_title = f'{title} {first.year}–{current_dates[-1].year}'
        edition_description = f'Artimiausia data: {date_text(first)} {record["summary"]}'
        shared_dates = ''
        if destinations:
            related = ''.join(f'<li>{anchor(href, label)}</li>' for label, href in destinations)
            shared_dates = f'<section class="hg-text"><h2>Tą pačią dieną minima</h2><ul>{related}</ul></section>'
        bases = []
        for key in event['sources']:
            source = REGISTRY['sources'][key]
            if source['url'] != record['source']:
                bases.append(f'<li>{anchor(source["url"], source["title"])}</li>')
        source_list = f'<li>{anchor(record["source"], record["source_label"])}</li>' + ''.join(bases)
        status = ('Atmintina diena savaime nesuteikia papildomos nedarbo dienos.' if event.get('law_point')
                  else 'Ši data nėra atskira šventinė nedarbo diena pagal Darbo kodeksą.')
        category = CATEGORIES[event['category']]
        year_panels, calendar_occurrences = year_window(display_dates, record, event, fold_ics, ics_escape, engines)
        commemorative = event['category'] == 'legally_commemorative'
        reading_class = ' commemoration-reading' if commemorative else ''
        history_id = ' id="istorija"' if commemorative else ''
        history_heading = 'Ką ši diena primena?' if commemorative else 'Kilmė ir istorija'
        observance_heading = 'Kaip minima Lietuvoje?' if commemorative else 'Kur ir kaip minima?'
        navigation = '{% include commemoration-navigation.html %}' if commemorative else ''
        visit = escape(record['visit'])
        if slug in VISIT_LINKS:
            label, href = VISIT_LINKS[slug]
            visit = visit.replace(escape(label), anchor(href, label), 1)
        reading = f'''<div class="hg-reading{reading_class}">
  <section class="hg-text"{history_id}><h2>{history_heading}</h2><p>{escape(record['meaning'])}</p></section>
  <section class="hg-text" id="kur"><h2>{observance_heading}</h2><p>{visit}</p>{anchor(record['source'], record['source_label'], 'hg-btn hg-btn--outline')}</section>
  {{{{ page.reading_example }}}}
</div>{notes.get(slug, '')}'''
        overview = f'{navigation}\n{reading}\n' if commemorative else ''
        visit_link = '' if commemorative else anchor('#kur', 'Kur ir kaip minima', 'hg-btn hg-btn--outline')
        html = f'''<article class="hg{' commemoration-guide' if commemorative else ''}" data-holiday-research data-default-year="{first.year}">
<header class="hg-hero{' hg-hero--photo' if photo else ''}">
  <div class="hg-intro"><span class="hg-category">{category}</span>
    <h1>{escape(edition_title)}</h1><p>{escape(record['summary'])}</p>
    <div class="hg-quick-date"><span>Kada minima?</span><strong data-hg-selected>{escape(date_text(first))}</strong></div>
    <p class="hg-date-rule">{escape(rule_text(event))}</p>
    <div class="hg-actions">{anchor('#datos', 'Visų metų datos', 'hg-btn')}{visit_link}</div>
  </div>
  {image_markup(photo, slug)}
</header>
{overview}<section class="hg-schedule" id="datos" aria-labelledby="hg-date-title">
  <div class="hg-schedule__head"><div><h2 id="hg-date-title">Šios dienos datos</h2></div>
  <nav class="hg-years" aria-label="Pasirinkite metus">{year_navigation}</nav></div>
  {year_panels}
</section>
{{% include event-calendar-links.html occurrences=page.event_calendar_occurrences event_title=page.breadcrumb_label default_year=page.event_calendar_default_year %}}
{reading if not commemorative else ''}
{shared_dates}
<section class="hg-info"{' id="saltiniai"' if commemorative else ''} aria-label="Dienos statusas ir naudoti šaltiniai">
  <div><h2>Ar tai nedarbo diena?</h2><p>{status} Pasirinkę metus, prie datos matysite, ar ji sutampa su švente pagal Darbo kodeksą. Pamainomis dirbantys žmonės savo poilsio dienas ras darbdavio grafike. Palyginkite valandas {anchor(f"/darbo-dienos/{link_day.year}/", f"{link_day.year} m. darbo dienų kalendoriuje")}.</p></div>
  <div><h2>Šaltiniai</h2><ul>{source_list}</ul></div>
</section>
<nav class="hg-related" aria-label="Susiję kalendoriai">{anchor(path(link_day.month, link_day.year), f"{link_day.year} m. {MONTHS[link_day.month - 1][2]} datos")}{anchor('/sventes/', 'Lietuvos švenčių kalendorius')}{anchor('/renginiai/', 'Lietuvos renginiai ir festivaliai')}</nav>
</article>'''
        schema = {
            '@context': 'https://schema.org', '@type': 'Article', 'headline': edition_title, 'url': ORIGIN + route(slug),
            'description': edition_description, 'inLanguage': 'lt-LT', 'mainEntityOfPage': ORIGIN + route(slug),
            'publisher': {'@type': 'Organization', 'name': 'Kalendorius365', 'url': ORIGIN},
            'citation': [record['source'], *[REGISTRY['sources'][key]['url'] for key in event['sources']]],
        }
        data = {'title': edition_title, 'breadcrumb_label': title,
                'description': edition_description, 'holiday_research': True,
                'event_calendar_occurrences': calendar_occurrences, 'event_calendar_default_year': first.year}
        if photo:
            src = ORIGIN + photo['src']
            schema['image'] = {
                '@type': 'ImageObject', 'url': src, 'contentUrl': src, 'caption': photo['caption'],
                'width': photo['width'], 'height': photo['height'],
                'creditText': photo['author'], 'license': photo['license_url'],
                'copyrightNotice': f"{photo['license']} · {photo['author']}",
                'acquireLicensePage': photo['commons_url'], 'isBasedOn': photo['commons_url'],
            }
            creator = REVIEWED_CREATORS.get(photo['commons_url'])
            source_review = PHOTO_CREATORS.get(photo['commons_url'])
            if source_review and source_review['credit'] == photo['author']:
                creator = source_review['creator']
            if creator:
                schema['image']['creator'] = creator
            data.update(og_image=photo['src'], og_image_type='image/webp', og_image_width=photo['width'],
                        og_image_height=photo['height'], og_image_alt=photo['caption'])
            credits.append(dict(photo, id=slug, page=route(slug), credit=f"{photo['author']} · {photo['license']}",
                                source=photo['commons_url'], license=photo['license_url']))
        encoded = json.dumps(schema, ensure_ascii=False).replace('</', '<\\/')
        html += f'\n<script type="application/ld+json">{encoded}</script>\n'
        target = ROOT / 'site' / route(slug).strip('/') / 'index.html'
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text('---\n' + ''.join(f'{k}: {json.dumps(v, ensure_ascii=False)}\n' for k, v in data.items()) + '---\n' + html)
    (ROOT / 'site/_data/holiday_research_credits.json').write_text(json.dumps(credits, ensure_ascii=False, indent=2) + '\n')
