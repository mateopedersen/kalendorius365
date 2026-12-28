import './calendar-downloads.js';

// Keep source UIDs, descriptions, folding and exclusive end dates. Picking an
// event on an already busy day must never select its neighbours by accident.
export function pickEvents(source, year, wanted) {
  const lines=source.replace(/\r\n?/g,'\n').trimEnd().split('\n');
  const start=lines.indexOf('BEGIN:VEVENT');
  if (start<1 || lines[0]!=='BEGIN:VCALENDAR' || lines.at(-1)!=='END:VCALENDAR' || !wanted.size) {
    throw Error('Missing calendar or selection');
  }
  const result=lines.slice(0,start).map(line=>line.startsWith('X-WR-CALNAME:') ?
    'X-WR-CALNAME:'+year+' m. pasirinktos datos' : line);
  let count=0;
  const seen=new Set();
  for (let i=start;i<lines.length-1;) {
    const last=lines.indexOf('END:VEVENT',i);
    if(lines[i]!=='BEGIN:VEVENT' || last<i) throw Error('Incomplete entry');
    const item=lines.slice(i,last+1);
    const uid=item.find(line=>line.startsWith('UID:'))?.match(/^UID:(\d{4})-([a-z0-9-]+)@kalendorius365\.lt$/);
    if(!uid || uid[1]!==String(year) || seen.has(uid[2]) || item.lastIndexOf('BEGIN:VEVENT')!==0) {
      throw Error('Unexpected entry');
    }
    const id=uid[2]; seen.add(id);
    if(wanted.has(id)) {
      const value=wanted.get(id).replaceAll('-','');
      if(!item.includes('DTSTART;VALUE=DATE:'+value)) throw Error('Date changed');
      result.push(...item);
      count++;
    }
    i=last+1;
  }
  if(count!==wanted.size) throw Error('Missing entry');
  return [...result,'END:VCALENDAR',''].join('\r\n');
}

export function setupSelection(root,records) {
  const download=root.querySelector('.mh-planning a[href*="/holiday-guides-ics/"]');
  const toolbar=root.querySelector('.mh-controls');
  if(!toolbar || !download || !records.length || download.origin!==location.origin) return ()=>{};
  const panel=document.createElement('details');
  panel.className='mh-pick';
  const add=(parent,tag,text)=>{
    const node=document.createElement(tag);
    if(text) node.textContent=text;
    parent.append(node);
    return node;
  };
  add(panel,'summary','Išsirinkti datas savo kalendoriui');
  add(panel,'p','Pažymėkite norimas progas. Pakeitus filtrą, pažymėtos datos liks sąraše. Į failą pateks tik pažymėti įrašai.');
  const buttons=add(panel,'div');
  buttons.className='mh-pick-buttons';
  const select=add(buttons,'button','Pažymėti pagal filtrą');
  const clear=add(buttons,'button','Atžymėti visus');
  const choices=add(panel,'ul');
  const items=records.map(r=>{
    const row=add(choices,'li');
    const label=add(row,'label');
    const input=add(label,'input');
    input.type='checkbox';
    const caption=add(label,'span');
    add(caption,'strong',Number(r.date.slice(8))+' d. ');
    caption.append(r.el.querySelector('h4').textContent.trim());
    return {r,row,input};
  });
  const save=add(panel,'button','Atsisiųsti pažymėtas datas (ICS)');
  save.className='mh-pick-save';
  for(const btn of [save,select,clear]) btn.type='button';
  const info=add(panel,'p');
  info.setAttribute('role','status');
  toolbar.append(panel);
  let busy=false;
  const chosen=()=>items.filter(({input})=>input.checked);
  const update=()=>{
    for(const {r,row,input} of items) row.hidden=r.el.hidden && !input.checked;
    const count=chosen().length;
    select.disabled=busy || !items.some(({r,input})=>!r.el.hidden && !input.checked);
    clear.disabled=save.disabled=busy || count===0;
    info.textContent=busy ? 'Ruošiamas failas…' : 'Pasirinkta įrašų: '+count+'.';
  };
  choices.addEventListener('change',update);
  select.addEventListener('click',()=>{
    for(const {r,input} of items) if(!r.el.hidden) input.checked=true;
    update();
  });
  clear.addEventListener('click',()=>{
    for(const {input} of items) input.checked=false;
    update();
  });
  save.addEventListener('click',async()=>{
    const selected=new Map(chosen().map(({r})=>[r.id,r.date]));
    if(!selected.size || busy) return;
    busy=true;update();
    for(const {input} of items) input.disabled=true;
    let message;
    try {
      const response=await fetch(download.href,{mode:'same-origin',signal:AbortSignal.timeout(12000)});
      if(!response.ok) throw Error('Unavailable');
      const ics=pickEvents(await response.text(),root.dataset.year,selected);
      globalThis.Calendar365Downloads.save(ics,'datos-'+root.dataset.year+'-'+root.dataset.month.padStart(2,'0')+'.ics');
      message='Paruoštas kalendoriaus failas. Įrašų skaičius: '+selected.size+'.';
    } catch {
      message='Nepavyko parengti pasirinktų datų. Atnaujinkite puslapį arba atsisiųskite visą mėnesį šio gido pabaigoje.';
    } finally {
      for(const {input} of items) input.disabled=false;
      busy=false;update();
      info.textContent=message;
    }
  });
  return update;
}
