import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { solarPositionAt } from '../site/assets/phase-5-6-8-core.js';
import { sunAboveAngle, sunClock, horizonAngle } from '../site/assets/sunrise-readings.js';

const { cities } = JSON.parse(readFileSync(new URL('../data/astronomy/sun-cities.json', import.meta.url), 'utf8'));
const scenes = readFileSync(new URL('../data/editorial/sun-scenes.psv', import.meta.url), 'utf8').trim().split('\n').map(row => row.split('|'));

test('Each city has a local daylight question, a source and two exact clearance boundaries', () => {
  assert.equal(scenes.length, cities.length);
  for (const field of [0, 3, 4]) assert.equal(new Set(scenes.map(row => row[field])).size, cities.length);
  for (const { id, latitude: lat, longitude: lon } of cities) {
    const [, half, height, , , label, url] = scenes.find(row => row[0] === id);
    assert.match(half, /^(am|pm)$/);
    assert.ok(label && new URL(url).protocol === 'https:');
    const city = { lat, lon };
    for (const date of ['2000-01-01','2026-12-12','2027-03-28','2027-06-21','2027-10-31','2028-02-29','2029-03-25','2030-10-27','2030-12-21','2100-12-31']) {
      const angle = Number(height);
      const { first, last, max } = sunAboveAngle(date, city, angle);
      if (max < angle) {
        assert.equal(first, null);
        assert.equal(last, null);
        continue;
      }
      assert.ok(first.instant <= last.instant);
      for (const [point, direction] of [[first, -1], [last, 1]]) {
        assert.equal(point.time, sunClock(point.instant));
        assert.ok(point.azimuth >= 0 && point.azimuth <= 360);
        assert.ok(solarPositionAt(date, point.instant, city).altitude >= angle);
        assert.ok(solarPositionAt(date, point.instant + direction * 60000, city).altitude < angle);
      }
    }
  }
});

test('Clearance rounds up for obstructions and handles impossible and invalid inputs', () => {
  assert.equal(horizonAngle(3, 30), 5.8);
  assert.equal(horizonAngle(4, 4), 45);
  for (const [a, b] of [[0, 3], [10, 0], [20, -1], [1e9, 1], [NaN, 1], [1, Infinity]]) {
    assert.equal(horizonAngle(a, b), null);
  }
  const city = { lat: 54.69, lon: 25.28 };
  assert.equal(sunAboveAngle('2027-12-21', city, 20).first, null);
  assert.equal(sunAboveAngle('2027-06-21', city, 80).last, null);
  for (const value of [0, 90, NaN]) assert.throws(() => sunAboveAngle('2027-12-21', city, value), RangeError);
});
