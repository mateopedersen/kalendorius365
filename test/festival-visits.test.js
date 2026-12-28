import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../site/' + path, import.meta.url), 'utf8');
const catalog = JSON.parse(read('_data/lithuanian_dates.json')).festivals;
const files = JSON.parse(read('_data/local_date_calendar.json'));
const shift = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
const compact = iso => iso.replaceAll('-', '');

test('All known festivals, single visits and cross-year events have consistent import files', () => {
  const seen = new Set();
  for (const event of catalog) {
    const {start, end = start, title} = event.opening || event;
    if (!start) {
      assert.equal(files[event.slug], undefined);
      continue;
    }
    const [whole] = files[event.slug];
    const check = (entry, first, last) => {
      assert.equal(entry.start, first);
      assert.equal(entry.end_exclusive, shift(last, 1));
      const content = read(entry.ics.slice(1));
      assert.ok(content.split('\r\n').every(row => Buffer.byteLength(row) <= 75));
      const plain = content.replace(/\r\n /g, '');
      const uid = plain.match(/\r\nUID:([^\r]+)/)[1];
      assert.ok(!seen.has(uid), uid);
      seen.add(uid);
      assert.ok(plain.includes('DTSTART;VALUE=DATE:' + compact(first)));
      assert.ok(plain.includes('DTEND;VALUE=DATE:' + compact(shift(last, 1))));
      assert.ok(plain.includes('SUMMARY:' + title));
      assert.ok(plain.includes('URL:https://kalendorius365.lt/renginiai/' + event.slug + '/'));
    };
    check(whole, start, end);
    if (start === end) {
      assert.equal(whole.visits, undefined);
      continue;
    }
    let day = start;
    for (const item of whole.visits) {
      check(item, day, day);
      day = shift(day, 1);
    }
    assert.equal(day, shift(end, 1));
  }
});

test('A public screening, an opening concert and an undated city programme have distinct semantics', () => {
  assert.equal(files['kino-pavasaris'][0].end_exclusive, '2027-03-18');
  assert.equal(files['kino-pavasaris'][0].visits.at(-1).start, '2027-03-17');
  assert.equal(files['pazaislio-muzikos-festivalis'][0].start, '2027-05-29');
  assert.equal(files['kauno-gimtadienis'], undefined);
  assert.equal(files['kaledos-sostineje'][0].visits.at(-1).start, '2027-01-06');
});

test('Europe-wide museum night, city music day and previously saved ICS paths use the corrected dates', () => {
  const museum = files['muzieju-naktis'][0], music = files['gatves-muzikos-diena'][0];
  assert.equal(museum.start, '2027-05-22');
  assert.equal(music.start, '2027-05-15');
  const old = read('assets/local-date-ics/muzieju-naktis-2027-05-15.ics');
  assert.equal(old, read(museum.ics.slice(1)));
  assert.match(old, /UID:lt-muzieju-naktis-2027-05-15@kalendorius365\.lt\r\n/);
  assert.match(old, /SEQUENCE:1\r\n/);
  assert.match(old, /DTSTART;VALUE=DATE:20270522\r\nDTEND;VALUE=DATE:20270523\r\n/);
  const entries = JSON.parse(read('assets/data/upcoming-2027.json'));
  assert.equal(entries.find(e => e.href === '/renginiai/muzieju-naktis/').date, museum.start);
});
