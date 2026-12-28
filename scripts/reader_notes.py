"""Checked, source-linked reading notes specific to each page.

The text is edited in data/editorial/notebook. There is no remote content fetch in the release build.
"""
from __future__ import annotations
import datetime as dt
import html
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
DIR = ROOT / 'data' / 'editorial'
TOKEN = re.compile(r'\[([^\[\]\n]+)\]\(([^()\s]+)\)|\*\*([^*\n]+)\*\*')
ESC = html.escape


def sources():
    result = {}
    for file in ['references.psv', 'reading-sources.psv', 'notebook/sources.psv']:
        for line in (DIR / file).read_text().splitlines():
            if not line or line.startswith('#'):
                continue
            key, url, title = line.split('|')
            ref = urlsplit(url)
            if (key in result or ref.scheme != 'https' or not ref.hostname or ref.username
                    or not title.strip() or re.search(r'[\s\\<>"\x00-\x1f]', url)):
                raise ValueError(f'Invalid reference in {file}: {key}')
            result[key] = url
    for line in (DIR / 'sun-scenes.psv').read_text().splitlines():
        if not line or line.startswith('#'):
            continue
        slug, _, _, _, _, label, url = line.split('|')
        if url.startswith('https://') and label:
            result['place-' + slug] = url
    return result


def make_editor(pages):
    refs = sources()
    registry = json.loads((ROOT / 'site/assets/data/weather-places.json').read_text())
    known = set(pages) | {'/orai/miestai/', '/orai/savivaldybes/'}
    known.update('/orai/' + row[0] + '/' for row in registry['places'])
    known.update('/orai/savivaldybes/' + row[0] + '/' for row in registry['municipalities'].values())
    paragraphs = set()
    titles = set()

    def write(route, title, left, right):
        if route not in pages or pages[route].get('note') or not title.strip() or title in titles:
            raise ValueError(f'Unknown or duplicate topic: {route}')
        titles.add(title)
        links = set()
        def token(m):
            if m[3]:
                return '<strong>' + ESC(m[3]) + '</strong>'
            dest = html.unescape(m[2])
            if dest.startswith('@'):
                href = refs[dest[1:]]
            else:
                href = dest
                parsed = urlsplit(href)
                if (not href.startswith('/') or href.startswith('//') or parsed.scheme or
                        parsed.netloc or parsed.path not in known or href == route or
                        not re.fullmatch(r'[/a-z0-9?&=#_%-]+', href)):
                    raise ValueError(f'Unpublished or self link: {route} -> {href}')
                if parsed.path == '/mano-diena/' and parsed.query.startswith('data='):
                    dt.date.fromisoformat(parsed.query[5:])
            links.add(href)
            return f'<a href="{ESC(href)}">{m[1]}</a>'

        def paragraph(s):
            content = TOKEN.sub(token, ESC(s))
            if re.search(r'[\[\]]|\*\*', content) or not s.strip():
                raise ValueError(f'Unmatched markup for {route}: {s}')
            return content
        for para in (left, right):
            if para in paragraphs:
                raise ValueError('Reused editorial copy at '+route)
            paragraphs.add(para)
        record = dict(title=title, text=[paragraph(left), paragraph(right)])
        if not any(url.startswith('https://') for url in links) or not any(url.startswith('/') for url in links):
            raise ValueError(f'No contextual onward route or primary reference at {route}')
        pages[route]['note'] = record
    return write


def enrich(pages):
    write = make_editor(pages)
    for filename in sorted((DIR/'notebook').glob('*.psv')):
        if filename.name=='sources.psv':
            continue
        for number_,row in enumerate(filename.read_text().splitlines(),1):
            if not row or row.startswith('#'):
                continue
            try:
                route, title, a, b = row.split('|')
                write(route,title,a,b)
            except Exception as exc:
                raise ValueError(f'{filename.name}:{number_} {exc}') from exc


def write_reading_index(pages):
    """Index the same paragraphs readers see. Load them only for the text filter."""
    search = ROOT / 'site/assets/data'
    names = {x['url']: x['title'] for x in json.loads((search/'search.json').read_text())}
    entries = []
    for path, data in sorted(pages.items()):
        article = data.get('note')
        if article:
            prose = [html.unescape(re.sub(r'<[^>]*>', '', p)) for p in article['text']]
            entries.append([path, names[path], article['title'], *prose])
    (search/'readings.json').write_text(json.dumps(entries,ensure_ascii=False,separators=(',',':'))+'\n')
