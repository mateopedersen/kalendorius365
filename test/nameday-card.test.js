import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {wrapMessage} from '../site/assets/nameday-card.js';

test('wrapping honours Lithuanian characters, longest unbroken strings and spaces', () => {
  const measure=s=>[...s].length;
  assert.deepEqual(wrapMessage('Su vardadieniu,\n   Jonai!', 16, measure),['Su vardadieniu,','Jonai!']);
  assert.deepEqual(wrapMessage('  ', 8, measure),[]);
  assert.deepEqual(wrapMessage('Agne,\r\n\nauki!', 32, measure),['Agne,','','auki!']);
  assert.deepEqual(wrapMessage('ąčęėįšųūž', 4, measure),['ąčęė','įšųū','ž']);
  const flower='👩🏻‍🌾';
  assert.deepEqual(wrapMessage(flower.repeat(2),4,measure),[flower,flower]);
});
test('each month and the hub offer three separate original messages',()=>{
  const rows=readFileSync(new URL('../data/editorial/nameday-cards.psv',import.meta.url),'utf8').trim().split('\n').slice(1).map(x=>x.split('|'));
  const samples=rows.flatMap(a=>a.slice(1));
  assert.equal(new Set(rows.map(a=>a[0])).size,13);
  assert.equal(new Set(samples).size,39);
  assert.equal(samples.length,39);
  for(const phrase of samples) assert.ok(phrase.length<=180 && phrase.length>=20);
});
