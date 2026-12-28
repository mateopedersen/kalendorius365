import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pickEvents} from '../site/assets/holiday-selection.js';

const names = 'sausis vasaris kovas balandis geguze birzelis liepa rugpjutis rugsejis spalis lapkritis gruodis'.split(' ');
const get = name => readFileSync(new URL('../site/'+name,import.meta.url),'utf8');
const file = (year,slug) => get('assets/holiday-guides-ics/'+year+'-'+slug+'.ics');
const entries = body => body.match(/BEGIN:VEVENT\r\n[\s\S]*?END:VEVENT\r\n/g) || [];

for(const year of [2027,2028,2029,2030]){
  test('Annual and monthly exports match the individual choices in '+year,()=>{
    const events=[];
    for(const name of names){
      const month=file(year,name);
      const page=get('sventes/'+year+'/'+name+'/index.html');
      const choices=new Map([...page.matchAll(/data-event="([^"]+)" data-date="([^"]+)"/g)].map(m=>[m[1],m[2]]));
      assert.ok(choices.size);
      assert.equal(choices.size,entries(month).length);
      assert.deepEqual(entries(pickEvents(month,year,choices)),entries(month));
      for(const [key,date] of choices){
        const content=pickEvents(month,year,new Map([[key,date]]));
        const selected=entries(content);
        assert.equal(selected.length,1);
        assert.ok(selected[0].includes('UID:'+year+'-'+key+'@kalendorius365.lt\r\n'));
        assert.ok(selected[0].includes('DTSTART;VALUE=DATE:'+date.replaceAll('-','')+'\r\n'));
        assert.ok(month.includes(selected[0]));
        events.push(selected[0]);
      }
    }
    assert.equal(events.length,153);
    for(const [name,size] of Object.entries({'rinkinys':5,'sventines-dienos':16,'atmintinos-dienos':103,'visos-datos':153})){
      const calendar=file(year,name);
      const list=entries(calendar);
      assert.equal(list.length,size);
      assert.ok(calendar.endsWith('END:VCALENDAR\r\n'));
      assert.equal(new Set(list.map(line=>line.match(/UID:[^\r]+/)[0])).size,size);
      for(const event of list)assert.ok(events.includes(event),'Check '+name+' '+event.slice(0,65));
      for(const line of calendar.split('\r\n'))assert.ok(Buffer.byteLength(line)<=75);
    }
  });
}
test('Reject mismatched years, dates, UIDs and incomplete downloads',()=>{
  const body=file(2027,'geguze');
  const one = new Map([['comm-032','2027-05-01']]);
  assert.ok(!pickEvents(body,2027,one).includes('stat-labour'));
  for(const [value, year, requested] of [
    [body,2028,one],[body,2027,new Map()],[body,2027,new Map([['unknown','2027-05-01']])],
    [body,2027,new Map([['comm-032','2027-05-21']])],
    [body.replace('stat-labour','comm-032'),2027,one],
    [body.replace('END:VEVENT',''),2027,one],[body.slice(0,-7),2027,one],
  ]) assert.throws(()=>pickEvents(value,year,requested));
});
