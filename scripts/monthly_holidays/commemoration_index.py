"""All commemorations from the same legal registry as the monthly pages."""
import json
from holiday_catalog import ROOT, YEARS, MONTHS, calendar_years, date_text, events_in_year, guide_links, guides
from datetime import date

CATEGORIES = {
    "H": ("history", "Istorija ir valstybė"),
    "C": ("culture", "Mokslas ir kultūra"),
    "P": ("community", "Visuomenė ir šeima"),
    "N": ("nature", "Sveikata ir gamta"),
    "S": ("careers", "Profesijos ir tarnybos"),
}


def catalogue():
    notes = {}
    for row in (ROOT / "data/editorial/commemoration-cards.psv").read_text().splitlines():
        path, group, note = row.split('|')
        if path in notes or group not in CATEGORIES or not note:
            raise ValueError(row)
        notes[path] = (*CATEGORIES[group],note)

    targets = guide_links(list(guides()))
    calendars = calendar_years()
    result = {}
    movable = set()
    for year in YEARS:
        entries = [item for item in events_in_year(year, calendars[year], targets)
                   if item['category']=='legally_commemorative']
        if {item["law_point"] for item in entries} != set(range(1,104)):
            raise ValueError(f"Unexpected statutory list in {year}")
        for item in entries:
            for title, href in item["links"]:
                category, label, copy = notes[href]
                if not (ROOT/"site"/href.strip("/")/"index.html").is_file():
                    raise ValueError("Guide missing: "+href)
                start = date.fromisoformat(item['date'])
                row = result.setdefault(href, dict(href=href, title=title, category=category,
                    label=label, copy=copy, month=start.month, dates={}, day=date_text(start),
                    rule=item["title"], point=item["law_point"]))
                if row["month"] != start.month or year in row["dates"]:
                    raise ValueError(f"Ambiguous date for {href}")
                if item["recurrence"]["type"]!="fixed":
                    movable.add(item["law_point"])
                row["dates"][year] = start.isoformat()
    if set(result) != set(notes) or not all(len(row['dates'])==len(YEARS) for row in result.values()):
        raise ValueError("Incomplete commemoration coverage")
    rows=sorted(result.values(),key=lambda row:row['dates'][YEARS[0]])
    return dict(groups=list(CATEGORIES.values()),total=len(rows),movable=len(movable),
                first=YEARS[0],last=YEARS[-1],
                months=[dict(name=name, key=f"{i:02}",items=[row for row in rows if row["month"]==i])
                        for i,(_,name,*_) in enumerate(MONTHS,1)])


if __name__=="__main__":
    content=catalogue()
    (ROOT/"site/_data/commemoration_index.json").write_text(json.dumps(content,ensure_ascii=False,indent=2)+"\n")
    print("Commemoration guides:",content["total"])
