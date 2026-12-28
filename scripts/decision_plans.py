#!/usr/bin/env python3
"""Build the Lithuanian planner sections from the site's approved calendar data.

One page record per itinerary, no requests to external services. Each activity
starts with a real, usable calculation so it works before JavaScript loads.
"""
import calendar
import datetime as dt
import json
import subprocess
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
NOTES = ROOT / 'data/editorial'
MONTHS = json.loads((ROOT/'data/calendar.json').read_text())['months']
WEEKDAYS = 'Pirmadienis Antradienis Trečiadienis Ketvirtadienis Penktadienis Šeštadienis Sekmadienis'.split()
DAY_NAMES = 'pirmadienį antradienį trečiadienį ketvirtadienį penktadienį šeštadienį sekmadienį'.split()
ABBR = 'Pr An Tr Kt Pn Št Sk'.split()
LAW = ('https://e-seimas.lrs.lt/portal/legalAct/lt/TAD/10c6bfd07bd511e6a0f68fd135e6f40c/asr', 'Darbo kodekso 123 straipsnis')
LIGHT = ('https://aa.usno.navy.mil/faq/RST_defs', 'Saulėtekis ir prieblanda pagal JAV karinio jūrų laivyno observatoriją')
ENGINE = ('https://github.com/cosinekitty/astronomy', 'Kaip skaičiuojama dangaus kūnų padėtis')
YEARS = range(2027, 2031)


def read_rows(name, length):
    for n, line in enumerate((NOTES/name).read_text(encoding='utf8').splitlines(), 1):
        if not line.strip() or line.startswith('#'):
            continue
        fields = [s.strip() for s in line.split('|')]
        if len(fields) != length or not all(fields):
            raise ValueError(f'{name} line {n}: expected {length} fields')
        yield fields


def compact(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',', ':'))


def table(headers, rows):
    return {'headers':headers, 'rows':rows}


def add(pages, route, kind, title, intro, links, **extra):
    if route in pages or not route.startswith('/') or not route.endswith('/'):
        raise ValueError(f'Duplicate or invalid route {route}')
    if len({link[0] for link in links})!=len(links):
        raise ValueError(f'Duplicate destination on {route}')
    refs = []
    for href, label in links:
        u = urlsplit(href)
        if not label or href == route or not (href.startswith('https://') or (href.startswith('/') and not u.netloc)):
            raise ValueError(f'{route} invalid link: {href}')
        refs.append(dict(href=href, label=label, external=bool(u.netloc)))
    pages[route] = dict(kind=kind, title=title, intro=intro, references=refs, **extra)


def period(year, month):
    return f'{year} m.' + (f' {MONTHS[month-1][2]}' if month else '')


def route(year, month, suffix=''):
    return f'{suffix}/{year}/' + (f'{MONTHS[month-1][0]}/' if month else '')


def interval(iso, end=None):
    date = dt.date.fromisoformat(iso)
    label = f'{MONTHS[date.month-1][2]} {date.day} d.'
    if end and end != iso:
        label += ' iki ' + interval(end)
    return label


def calendar_page(pages, year, month, days, weekday, note, asset):
    dates = [d for d in days if d['weekday'] == weekday]
    selected = [d for d in dates if not d['holidays']]
    def row(d):
        blocked = ', '.join(h['name'] for h in d['holidays'])
        return [d['date'], f"{d['isoYear']} / {d['isoWeek']:02}", blocked or 'Galima planuoti']
    title = 'Kiek kartų galima susitikti tą pačią savaitės dieną?'
    jump = route(year,month,'/sventes')
    payload = dict(days=[[d['date'],d['weekday'],d['isoYear'],d['isoWeek'],row(d)[2] if d['holidays'] else ''] for d in days])
    links = [(asset['pdf'],f'PDF „{asset["name"]}“'),(asset['webp'],'Rinktis atsisiunčiamą paveikslėlį' if not month else 'atsisiunčiamą paveikslėlį'),(jump, 'Šventės ir laisvos dienos'), LAW]
    add(pages,route(year,month),'series',title,note,links,
        monthly=bool(month),kicker=f'{period(year,month)} susitikimų planas', dataset=compact(payload),
        choice=weekday, options=[[i+1,w] for i,w in enumerate(WEEKDAYS)], control='Savaitės diena',
        result=f'Tinkamų datų skaičius: {len(selected)} iš {len(dates)}. Šventės praleidžiamos.',
        table=table(['Data','ISO metai / savaitė','Žyma'], [row(d) for d in dates]),
        explanation='Sąraše paliktos ir savaitgalio datos, jei pasirinkote šeštadienį ar sekmadienį. Į failą patenka tik nešventinės datos. Mokyklos atostogas ir asmeninius planus patikrinkite atskirai.')


def breaks(days, budget):
    """Rank whole intervals inside the period, without silently crossing a year."""
    plans = []
    for start in range(len(days)):
        leave = []
        for end in range(start, len(days)):
            day = days[end]
            if day['weekday'] <= 5 and not day['holidays']:
                leave.append(day['date'])
            if len(leave) > budget:
                break
            if len(leave) == budget:
                plans.append([days[start]['date'],day['date'],end-start+1,list(leave)])
    return sorted(plans,key=lambda p: (-p[2],p[0]))


def holiday_page(pages,year,month,days,note):
    plans = [breaks(days,k) for k in range(3)]
    best = [group[0] for group in plans]
    rows = [[str(i),f'{start} – {end}',length,', '.join(leave) or 'Nereikia'] for i,(start,end,length,leave) in enumerate(best)]
    p = period(year,month)
    start=days[0]['date']
    end=days[-1]['date']
    add(pages,route(year,month,'/sventes'),'rest','Kada verta pasiimti vieną ar dvi laisvas dienas?',note,
        [(route(year,month),'Spausdinamas kalendorius'),('/atostogu-planavimas/','Atostogų planavimas'),LAW],
        kicker=p+' poilsio galimybės', dataset=compact(dict(days=[[d['date'],d['weekday']<=5 and not d['holidays']] for d in days])),
        start=start,end=end,control='Išvykti ne anksčiau kaip',
        table=table(['Atostogų dienų skaičius','Laikotarpis imtinai','Iš viso dienų','Kada prašyti laisvo laiko'],rows),
        result=f'Ilgiausia pertrauka be atostogų dienų trunka {best[0][2]} d.',
        explanation='Lyginami visi laikotarpiai nuo pasirinktos datos iki '+interval(end)+' imtinai. Renkamas ilgiausias tarpas su nurodytu atostogų dienų skaičiumi, o vienodo ilgio atveju pirmasis. Skaičiuojama dirbant nuo pirmadienio iki penktadienio. Dėl atostogų reikia susitarti su darbdaviu.')


def observations(nights,month,limit):
    selected=[]
    for m in [month] if month else range(1,13):
        group=[n for n in nights if int(n[0][5:7])==m and n[2] >= limit and n[4]>0]
        group.sort(key=lambda n: -n[2])
        selected.extend(group[:3 if month else 1])
    return selected


def moon_page(pages,year,month,nights,note):
    prefix=f'{year}-{month:02d}' if month else str(year)
    data=[[date,n['time'],n['elevation'],n['az'],n['lit']] for date,n in nights.items() if date.startswith(prefix)]
    limit=10 if observations(data,month,10) else 5
    picked=observations(data,month,limit)
    summary = ('Išrinkti iki trijų vakarų, kai Mėnulis tuo metu aukščiausiai.' if month else
               'Kiekvieną mėnesį rodome po vieną aukščiausiai matomo Mėnulio vakarą, jei pasiekta pasirinkta riba.')
    rows=[[d,t,f'{a:.2f}°'.replace('.',','),f'{az}°',f'{lit} %'] for d,t,a,az,lit in picked]
    add(pages,route(year,month,'/menulio-kalendorius'),'moon','Kada Mėnulio ieškoti virš stogų Vilniuje?',note,
        [(f'/menulio-kalendorius/{year}/','Visų metų fazės') if month else ('/menulio-fazes/','Fazių datos'),('/astronominis-kalendorius/','Kiti dangaus reiškiniai'),LIGHT,ENGINE],
        kicker=f'{period(year,month)} vakarai',dataset=compact(dict(nights=data,month=month)),
        month_view=bool(month),choice=limit,control='Mažiausias aukštis virš horizonto',options=[[t,f'{t}°'] for t in [1,5,10,20,30,45]],
        result=summary, table=table(['Data','Laikas','Aukštis','Azimutas','Apšviesta'],rows),
        explanation='Kiekvieną dieną patikriname vieną momentą Vilniuje, civilinės prieblandos pabaigą suapvalinę pirmyn iki 5 min. Lietuvos laiku. Mėnulis kitu metu gali būti aukščiau. Kryptis matuojama nuo šiaurės pagal laikrodžio rodyklę. Rytai yra 90°, pietūs 180°, vakarai 270°. Neįtraukiame iki nulio suapvalintos apšviestos dalies. Debesys ir pastatai gali užstoti vaizdą.')


def minutes(t):
    h, m = (int(k) for k in t.split(':'))
    return 60*h+m


def dates_label(dates):
    spans = []
    for d in dates:
        if not spans or d != spans[-1][1]+1:
            spans.append([d,d])
        else:
            spans[-1][1]=d
    return ', '.join(str(a) if a==b else f'{a}–{b}' for a,b in spans) or 'Nė vienos'


def daylight_rows(light, minute, length):
    rows=[]
    for n, month in enumerate(light):
        fits=[i+1 for i,(rise,setting) in enumerate(month) if rise <= minute and minute+length <= setting]
        rows.append([MONTHS[n][1],len(fits),dates_label(fits)])
    return rows


def sun_pages(pages,cities):
    used=set()
    for key,start,duration,title,intro in read_rows('light-activities.psv',5):
        c=cities[key]
        light=[[] for _ in range(12)]
        for date,(rise,setting) in sorted(c['light'].items()):
            day=dt.date.fromisoformat(date)
            month=light[day.month-1]
            assert day.year==2027 and day.day == len(month)+1 and minutes(rise)<minutes(setting)
            month.append([minutes(rise),minutes(setting)])
        assert sum(map(len,light))==365
        period_start=minutes(start)
        period_end=period_start+int(duration)
        rows=daylight_rows(light,period_start,int(duration))
        assert len(rows)==12 and 0<period_start<period_end<1440
        finish=f'{period_end//60:02d}:{period_end%60:02d}'
        label=f"{c['locative']} nuo {start} iki {finish} šviesu tiek dienų per metus: {sum(r[1] for r in rows)} iš 365."
        add(pages,f'/saule/{key}/','sun',title,intro,
            [(f'/orai/{c["weather"]}/#isvykos-laikas','Palyginti šviesą dviejose vietovėse'),('/2027/','2027 m. savaitės dienos'),LIGHT],
            dataset=compact(dict(months=light,where=c['locative'])), result=label,
            start=start,length=duration,control='Pradžia Lietuvos laiku',
            kicker=f'2027 m. dienos šviesa {c["locative"]}',table=table(['Mėnuo','Dienų skaičius','Tinkamos mėnesio dienos'],rows),
            explanation='Įtraukta diena, jei po saulėtekio iki saulėlydžio telpa visa nurodyta trukmė. Skaičiuojamos visos minutės ties atviru horizontu, įskaitant savaitgalius. Mėnesio dienų stulpelyje abu intervalo galai įskaičiuoti. Reljefas ir debesys gali sumažinti apšviestumą.')
        used.add(key)
    if used!=set(cities):
        raise ValueError(f'Missing solar plans: {used ^ set(cities)}')


def collections(pages, years, nights):
    manifest = json.loads((ROOT/'site/assets/data/manifest.json').read_text())['assets']
    verified = {(a['year'],a.get('month') or 0,a['design']):a for a in manifest
                if a['kind'] in ('annual','monthly') and a.get('verification',{}).get('status')=='passed'}
    for year in years:
        y=year['year']
        plans = list(read_rows(f'cases-{y}.psv',6))
        if [int(p[0]) for p in plans]!=list(range(13)):
            raise ValueError(f'Expected all months of {y}')
        all_days = [day for m in year['months'] for day in m['days']]
        for number,weekday,cal,holiday,moon,design in plans:
            m=int(number)
            days=year['months'][m-1]['days'] if m else all_days
            assert len(days)==(calendar.monthrange(y,m)[1] if m else 365+int(calendar.isleap(y)))
            for d in days:
                iso=dt.date.fromisoformat(d['date']).isocalendar()
                assert tuple(iso)==(d['isoYear'],d['isoWeek'],d['weekday'])
            calendar_page(pages,y,m,days,int(weekday),cal,verified[(y,m,design)])
            holiday_page(pages,y,m,days,holiday)
            moon_page(pages,y,m,nights,moon)


def year_records():
    return json.loads(subprocess.check_output(
        ['ruby','-rjson','-r./lib/calendar','-e','puts JSON.generate((2027..2030).map { |y| Kalendorius.year(y) })'],
        cwd=ROOT,text=True))


def sign_tables(pages, ingress):
    """Pair adjacent ingresses. Capricorn ends in the following January."""
    vilnius = ZoneInfo("Europe/Vilnius")
    signs = json.loads((ROOT/"site/_data/horoscope_signs.json").read_text())
    def stamp(iso):
        instant = dt.datetime.fromisoformat(iso.replace("Z", "+00:00"))
        def rounded(t):
            return int((t.replace(tzinfo=dt.timezone.utc).timestamp()+30)//60)
        # Two minute counts allow identical historical clocks without relying on
        # the timezone data or locale in the visitor's browser.
        return [rounded(instant.astimezone(vilnius)), rounded(instant)]

    def text(pair):
        return dt.datetime.fromtimestamp(pair[0]*60, dt.timezone.utc).strftime("%Y-%m-%d %H:%M")

    values = {int(y):list(map(stamp,items)) for y,items in ingress.items()}
    order = [10,11,*range(10)]
    for i,sign in enumerate(signs+[None]):
        if sign:
            path = "/horoskopai/"+sign["key"]+"/"
            spans = [[values[y][i],values[y+int(i==9)][(i+1)%12]] for y in range(1900,2031)]
            record = {"spans":spans, "name":sign["name"]}
            rows = [[text(a),text(b)] for a,b in spans[-4:]]
            headers = ["Ženklo pradžia","Kito ženklo pradžia"]
            result = sign["name"]+" · Lietuvos laiku nuo 2027 m."
            control = "Pirmieji metai"
        else:
            path = "/zodiakas/"
            record = {"names":[signs[j]["name"] for j in order],
                      "years":[[values[y][j] for j in order] for y in range(1900,2031)]}
            rows = [[name,text(t)] for name,t in zip(record["names"],record["years"][127])]
            headers = ["Ženklas","Pradžia"]
            result = "2027 m. · Lietuvos laiku"
            control = "Metai"
        pages[path].update(kind="ingress", table=table(headers,rows), control=control, dataset=compact(record),
                           result=result, choice=2027, explanation=(
                               "Skaičiuojame, kada regimoji Saulės ekliptinė ilguma pasiekia " +
                               (str(i*30)+"°." if sign else "kiekvieno 30° ruožo pradžią.") +
                               " Ribos suapvalintos iki minutės. Senoms datoms pasitikrinkite anuomet galiojusį vietos laiką. "
                               "Tai tropinio zodiako dalys. Žvaigždynų ribos danguje kitokios."))


def annual_tools(pages, years):
    """Daily amounts for the two published schedules, plus ISO week pivots."""
    holidays = {h['date']: h['name'] for y in years for h in y["holidays"]}
    holidays['2031-01-01'] = 'Naujųjų metų diena'
    for y in years:
        year = y['year']
        short5, short6 = ({v for m in y[k] for v in m["shortened"]} for k in ("work5","work6"))
        days = []
        for month in y['months']:
            for day in month['days']:
                iso, wd = day['date'], day['weekday']
                h5 = 0 if wd>5 or day['holidays'] else 8-int(iso in short5)
                h6 = 0 if wd>6 or day['holidays'] else (5 if wd==6 else 7)-int(iso in short6)
                days.append([iso,h5,h6])
        totals = [[schedule, sum(row[idx]>0 for row in days),len(short),sum(row[idx] for row in days)]
                  for idx,schedule,short in [(1,'5 d.',short5),(2,'6 d.',short6)]]
        for n in range(2):
            assert totals[n][1:]==[sum(m[f] if f!='shortened' else len(m[f])
                                       for m in y['work'+str(n+5)]) for f in ('days','shortened','hours')]
        if year==2027:
            assert totals==[['5 d.',252,7,2009],['6 d.',302,10,2004]]
        path = f'/darbo-dienos/{year}/'
        pages[path].update(
            kind='capacity', start=days[0][0], end=days[-1][0],
            dataset=compact({'days':days}),
            table=table(['Savaitė','Darbo d.','Trumpesnių d.','Val.'],totals),
            result=f'Abi datos įskaitytos. Lyginamų kalendorinių dienų skaičius: {len(days)}.',
            explanation='Penkių dienų pavyzdyje dirbama po 8 val., šešių dienų grafike po 7 val. ir šeštadienį 5 val. Prieš šventę dirbama valanda trumpiau. Asmeninės atostogos ir individualios išimtys neįtrauktos.')
        blocks = {}
        for idx in [1,2]:
            runs=[]
            for day,hours in [(v[0],v[idx]) for v in days]:
                if hours>0: continue
                if runs and (dt.date.fromisoformat(day)-dt.date.fromisoformat(runs[-1][1])).days==1:
                    runs[-1][1]=day
                    runs[-1][2]+=1
                else:
                    runs.append([day,day,1])
            blocks[str(idx+4)]=runs
        rows=[row for row in blocks["5"] if row[2]>=3]
        path=f'/nedarbo-dienos/{year}/'
        pages[path].update(
            kind='windows', choice=3, dataset=compact(blocks),
            result=f'Bent 3 d. iš eilės, dirbant 5 d. per savaitę. Laikotarpių skaičius: {len(rows)}.',
            explanation=f'Skaičiuojame tik {year} metų datas, nepridedame atostogų. Pagal šešių darbo dienų modelį šeštadienis yra darbo diena, jei ji nėra šventinė.',
            table=table(['Nuo','Iki imtinai','Dienų'],rows))
        # Use the ISO week year, not the calendar year. An ISO week can
        # contain days in both December and January.
        week_count=dt.date(year,12,28).isocalendar()[1]
        days = [dt.date.fromisocalendar(year,w,i).isoformat() for w in range(1,week_count+1) for i in range(1,8)]
        first = {2027:1,2028:9,2029:1,2030:1}[year]
        weekday = {2027:1,2028:2,2029:1,2030:1}[year]
        rows = [[w,days[(w-1)*7+weekday-1],holidays.get(days[(w-1)*7+weekday-1],'Galima planuoti')]
                for w in range(first,week_count+1,2)]
        path=f'/savaites/{year}/'
        n=sum(row[1] in holidays for row in rows)
        pages[path].update(
            kind='cycles', choice=weekday, first=first, options=[[i+1,w] for i,w in enumerate(WEEKDAYS)],
            dataset=compact({'days':days, 'holidays':{day:holidays[day] for day in days if day in holidays}}),
            last=week_count,
            result=f'Pasikartojimų skaičius: {len(rows)}. Su šventėmis sutampa: {n}.',
            table=table(['ISO savaitė','Data','Žyma'],rows),
            explanation=f'Ribos nustatomos pagal {year} ISO metus. CSV faile matysite visas pasirinktas datas. Šventės pažymėtos, bet savaičių ritmas po jų nesikeičia.')



def build():
    years=year_records()
    sky=json.loads(subprocess.check_output(['node','scripts/sky-plans.mjs'],cwd=ROOT,text=True))
    pages={}
    collections(pages, years, sky['nights'])
    sun_pages(pages, sky['registry'])
    editorial(pages,years)
    sign_tables(pages, sky["ingress"])
    annual_tools(pages,years)
    if len({page['intro'] for page in pages.values()})!=len(pages):
        raise ValueError('Repeated plan or introduction')
    for route_name in pages:
        if not (ROOT/'site'/route_name.strip('/')/'index.html').is_file():
            raise ValueError(f'No source for {route_name}')
    # Keep the explanatory notes on both rights pages without listing them in search.
    rights_notes = {key: pages.pop(key) for key in ('/nuotrauku-licencijos/', '/oru-saltiniai/')}
    (ROOT/'site/_data/rights_notes.json').write_text(compact(rights_notes)+'\n')
    if __package__:
        from .reader_notes import enrich, write_reading_index
        from .observing import publish
    else:
        from reader_notes import enrich, write_reading_index
        from observing import publish
    enrich(pages)
    missing_notes = sorted(path for path, page in pages.items() if not page.get('note'))
    if missing_notes:
        raise ValueError(f'Missing editorial notes for {missing_notes}')
    publish(pages, sky['visits'], MONTHS)
    write_reading_index(pages)
    (ROOT/'site/_data/decisions.json').write_text(compact(pages)+'\n')
    print(f'Local planning guides: {len(pages)}',Counter(p['kind'] for p in pages.values()))


def editorial(pages, years):
    references = {
        "law": LAW, "light": LIGHT, "engine": ENGINE,
    }
    for key, href, label in read_rows("references.psv", 3):
        if key in references:
            raise ValueError(f"Duplicate source {key}")
        references[key] = (href, label)

    for file in sorted(NOTES.glob("notes-*.psv")):
        for path, kicker, title, body, first, second, related, reference in read_rows(file.name, 8):
            dest, label = related.split(" ", 1)
            if not dest.startswith("/") or not (ROOT / "site" / dest.strip("/") / "index.html").is_file():
                raise ValueError(f"Broken topic link from {path}: {dest}")
            links = [(dest, label)]
            if reference != "-":
                links.extend(references[key] for key in reference.split(","))
            add(pages, path, "guide", title, body, links,
                kicker=kicker, steps=[first, second])


if __name__=='__main__':
    build()
