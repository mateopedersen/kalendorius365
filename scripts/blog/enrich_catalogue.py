#!/usr/bin/env python3
"""Source-bound worked examples for public calendar/data pages, not visitor data."""
import calendar
import datetime as dt
import hashlib
import html
import json
import re
import subprocess
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[2]
SITE = ROOT / 'site'
MONTHS = ['sausis','vasaris','kovas','balandis','geguze','birzelis','liepa','rugpjutis','rugsejis','spalis','lapkritis','gruodis']
GEN = ['sausio','vasario','kovo','balandžio','gegužės','birželio','liepos','rugpjūčio','rugsėjo','spalio','lapkričio','gruodžio']
DAYS = ['pirmadienis','antradienis','trečiadienis','ketvirtadienis','penktadienis','šeštadienis','sekmadienis']
BEGIN = '<!-- K365_EDITORIAL_V2_START -->'
END = '<!-- K365_EDITORIAL_V2_END -->'
def e(text):return html.escape(str(text), quote=True)
def load(path):return json.loads((ROOT/path).read_text())
def link(route, label):return f'<a href="{e(route)}">{e(label)}</a>'
def p(text):return '<p>'+text+'</p>'
def decimal(value):return f'{value:.1f}'.replace('.',',')
def table(caption, heads, rows):
    return '<div class="table-scroll"><table class="data-table"><caption>'+e(caption)+'</caption><thead><tr>'+''.join('<th scope="col">'+e(t)+'</th>' for t in heads)+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+e(t)+'</td>'for t in row)+'</tr>' for row in rows)+'</tbody></table></div>'
def attach(route, body):
    path = SITE/route.strip('/')/'index.html'
    text = path.read_text()
    text = re.sub(r'\s*'+re.escape(BEGIN)+r'.*?'+re.escape(END)+r'\s*', '\n', text, flags=re.S)
    path.write_text(text.rstrip()+'\n\n'+BEGIN+'\n<section class="content-guide" data-editorial-review="20261103-v2">'+body+'</section>\n'+END+'\n')

def prepare():
    additions = {}
    print_years = load('data/holiday-years.json')
    years = json.loads(subprocess.check_output(
        ['ruby', '-rjson', '-r./lib/calendar', '-e', 'puts JSON.generate(ARGV.map { |year| Kalendorius.year(Integer(year)) })',
         *map(str, print_years)], cwd=ROOT, text=True))
    moon = load('data/lunar/calendar.json')
    moon['records'].extend(load('data/lunar/calendar-2030.json'))
    manifest = load('site/assets/data/manifest.json')['assets']
    def add(route, body):additions[route] = additions.get(route,'') + body
    for year in years:
        y = year['year']
        for month in year['months']:
            m = month['month']; route=f'/{y}/{MONTHS[m-1]}/'; days=month['days']
            work=year['work5'][m-1];compare=[]
            for other in years:
                om=other['months'][m-1];ow=other['work5'][m-1]
                compare.append((other['year'],om['length'],DAYS[dt.date(other['year'],m,1).weekday()],ow['days'],ow['hours']))
            # Compare the same month across years, including the change in
            # weekday and in shortened working days. Examples in decisions.json
            # use an individually selected date, plan and printable design.
            body=f'<h2>Kaip keičiasi {GEN[m-1]} darbo dienų skaičius?</h2>'
            body+=table(f'{GEN[m-1].capitalize()} mėnuo skirtingais metais',['Metai','Dienos','Pirmoji diena','Darbo dienos','Darbo valandos'],compare)
            dates = [str(int(value[-2:])) for value in work['shortened']]
            note = (f" Trumpiau dirbama {GEN[m-1]} {' ir '.join(dates)} d." if dates else '')
            hours = f"{work['days']} × 8" + (f" − {len(dates)}" if dates else "")
            body+=p(f'{y} m. {GEN[m-1]} mėnesio darbo valandos dirbant nuo pirmadienio iki penktadienio po aštuonias valandas skaičiuojamos taip: {hours} = {work["hours"]} val.{note} '+link(f'/darbo-dienos/{y}/','Palyginti su šešių dienų savaite')+'.')
            add(route,body)
        quarter=[]
        rates=[]
        for q in range(4):
            months=year['months'][q*3:q*3+3]
            five=year['work5'][q*3:q*3+3]
            six=year['work6'][q*3:q*3+3]
            days=sum(w['days'] for w in five)
            hours=sum(w['hours'] for w in five)
            quarter.append((f'{q+1} ketvirtis',sum(m['length']for m in months),days,hours))
            rates.append((f'{q+1} ketvirtis',days,hours,sum(w['days'] for w in six),sum(w['hours'] for w in six)))
        takeaway = {
            2027: 'Sausį, vasarį ir kovą iš viso susidaro 60 darbo dienų. Liepą, rugpjūtį ir rugsėjį jų yra penkiomis daugiau. Jei dirbsite tik pirmadieniais–penktadieniais, trečiam ketvirčiui galėsite skirti 41 valanda daugiau nei pirmam.',
            2028: 'Papildoma vasario diena tenka antradieniui. Pirmą ketvirtį susidaro 64 darbo dienos, o paskutinį tik 61. Rinkdamiesi, kada rengti ilgus mokymus, atkreipkite dėmesį ir į valandas. Skirtumas tarp šių ketvirčių yra 23 valandos.',
            2029: 'Pirmuosiuose trijuose ketvirčiuose susidaro po 63 darbo dienas. Vien iš jų skaičiaus nepamatysite, kad trečią ketvirtį dirbama viena valanda trumpiau. Tada trumpesnės ir liepos 5, ir rugpjūčio 14 dienos.',
            2030: 'Pirmą, antrą ir ketvirtą ketvirtį yra po 62 darbo dienas. Paskutinį ketvirtį trys iš jų bus trumpesnės, nes spalio 31, gruodžio 23 ir 31 d. yra švenčių išvakarės. Todėl paskutiniam ketvirčiui lieka 493 darbo valandos, dviem mažiau nei pirmajam.',
        }
        body=f'<h2>{y} metų planas ketvirčiais</h2>'+p(takeaway[y])
        body+=table(f'{y} metų ketvirčiai',['Laikotarpis','Kalendorinės dienos','Darbo dienos (5 d.)','Valandos'],quarter)
        body+=p('Lentelėje skaičiuojama penkių dienų savaitė, atmetamos šventinės dienos ir įvertinamas darbas jų išvakarėse. Jei dirbate slenkančiu grafiku, savaitgalius ir laisvas dienas sudėliokite '+link('/pamainu-grafikas/','pamainų planuoklyje')+'.')
        add(f'/{y}/',body)
        delta = sum(r[4] - r[2] for r in rates)
        hours_delta = ('tiek pat valandų' if delta==0 else f'{abs(delta)} val. '+('daugiau' if delta>0 else 'mažiau'))
        work_body = f'<h2>Kiek darbo valandų tenka kiekvienam {y} metų ketvirčiui?</h2>'
        work_body += p(f'Pasirinkus šešių dienų savaitę, darbo dienų per metus padaugėja. Skirtumas siekia {sum(r[3]-r[1] for r in rates)} d. Pagal šį grafiką per metus dirbama {hours_delta} nei dirbant penkias dienas per savaitę.')
        work_body += table('40 valandų savaitė pagal du grafikus',['Laikotarpis','5 d. savaitė, dienos','5 d. savaitė, valandos','6 d. savaitė, dienos','6 d. savaitė, valandos'],rates)
        work_body += p('Prieš perkeldami darbo laiką į savo planą, patikrinkite '+link(f'/sventes/{y}/',f'{y} metų šventes')+' ir '+link(f'/savaites/{y}/','savaičių ribas')+'.')
        add(f'/darbo-dienos/{y}/',work_body)
    # Lunar examples use exactly the same validated dataset as the rendered calendar.
    for y in (2027,2028,2029,2030):
        events=[v for v in moon['events'] if v['local_date'].startswith(str(y))]
        for m in range(1,13):
            prefix=f'{y}-{m:02d}';ev=[v for v in events if v['local_date'].startswith(prefix)]
            samples=[v for v in moon['records'] if v['date_local'].startswith(prefix)]
            first=ev[0];utc=dt.datetime.fromisoformat(first['utc'].replace('Z','+00:00'));local=utc.astimezone(ZoneInfo('Europe/Vilnius'))
            nearest=min(samples,key=lambda v:abs((dt.date.fromisoformat(v['date_local'])-dt.date.fromisoformat(first['local_date'])).days))
            body=f'<h2>Kurią valandą keičiasi pirmoji {GEN[m-1]} fazė?</h2>'
            body+=p(f'{e(first["label_lt"])} Lietuvos laiku: <strong>{first["local_date"]} {first["local_time"]}</strong>. Pagal UTC tai {utc:%Y-%m-%d %H:%M}. '
                    + ('Laiko juostos keičia ir kalendoriaus datą. ' if utc.date()!=local.date() else '')
                    + f'Kalendoriuje tos dienos paveikslėlis rodo apšviestą dalį vidurdienį ({decimal(nearest["illumination_fraction"]*100)} %).')
            select=[samples[0],samples[len(samples)//2],samples[-1]]
            body+=table('Kaip pasikeičia šio mėnesio vidurdienio vaizdas',['Lietuvos data','Geometrinio disko apšvietimas','Modelio laikotarpio pavadinimas'],[(v['date_local'],decimal(v['illumination_fraction']*100)+' %',v['phase_label_lt'])for v in select])
            add(f'/menulio-kalendorius/{y}/{MONTHS[m-1]}/',body)
        full=[v for v in events if v['phase']=='full'];new=[v for v in events if v['phase']=='new']
        add(f'/menulio-kalendorius/{y}/',f'<h2>Ką rodo {y} metų fazių seka?</h2>'+p(f'Pagal šiame kalendoriuje naudojamus USNO momentus {y} metų Lietuvos kalendorinėse datose yra <strong>{len(full)} pilnaties ir {len(new)} jaunaties momentai</strong>. Tai momentų skaičius tarp sausio pirmosios ir gruodžio paskutinės dienos, o ne fiksuota taisyklė visiems metams. Fazės ciklas neprasideda iš naujo pirmą mėnesio dieną.')+table('Metų ribos: pirmas ir paskutinis fazės momentas',['Riba','Fazė','Lietuvos data','Lietuvos laikas'],[(label,v['label_lt'],v['local_date'],v['local_time'])for label,v in [('Pirmas',events[0]),('Paskutinis',events[-1])]])+p('Mėnesio puslapyje atverkite tikslią datą ir palyginkite jos vidurdienio diską su fazės lentele. Spausdinami lapai bei interaktyvūs vaizdai remiasi tais pačiais duomenimis, tačiau yra skirtingos paskirties: lapas padeda planuoti ir žymėtis stebėjimus, o lentelė nurodo tikslią fazės akimirką. Visi laikai perskaičiuoti į Europe/Vilnius; prie kiekvieno mėnesio pateiktas konkretus UTC palyginimo pavyzdys.'))
    namedays=load('data/namedays/cc-by-sa-4.0/snapshot.json')['records']
    # Explicit examples from the monthly notes. Rebuild all date links from
    # the attributed source so an amended record cannot leave a dead shortcut.
    examples = (
        ('Povilas','Paulius','Viltė'), ('Gustis','Valentinas','Valentina'),
        ('Kazimieras','Daina','Juozas'), ('Aistė','Jurgita','Leonas'),
        ('Antanina','Monika','Irena'), ('Jonas','Petras','Povilas'),
        ('Marija','Mindaugas','Ona'), ('Rugilė','Aistė','Laima'),
        ('Mykolas','Marija','Gabrielius'), ('Teresė','Pranas','Pranciškus'),
        ('Martynas','Andrius','Milvydė'), ('Ieva','Mikas','Silvestras')
    )
    for m,names in enumerate(examples,1):
        records=[r for r in namedays if r['date'].startswith(f'{m:02d}-')]
        count=sum(len(r['names']) for r in records)
        distinct={n for r in records for n in r['names']}
        body=f'<h2>{GEN[m-1].capitalize()} vardai ir kitos jų datos</h2>'
        for name in names:
            assert name in distinct,(m,name)
            dates=[]
            for record in namedays:
                if name not in record['names']:continue
                mm,dd=map(int,record['date'].split('-'))
                dates.append(link(f'/vardadieniai/{MONTHS[mm-1]}/#diena-{dd:02}', f'{GEN[mm-1]} {dd} d.'))
            body+=p('<strong>'+e(name)+'</strong> · '+', '.join(dates))
        body+=p(f'Skirtingų vardų šį mėnesį: <strong>{len(distinct)}</strong>. Vardų ir datų porų: <strong>{count}</strong>. Prie konkrečios dienos rasite tos datos sąrašo šaltinį ir redakcijos numerį.')
        add(f'/vardadieniai/{MONTHS[m-1]}/',body)
    for year in years:
        y=year['year'];hs=year['holidays'];weekday=[h for h in hs if dt.date.fromisoformat(h['date']).weekday()<5]
        add(f'/sventes/{y}/',f'<h2>{y} metų šventės savaitgaliais ir darbo dienomis</h2>'+p(f'Šventinių dienų skaičius per metus: <strong>{len(hs)}</strong>. Dirbant nuo pirmadienio iki penktadienio {len(weekday)} iš jų pakeičia įprastas darbo dienas. Kitos sutampa su savaitgaliu.')+table('Pirmos ir paskutinės metų šventinės datos',['Riba','Data','Savaitės diena','Pavadinimas'],[(label,h['date'],DAYS[dt.date.fromisoformat(h['date']).weekday()],h['name'])for label,h in [('Pirma',hs[0]),('Paskutinė',hs[-1])]])+p('Planuodami atskirkite tris įrašus: pačią šventinę datą, patvirtintą renginį su valanda ir savo darbo grafiko išimtį. Vien pirmas įrašas kitų dviejų nepatvirtina. Kultūrinės ar profesinės progos, kurios nėra šiame šventinių dienų rinkinyje, savaime nesuteikia nedarbo dienos. '+link('/blogas/sventines-ir-atmintinos-dienos/','Gide apie datų statusą')+' pateikiamas Vasario 16-osios ir Sausio 13-osios palyginimas.'))
    for y in (2027,2028,2029,2030):
        dates=[dt.date(y,1,1),dt.date(y,12,31)]
        add(f'/savaites/{y}/',f'<h2>{y} metų ribinių datų patikra</h2>'+table('Kalendorinių ir ISO savaitės metų skirtumas',['Kalendorinė data','Savaitės diena','ISO savaitės metai','ISO savaitė'],[(d.isoformat(),DAYS[d.weekday()],d.isocalendar().year,d.isocalendar().week)for d in dates])+p('Perduodami ataskaitą nurodykite ir savaitės metus, jei naudojate ISO numerį. Vien pirmadienio nustatymas pirmuoju stulpeliu dar nepasako, kaip programa apibrėžia pirmą metų savaitę. Jei kitas įrankis rodo kitą numerį, palyginkite būtent metų ribos datą ir jo nustatymus. '+link('/blogas/iso-savaiciu-numeriai/','Išsamus 2027 metų sausio pavyzdys')+' paaiškina, kodėl kalendorinė sausio pirmoji gali priklausyti ankstesnių metų savaitei.'))
    total=sum(len(r['names'])for r in namedays);unique={n for r in namedays for n in r['names']}
    add('/vardadieniai/','<h2>Ką skaičiuoja šis vardų rinkinys?</h2>'+p(f'Visoje išsaugotoje redakcijoje yra <strong>{len(namedays)} kalendorinės datos, vardų įrašų – {total}, skirtingų tiksliai užrašytų vardų formų – {len(unique)}</strong>. Skaičiai apibūdina šaltinio sąrašus, o ne Lietuvos gyventojų statistiką. Vienas vardas gali būti susietas su keliomis datomis; rašybos variantai savaime nesujungiami į vieną tariamai tą patį žmogų.')+p('Mėnesio puslapyje rasite atskirą aprėpties suvestinę, konkretų datos pavyzdį ir nuorodą į išsaugotą šaltinio redakciją. Tai leidžia atsekti, iš kur paimtas įrašas. Jei jūsų šeimoje vardadienis minimas kitą dieną, tai savaime nepaverčia bendruomenės redaguojamo sąrašo oficialiu registru. Pasirinkite jums sutartą datą ir kalendoriuje palikite aiškų priminimą.'))
    # Purpose-specific noindex share pages get exact artifact/version context,
    # never a duplicated800-word essay or relabelled historical forecast.
    sharing=load('site/_data/sharing.json')['pages']
    archived=[r for route,r in sharing.items() if '/v-' in route and r['kind']=='horoscope']
    saved_dates=sorted({r['contentDate']for r in archived})
    add('/horoskopai/istorija/','<h2>Šio archyvo aprėptis</h2>'+p(f'Šiame leidime išsaugotų ženklo publikacijų – {len(archived)}, skirtingų turinio datų – {len(saved_dates)}. Pirma išsaugota data yra {saved_dates[0]}, paskutinė – {saved_dates[-1]}. Tai tik faktiškai paskelbtų kopijų sąrašas, o ne teiginys, kad turime visų ankstesnių metų horoskopus.')+p('Tas pats ženklas čia kartojasi skirtingomis datomis, o viena data gali turėti atskiras turinio versijas. Nuorodoje nurodytas identifikatorius padeda jas atskirti. Praeities kopija neperrašoma kaip naujos dienos prognozė. Aktualų dvylikos ženklų rinkinį atverkite '+link('/horoskopai/','dienos horoskopų puslapyje')+'.'))
    assets={a['stem']:a for a in manifest}
    for route,record in sharing.items():
        if route.startswith('/dalintis/kalendorius/'):
            asset=assets[record['templateId']];dimensions=asset.get('dimensions',{})
            rows=[('PDF',str(asset['files']['pdf']['bytes'])+' baitų'),('WebP',str(asset['files']['webp']['bytes'])+' baitų'),('Popierius',asset.get('paper','A4')),('Kryptis','Gulsčias'if asset['landscape']else'Stačias')]
            if dimensions:rows.append(('WebP matmenys',f'{dimensions["width"]} × {dimensions["height"]} px'))
            body='<h2>Šio pasirinkto failo duomenys</h2>'+table('Atsisiuntimo duomenys pagal patikrintą failų manifestą',['Savybė','Reikšmė'],rows)
            body+=p('Viršuje matote lengvą peržiūros kopiją. Spausdinimui naudokite PDF atsisiuntimą, o įterpimui kaip vaizdą – visą WebP failą. Vien failo dydis nenusako, kiek vietos liks jūsų ranka rašomam tekstui. Pirmiausia atverkite pasirinktą dokumentą ir patikrinkite jo popierių bei orientaciją. Šioje bendrinamoje nuorodoje nėra jūsų naršyklėje saugomų asmeninių įvykių.')
            add(route,body)
        elif re.search(r'/horoskopai/[^/]+/\d{4}-\d\d-\d\d/v-',route):
            body='<h2>Kaip atskirti šią kopiją nuo naujausio teksto?</h2>'+table('Išsaugotos publikacijos tapatybė',['Savybė','Reikšmė'],[('Turinio data',record['contentDate']),('Versija',record['contentVersion']),('Ženklas',record['signName'])])+p('Šis adresas išsaugo nurodytos datos publikaciją. Vėlesnis svetainės atnaujinimas nepaverčia jos naujos dienos horoskopu. Dabartinį tekstą rasite atskiroje ženklo nuorodoje viršuje. Senas tekstas čia paliekamas bendrinamos nuorodos vientisumui; jis skirtas pramogai ir apmąstymui, o ne moksliniam ateities ar asmenybės vertinimui.')
            add(route,body)
    # Hand-authored route notes contain specific reader tasks, not spun template prose.
    notes=ROOT/'data/editorial/route-notes.txt'
    if notes.exists():
        for block in notes.read_text().split('@@ ')[1:]:
            route,body=block.split('\n',1);add('/'+route.strip().strip('/')+'/' if route.strip().strip('/') else '/',body.strip())
    decisions=[]
    for route,body in additions.items():
        # Calendar galleries, individual observances and festival profiles have
        # their own article slots. Don't repeat those notes after the tables.
        if not route.startswith(('/sventes/', '/renginiai/', '/dalintis/', '/saule/')) and not re.match(r'^/20[0-9]{2}/|^/menulio-kalendorius/[0-9]{4}/[^/]+/|^/horoskopai/[^/]+/v-|^/horoskopai/istorija/', route):
            body += '{{ page.reading_example }}'
        elif route == '/sventes/':
            body += '{{ page.reading_example }}'
        attach(route,body)
        decisions.append({'route':route,'added_words':len(re.findall(r'\b[^\W\d_][\w-]*\b',re.sub('<[^>]+>',' ',body))), 'sha256':hashlib.sha256(body.encode()).hexdigest(),'review':'AI-assisted source-bound calculation/example review; no independent human editor claimed'})
    output=ROOT/'docs/adsense-v2/catalogue-enrichment.json';output.parent.mkdir(parents=True,exist_ok=True);output.write_text(json.dumps(decisions,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps({'enriched_catalogue_routes':len(decisions)}))
if __name__=='__main__':prepare()
