import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { BIRTH_CITIES } from '../site/assets/data/birth-cities.js';

// Run the actual browser module with its DOM initialization inactive. Its only
// import supplies city options; none are needed to test numeric formatting.
const source = fs.readFileSync(new URL('../site/assets/ascendant-calculator.js', import.meta.url), 'utf8');
const moduleBody = source.replace(/^import .*;\n/gm, '').replace(/^export \{.*\};\s*$/m, '');
const { resultParts, localTimeToUtc, ascendantLongitude } = vm.runInNewContext(
  `${moduleBody}\n({ resultParts, localTimeToUtc, ascendantLongitude });`,
  { document: { querySelector: () => null }, Intl, Date },
);
const keys = ['avinas', 'jautis', 'dvyniai', 'vezys', 'liutas', 'mergele',
  'svarstykles', 'skorpionas', 'saulys', 'oziaragis', 'vandenis', 'zuvys'];

for (let index = 0; index < keys.length; index++) {
  test(`ascendant sign is stable immediately before, at and after boundary ${index * 30}°`, () => {
    const boundary = index * 30;
    const before = resultParts(boundary - 0.001);
    assert.equal(before.sign.key, keys[(index + 11) % 12]);
    assert.equal(before.degree, 29);
    assert.equal(before.minute, 59);
    const exact = resultParts(boundary);
    assert.equal(exact.sign.key, keys[index]);
    assert.equal(exact.degree, 0);
    assert.equal(exact.minute, 0);
    assert.equal(resultParts(boundary + 0.001).sign.key, keys[index]);
  });
}

test('ascendant display truncation never changes the mathematical sign', () => {
  for (let step = 0; step < 36000; step++) {
    const longitude = step / 100 + 0.00999;
    const result = resultParts(longitude);
    assert.equal(result.sign.key, keys[Math.floor(longitude / 30)]);
    assert.ok(result.degree >= 0 && result.degree < 30);
    assert.ok(result.minute >= 0 && result.minute < 60);
    const displayed = Math.floor(longitude / 30) * 30 + result.degree + result.minute / 60;
    assert.ok(displayed <= longitude + 1e-10);
    assert.ok(longitude - displayed < 1 / 60 + 1e-10);
  }
});

test('ascendant longitude normalizes complete turns without changing sign', () => {
  for (const longitude of [0, 30, 180, 359.999, 360, -0.001, -360, 720]) {
    const normalized = ((longitude % 360) + 360) % 360;
    assert.equal(resultParts(longitude).sign.key, keys[Math.floor(normalized / 30)]);
  }
});

test('ascendant local birth time preserves Vilnius clock-change handling', () => {
  assert.throws(() => localTimeToUtc('2026-03-29', '03:30', 'Europe/Vilnius'), /Dėl laikrodžio persukimo.*tokio laiko nebuvo/);
  const repeated = localTimeToUtc('2026-10-25', '03:30', 'Europe/Vilnius');
  assert.equal(repeated.repeated, true);
  assert.equal(new Date(repeated.instant).toISOString(), '2026-10-25T00:30:00.000Z');
  const ordinary = localTimeToUtc('2000-01-01', '12:00', 'Europe/Vilnius');
  assert.equal(ordinary.repeated, false);
  assert.equal(new Date(ordinary.instant).toISOString(), '2000-01-01T10:00:00.000Z');
});

test('real form inputs cannot cross a sign boundary through display rounding', () => {
  const city = BIRTH_CITIES.find(item => item.name === 'Vilnius');
  const { instant } = localTimeToUtc('2000-01-02', '08:05', city.zone);
  const longitude = ascendantLongitude(instant, city.lat, city.lon);
  assert.ok(longitude > 269.99 && longitude < 270);
  const result = resultParts(longitude);
  assert.equal(result.sign.key, 'saulys');
  assert.equal(result.degree, 29);
  assert.equal(result.minute, 59);
});

test('The twelve sign guides reproduce all 24 results with the same city and civil-time data as the form', () => {
  const examples = [["avinas","2012-04-07","Kaunas","06:45","08:45"],
    ["jautis","2004-05-14","Klaipėda","09:15","09:15","Vilnius"],
    ["dvyniai","1998-06-02","Šiauliai","12:30","12:45"],
    ["vezys","2007-07-06","Panevėžys","05:15","17:15"],
    ["liutas","1992-08-08","Alytus","12:00","13:00"],
    ["mergele","2015-09-09","Marijampolė","18:10","18:55"],
    ["svarstykles","2009-10-13","Mažeikiai","23:50","00:10",null,"2009-10-14"],
    ["skorpionas","2020-10-25","Vilnius","03:30","04:30"],
    ["saulys","2001-12-03","Utena","06:50","16:50"],
    ["oziaragis","2000-01-02","Vilnius","08:05","08:06"],
    ["vandenis","2020-02-05","Telšiai","11:10","11:10","Visaginas"],
    ["zuvys","2016-02-29","Kėdainiai","07:30","19:30"]];
  const readings = fs.readFileSync(new URL('../data/editorial/readings/ascendants.psv',import.meta.url),'utf8').trim().split('\n');
  assert.deepEqual(examples.map(r=>r[0]), keys);
  for(const [key,day,place,t1,t2,other,next] of examples){
    const text = readings.find(line=>line.startsWith('/horoskopai/'+key+'/|'));
    for(const [date,name,time] of [[day,place,t1],[next||day,other||place,t2]]){
      const city = BIRTH_CITIES.find(c=>c.name === name);
      const {instant} = localTimeToUtc(date,time,city.zone);
      const {sign,degree,minute} = resultParts(ascendantLongitude(instant,city.lat,city.lon));
      const label = sign.name+' '+degree+'°'+String(minute).padStart(2,'0')+'′';
      assert.ok(text.includes(label),key+' '+time+' '+label);
      assert.ok(text.includes(time), key+' '+time);
    }
  }
});
