"""Holiday detail enhancement. Dates come from the preserved site's calendar grids."""
from pathlib import Path
from html import escape
from datetime import date,timedelta
import json,re,csv,subprocess
from hub import render_hub
ROOT=Path(__file__).resolve().parents[2]
OLD=json.loads((ROOT/'data/holiday-editorial.json').read_text());NEW=json.loads((ROOT/'data/holiday-phase2.json').read_text())
ARTICLES=[dict(a,**NEW['overrides'].get(a['id'],{})) for a in OLD['articles']+OLD['commemorations']]+NEW['articles']
SOURCES=NEW['sources'];MONTHS=json.loads((ROOT/'data/calendar.json').read_text())['months'];YEARS={y['year']:y for y in json.loads((ROOT/'site/assets/data/years.json').read_text())};WD=['pirmadienis','antradienis','trečiadienis','ketvirtadienis','penktadienis','šeštadienis','sekmadienis']
HOLIDAY_YEARS=json.loads((ROOT/'data/holiday-years.json').read_text())
DETAIL_YEARS=[2026, *HOLIDAY_YEARS]
EDITION_CUTOFF=date(2026,12,11)
missing_years=[year for year in DETAIL_YEARS if year not in YEARS]
if missing_years:
 calendar_data=subprocess.check_output([
  'ruby','-r',str(ROOT/'lib/calendar'),
  '-e','puts JSON.generate(ARGV.map { |year| Kalendorius.year(Integer(year)) })',
  *(str(year) for year in missing_years),
 ],encoding='utf-8')
 YEARS.update((data['year'],data) for data in json.loads(calendar_data))
E=lambda s:escape(str(s),quote=True)
def route(a):return '/sventes/'+a['slug']+'/'
def icon(n):return f'<svg class="hd-icon" aria-hidden="true" focusable="false"><use href="/assets/visuals/holiday-phase2/controls.svg#{n}"></use></svg>'
def occurrences(a,y):
 ids=a.get('holiday_ids',[])
 if ids:return [date.fromisoformat(h['date']) for h in YEARS[y]['holidays'] if h['id'] in ids]
 rule=a.get('recurrence',{'type':'fixed','month':a['month'],'day':a['day']})
 if rule['type']=='easter-offset':return [date.fromisoformat(next(h['date'] for h in YEARS[y]['holidays'] if h['id']=='easter'))+timedelta(days=rule['offset'])]
 if rule['type']=='nth-weekday':return [date.fromisoformat([d['date'] for d in YEARS[y]['months'][rule['month']-1]['days'] if d['weekday']==rule['weekday']][rule['ordinal']-1])]
 return [date(y,rule['month'],rule['day'])]
def readable(d):return f'{d.year} m. {MONTHS[d.month-1][2]} {d.day} d.'
def ruletext(a,ds):
 if a.get('recurrence',{}).get('type')=='easter-offset':return '47 dienos iki vakarietiškųjų Velykų · antradienis'
 if a.get('recurrence',{}).get('type')=='nth-weekday':return 'Trečiasis gegužės penktadienis'
 if 'easter' in a.get('holiday_ids',[]):return 'Velykų sekmadienis ir pirmadienis · kilnojama data'
 if a['id']=='mothers':return 'Pirmasis gegužės sekmadienis'
 if a['id']=='fathers':return 'Pirmasis birželio sekmadienis'
 return 'Kasmet '+MONTHS[ds[0].month-1][2]+(' '+str(ds[0].day)+'–'+str(ds[-1].day) if len(ds)>1 else ' '+str(ds[0].day))+' d.'
def cite(ids):
 return '<p class="hd-cite">Šaltiniai: '+' · '.join(f'<a href="{E(SOURCES[s]["url"])}">{E(SOURCES[s]["title"])}</a>' for s in dict.fromkeys(ids))+'</p>' if ids else ''
def folded(s):
 lines=[];cur=''
 for c in s:
  if len((cur+c).encode())>75:lines.append(cur);cur=' '+c
  else:cur+=c
 return '\r\n'.join(lines+[cur])
def ics(a,y,ds):
 esc=lambda s:s.replace('\\','\\\\').replace('\n','\\n').replace(';','\\;').replace(',','\\,')
 lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Kalendorius365//Lietuvos dienos//LT','CALSCALE:GREGORIAN','METHOD:PUBLISH']
 for d in ds:
  summary=next((h.get('legalName',h['name']) for h in YEARS[y]['holidays'] if h['date']==d.isoformat() and h['id'] in a.get('holiday_ids',[])),a['title'])
  lines+=['BEGIN:VEVENT',f'UID:{a["slug"]}-{d.isoformat()}@kalendorius365.lt','DTSTAMP:20261017T120000Z','DTSTART;VALUE=DATE:'+d.strftime('%Y%m%d'),'DTEND;VALUE=DATE:'+(d+timedelta(days=1)).strftime('%Y%m%d'),'SUMMARY:'+esc(summary),'DESCRIPTION:'+esc(a['category']+'. '+a['summary']),'URL:https://kalendorius365.lt'+route(a),'TRANSP:TRANSPARENT','END:VEVENT']
 lines+=['END:VCALENDAR'];p=ROOT/f'site/assets/holiday-phase2-ics/{a["slug"]}-{y}.ics';p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(('\r\n'.join(map(folded,lines))+'\r\n').encode());return '/'+str(p.relative_to(ROOT/'site'))
def calendar(a,y,ds):
 mo=YEARS[y]['months'][ds[0].month-1];rows=[];selected={d.isoformat() for d in ds}
 for week in range(mo['weeks']):
  cells=[]
  for d in mo['grid'][week*7:week*7+7]:
   if not d['inMonth']:cells.append('<td aria-hidden="true"></td>');continue
   month_href=f'/{y}/{MONTHS[ds[0].month-1][0]}/' if y in HOLIDAY_YEARS else f'/?data={d["date"]}'
   picked=d['date'] in selected;dest=f'#datos-{y}' if picked else month_href
   cells.append(f'<td'+(' class="hd-picked"' if picked else '')+f'><a href="{dest}" aria-label="{d["day"]} d., {d["date"]}'+(': '+E(a['title']) if picked else ': mėnesio kalendorius')+f'">{d["day"]}</a></td>')
  rows.append('<tr>'+''.join(cells)+'</tr>')
 return f'<table class="hd-calendar"><caption>{E(MONTHS[ds[0].month-1][1])} {y}</caption><thead><tr>'+''.join(f'<th scope="col"><abbr title="{WD[i]}">{s}</abbr></th>' for i,s in enumerate(['Pr','An','Tr','Kt','Pn','Št','Sk']))+'</tr></thead><tbody>'+''.join(rows)+'</tbody></table>'
def media(a):
 m=NEW['media'].get(a['id'])
 if not m:raise ValueError('Verified media missing: '+a['id'])
 image=f'<img src="{E(m["src"])}" srcset="{E(m["srcset"])}" sizes="(max-width: 760px) 92vw, (max-width: 1200px) 42vw, 480px" width="{m["width"]}" height="{m["height"]}" alt="{E(m["caption"])}" fetchpriority="high" decoding="async">'
 return f'<figure class="hd-photo"><a class="hd-original" href="{E(m["commons_url"])}">{image}<span>{icon("external")} Originalas</span></a><figcaption><p>{E(m["caption"])}</p><p class="hd-credit"><a href="{E(m["commons_url"])}">{E(m["author"])}</a> · <a href="{E(m["license_url"])}">{E(m["license"])}</a>. <span class="hd-media-changes">{E(m["changes"])}</span>'+(f' <a href="{E(m["institution_url"])}">Pirminis šaltinis</a>.' if m.get('institution_url') else '')+f' <a href="/nuotrauku-licencijos/#{a["slug"]}">Nuotraukos licencija</a>.</p></figcaption></figure>'
def creator_metadata(m):
 author=m['author'].strip()
 if author=='Lietuvos Respublikos Aukščiausioji Taryba':
  return {'@type':'Organization','name':author}
 if author=='Hugo.arg ir Viktorija O.':
  return [{'@type':'Person','name':'Hugo.arg'},{'@type':'Person','name':'Viktorija O.'}]
 # Wikimedia captions sometimes append the holding institution after the
 # photographer. Keep the human creator distinct from that credit text.
 name=re.split(r'\s*(?:/|;)\s*',author,maxsplit=1)[0]
 if name.startswith('Karen Laubenstein, '):name=name.split(', ',1)[0]
 return {'@type':'Person','name':name}
def copyright_notice(m):
 # Use only documented license/attribution facts. The site does not claim
 # ownership of third-party images or infer a copyright holder from credit.
 author=m['author'];license=m['license']
 if license.startswith('Viešo naudojimo'):
  return f'Viešasis domenas; šaltinio nurodyta autorystė: {author}.'
 if license=='CC0':
  return f'CC0; šaltinio nurodyta autorystė: {author}.'
 return f'Licencija: {license}; šaltinio nurodyta autorystė: {author}.'
def image_object(m):
 url='https://kalendorius365.lt'+m['src']
 return {'@type':'ImageObject','url':url,'contentUrl':url,'caption':m['caption'],'creator':creator_metadata(m),'copyrightNotice':copyright_notice(m),'creditText':m['author'],'license':m['license_url'],'acquireLicensePage':m['commons_url'],'isBasedOn':m['commons_url']}
def brief(s):
 # A period in "2016 m.", "šv. Jono" or "J. Basanavičius" is not a
 # sentence boundary. Keep the complete sentence instead of clipping a teaser.
 abbreviations={'m','d','šv','str','p','a','pr','kr','t','y','pvz','kt','pan',
                'nr','g','r','sav','raj','apskr','val','min','sek','prof','dr',
                'doc','habil','kun','vysk','arkivysk'}
 boundaries=[]
 for match in re.finditer(r'(?<=[.!?])\s+(?=[„“"«(]?[A-ZĄČĘĖĮŠŲŪŽ0-9])',s):
  word=re.search(r'([A-Za-zĄČĘĖĮŠŲŪŽąčęėįšųūž]+)\.$',s[:match.start()])
  if word and (word[1].lower() in abbreviations or (len(word[1])==1 and word[1].isupper())):
   continue
  boundaries.append(match.start())
  if len(boundaries)==2:return s[:match.start()].strip()
 return s.strip()
def render(a):
 a=dict(a)
 archive=all(day<=EDITION_CUTOFF for day in occurrences(a,DETAIL_YEARS[0]))
 primary_year=HOLIDAY_YEARS[0] if archive else DETAIL_YEARS[0]
 available=([*HOLIDAY_YEARS,DETAIL_YEARS[0]] if archive else DETAIL_YEARS)
 year_range=f'{primary_year}–{DETAIL_YEARS[-1]}'
 ds=occurrences(a,primary_year)
 answer=' ir '.join(f'{readable(d)} ({WD[d.weekday()]})' for d in ds)
 a['meta_description']=f'{a["title"]} {primary_year} metais: kada? {answer}. Palyginkite {year_range} m. datas, savaitės dienas ir dienos statusą Lietuvoje.'
 legal=bool(a.get('holiday_ids'));status=('Taip, paprastai nedirbama' if legal else 'Papildomos nedarbo dienos nėra')
 # Flag day shares January 1 with a statutory holiday, but is not itself a DK entry.
 if a['id']=='lithuanian-flag-day':status='Sutampa su Naujųjų metų švente'
 legalids=[s for s in a['sources'] if s in ['law','memoriam-law','labour-code-2027']]
 otherids=[s for s in a['sources'] if s not in ['law','memoriam-law','labour-code','labour-code-future','labour-code-2027','e-tar-versions','flag-law']]
 panels=[]
 calendar_occurrences=[]
 year_options=''.join(f'<a href="#metai-{y}" data-hd-select="{y}">{str(y)+" (archyvas)" if archive and y==DETAIL_YEARS[0] else y}</a>' for y in available)
 for y in available:
  dates=occurrences(a,y);icsurl=ics(a,y,dates);d=dates[0];label=' ir '.join(readable(x) for x in dates)
  personal=a['id'] in {item['id'] for item in OLD['articles']+OLD['commemorations']}
  end_exclusive=(dates[-1]+timedelta(days=1)).isoformat()
  calendar_occurrences.append({'start':str(d), 'end_exclusive':end_exclusive, 'ics':icsurl})
  timings=''.join(f'<p class="hd-date-line"><time datetime="{x.isoformat()}">{E(readable(x))}</time><span>{WD[x.weekday()]}</span>'+ (f'<a class="hd-my-calendar" href="/?prideti={a["slug"]}&amp;data={x.isoformat()}">Į mano kalendorių</a>' if personal else '')+'</p>' for x in dates)
  month_slug=MONTHS[d.month-1][0]
  if y in HOLIDAY_YEARS:
   month_action=f'<a class="hd-secondary" href="/{y}/{month_slug}/">{icon("calendar")} Mėnesio kalendorius</a>'
   year_links=f'<nav class="hd-year-links" aria-label="{y} m. susiję kalendoriai"><a href="/sventes/{y}/">{y} m. šventės</a><a href="/{y}/">{y} m. spausdinamas kalendorius</a><a href="/sventes/{y}/{month_slug}/">Šio mėnesio švenčių gidas</a></nav>'
  else:
   month_action=f'<a class="hd-secondary" href="/?data={d}">{icon("calendar")} Rodyti kalendoriuje</a>'
   year_links=''
  panels.append(f'<section class="hd-year-panel" id="metai-{y}" data-hd-year="{y}" data-hd-label="{E(label)}"><div class="hd-month">{calendar(a,y,dates)}<p class="hd-key"><span aria-hidden="true"></span> Paryškintos šio gido datos</p></div><div class="hd-year-info" id="datos-{y}"><p class="eyebrow">{y} m. data</p>{timings}<p class="hd-rule">{icon("repeat")}{E(ruletext(a,dates))}</p><div class="hd-actions"><a class="hd-secondary" href="#prideti-i-kalendoriu">{icon("calendar")} Pridėti į kalendorių</a>{month_action}</div><p class="hd-help"><a href="{icsurl}" download>Metų įrašas (.ics)</a></p>{year_links}</div></section>')
 related=[]
 for key in a.get('related',[]):
  r=next((x for x in ARTICLES if x['id']==key or x['slug']==key),None)
  if r:related.append(f'<a href="{route(r)}"><span>{E(r["title"])}</span>{icon("arrow")}</a>')
 preserved=''
 if a['id'] in {x['id'] for x in OLD['articles']+OLD['commemorations']}:
  preserved='<details class="hd-archive"><summary>Daugiau apie istoriją ir papročius</summary><h3>Istorinis kontekstas</h3><p>'+E(a['history'])+'</p>'+cite(otherids)+'<h3>'+('Kalėdų papročiai ir tradicijos' if a['id']=='christmas' else 'Papročiai ir simboliai')+'</h3><p>'+E(a['traditions'])+'</p>'+cite(otherids)
  for context in a.get('context_sections',[]):
   h,b=context[:2];ss=context[2] if len(context)>2 else otherids;preserved+='<h3>'+E(h)+'</h3><p>'+E(b)+'</p>'+cite(ss)
  preserved+='</details>'
 faq=''.join(f'<details class="hd-faq"><summary>{E(q)}</summary><p>{E(ans)}</p></details>' for q,ans in a['faq'])
 commemorative=a['category'].startswith('Atmintina diena') or a['id']=='sv-kazimiero-diena'
 reading_class=' commemoration-reading' if commemorative else ''
 history_id=' id="istorija"' if commemorative else ''
 observance_id=' id="kur"' if commemorative else ''
 history_heading='Ką ši diena primena?' if commemorative else 'Reikšmė ir kilmė'
 observance_heading='Kaip minima Lietuvoje?' if commemorative else 'Ką verta žinoti'
 navigation='{% include commemoration-navigation.html %}' if commemorative else ''
 history_text=a['history'] if commemorative and not preserved else brief(a['history'])
 reading=f'''<div class="hd-reading{reading_class}"><section class="hd-meaning"{history_id}><div class="hd-section-heading"><h2>{history_heading}</h2><img src="/assets/visuals/holiday-phase2/{a['slug']}.svg" width="120" height="96" alt="" aria-hidden="true" loading="lazy"></div><p>{E(a['what'])}</p>{cite(legalids)}<p>{E(history_text)}</p>{cite(otherids)}{preserved}</section><section class="hd-plan"{observance_id}><p class="eyebrow">Prieš planuojant</p><h2>{observance_heading}</h2><p>{E(a['practical'])}</p>{cite(legalids) if any(w in a['practical'].lower() for w in ['nedarbo','dk ','įstatym','grafik','neperkeliama']) else ''}<a href="/sventes/2027/{MONTHS[ds[0].month-1][0]}/">2027 m. {E(MONTHS[ds[0].month-1][2])} švenčių gidas {icon('arrow')}</a></section>{{{{ page.reading_example }}}}</div>'''
 overview=f'{navigation}\n{reading}\n' if commemorative else ''
 result=f'''<article class="hd2{' commemoration-guide' if commemorative else ''}" data-hd-detail="{a['slug']}" data-default-year="{primary_year}" style="--hd-accent:{E(a.get('accent','#09674d'))};--hd-tint:{E(a.get('tint','#eff6f2'))}">
<header class="hd-hero"><div class="hd-hero-copy"><p class="eyebrow">Lietuvos šventės ir minėjimai</p><span class="hd-category">{E(a['category'])}</span><h1>{E(a['title'])} {primary_year}</h1><p class="hd-intro">{E(a['summary'])}</p><p class="hd-hero-date">{icon('calendar')}<span data-hd-selected-date>{E(' ir '.join(readable(d) for d in ds))}</span></p><p class="hd-status"><strong>Ar nedarbo diena?</strong> {E(status)}.</p><a class="hd-jump" href="#datos">Datos ir kalendorius {icon('arrow')}</a></div>{media(a)}</header>
<section class="hd-facts" aria-label="Svarbiausia apie dieną"><div><span class="hd-fact-label">Kada minima?</span><strong>{E(ruletext(a,ds))}</strong></div><div><span class="hd-fact-label">Ar nedarbo diena?</span><strong>{E(status)}</strong></div><div><span class="hd-fact-label">Patikrinta</span><strong><time datetime="2026-10-17">2026-10-17</time></strong><a href="#saltiniai">Šaltiniai ir rengimo principai</a></div></section>
{overview}<section class="hd-tool" id="datos" aria-labelledby="hd-tool-title"><div class="hd-section-heading"><div><p class="eyebrow">Planuokite tiksliai</p><h2 id="hd-tool-title">{E(a['title'])}: kada {year_range} metais?</h2></div><nav class="hd-years" aria-label="Datos pagal metus">{year_options}</nav></div>{''.join(panels)}<p class="hd-live visually-hidden" role="status" aria-live="polite"></p><button class="hd-secondary hd-print" type="button" data-print>Spausdinti puslapį</button></section>
{{% include event-calendar-links.html occurrences=page.event_calendar_occurrences event_title=page.breadcrumb_label default_year=page.event_calendar_default_year %}}
{reading if not commemorative else ''}
{('<section class="hd-faqs"><h2>Trumpi atsakymai</h2>'+faq+'</section>') if faq else ''}
<section class="hd-sources" id="saltiniai"><h2>Šaltiniai ir rengimo principai</h2><p>Šį gidą parengė Kalendorius365. Datos apskaičiuotos pagal svetainės kalendorių, dienos statusas sutikrintas su nurodytais teisės aktais, o istorinis kontekstas – su muziejų ir kitų institucijų šaltiniais. Konkrečių renginių programas ir vėlesnius teisės aktų pakeitimus tikrinkite pirminiuose šaltiniuose.</p><ul>{''.join(f'<li><a href="{E(SOURCES[s]["url"])}">{E(SOURCES[s]["title"])}</a> <span>{E(SOURCES[s].get("publisher",""))}</span></li>' for s in dict.fromkeys(a['sources']))}</ul><p class="hd-help">Turinys ir kalba peržiūrėti pasitelkiant dirbtinį intelektą. Šaltinių ir vaizdo licencijos patikra: <time datetime="2026-10-17">2026-10-17</time>. Nuotraukos kilmė bei naudojimo sąlygos nurodytos prie vaizdo.</p></section>
<nav class="hd-related" aria-label="Susijusios dienos"><h2>Pažinkite susijusias datas</h2><div>{''.join(related)}</div></nav></article>'''
 m=NEW['media'][a['id']]
 schema={'@context':'https://schema.org','@type':'Article','headline':f'{a["title"]} {primary_year}','description':a['meta_description'],'inLanguage':'lt-LT','mainEntityOfPage':'https://kalendorius365.lt'+route(a),'dateModified':EDITION_CUTOFF.isoformat(),'author':{'@type':'Organization','name':'Kalendorius365','url':'https://kalendorius365.lt/'},'publisher':{'@type':'Organization','name':'Kalendorius365','url':'https://kalendorius365.lt/'},'image':image_object(m)}
 result+='<script type="application/ld+json">'+json.dumps(schema,ensure_ascii=False).replace('</','<\\/')+'</script>'
 short_titles={'feb16':'Vasario 16-oji – data, reikšmė ir kalendorius','mar11':'Kovo 11-oji – data, reikšmė ir kalendorius','statehood':'Liepos 6-oji – Valstybės ir Tautiškos giesmės diena','assumption':'Žolinė – rugpjūčio 15-oji ir šventės reikšmė','all-souls':'Vėlinės – lapkričio 2-oji, datos ir tradicijos','freedom-defenders':'Laisvės gynėjų diena – Sausio 13-oji'}
 front={'title':a['title']+' '+year_range,'description':a['meta_description'],'holiday_phase2':True,'breadcrumb_label':a['title'],
        'event_calendar_occurrences':calendar_occurrences,'event_calendar_default_year':primary_year,'og_image':m.get('og_image',m['src']),'og_image_alt':m['caption'],'og_image_type':m.get('og_type','image/webp'),'og_image_width':m.get('og_width',m['width']),'og_image_height':m.get('og_height',m['height'])}
 p=ROOT/'site'/route(a).lstrip('/')/'index.html';p.parent.mkdir(parents=True,exist_ok=True);p.write_text('---\n'+'\n'.join(k+': '+json.dumps(v,ensure_ascii=False) for k,v in front.items())+'\n---\n'+result)
def hubs():
 render_hub(ROOT, ARTICLES, NEW['media'], OLD['sources'], MONTHS, HOLIDAY_YEARS, occurrences, readable)
 for year in HOLIDAY_YEARS:
  cards=[]
  for a in NEW['articles']:
   href=f'{route(a)}?metai={year}'
   cards.append(f'<article class="hd-hub-card"><p class="eyebrow">{E(a["category"])}</p><h3><a href="{href}">{E(a["title"])}</a></h3><p>{E(a["summary"])}</p><a href="{href}">Datos ir reikšmė →</a></article>')
  section='<section class="hd-hub-additions" aria-labelledby="hd-more-title"><h2 id="hd-more-title">Daugiau atmintinų dienų ir tradicijų</h2><p>Šios datos nėra papildomos šventinės nedarbo dienos. Kiekviename gide atskirai nurodytas įstatymo, religinis ar neoficialus statusas.</p><div class="hd-hub-grid">'+''.join(cards)+'</div></section>'
  p=ROOT/f'site/sventes/{year}/index.html';s=p.read_text();s=s.replace('---\n','---\nholiday_phase2_hub: true\n',1);p.write_text(s+section)
def run():
 assert len(ARTICLES)==31 and len({a['slug'] for a in ARTICLES})==31
 for a in ARTICLES:render(a)
 hubs();print(f'Phase 2: {len(ARTICLES)} detail guides, {len(ARTICLES)*len(DETAIL_YEARS)} ICS calendars; holiday directory and links to annual and monthly guides')
if __name__=='__main__':run()
