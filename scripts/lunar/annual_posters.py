"""Reproduce the annual spreads between the original 2027 and 2030 releases."""
from datetime import date, timedelta

from core import ROOT, VERSION, digest, load_data, write_json
from optimize_previews import optimize
import render


def main():
    render.prepare()
    render.DATA = load_data()
    assets = []
    for year in (2028, 2029):
        first = date(year, 1, 1)
        days = (date(year + 1, 1, 1) - first).days
        expected = [(first + timedelta(days=i)).isoformat() for i in range(days)]
        actual = [row['date_local'] for row in render.DATA['records']
                  if row['date_local'].startswith(f'{year}-')]
        if actual != expected:
            raise ValueError(f'Missing, repeated or unsorted local dates for {year}')
        item = render.export(year, None, 'annual')
        item['days'] = days
        assets.append(item)
    write_json(ROOT / 'data/lunar/annual-2028-2029.json', {
        'version': VERSION, 'surface_sha256': digest(render.LUNAR / 'albedo.png'),
        'assets': optimize(assets)
    })


if __name__ == '__main__':
    main()
