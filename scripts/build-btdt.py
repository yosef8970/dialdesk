#!/usr/bin/env python3
"""Facts about family trips from beentheredonethattrips.com, a public website
of a frum family's trips, for data/community/btdt-trips.csv.

Facts only: the place's name, town, address, phone, hours, price, drive times,
the site's own categories and simple yes/no things (picnic tables, a
playground). Never the review's words and never its pictures. Every row keeps
the page it came from and the date the family wrote.

The pages are read once from the site's public list, a hundred at a time and
slowly (robots.txt allows it):
  https://beentheredonethattrips.com/wp-json/wp/v2/posts?per_page=100&page=N
Run: python3 -I scripts/build-btdt.py FOLDER   (FOLDER holds posts.json and
categories.json, saved from the site), then node scripts/build-data.js
"""
import csv, html, json, os, re, sys

D = sys.argv[1]
P = json.load(open(os.path.join(D, 'posts.json')))
C = {c['id']: c['name'] for c in json.load(open(os.path.join(D, 'categories.json')))}
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'community', 'btdt-trips.csv')

ST = {'alabama': 'AL', 'arizona': 'AZ', 'california': 'CA', 'colorado': 'CO', 'connecticut': 'CT', 'delaware': 'DE', 'florida': 'FL', 'georgia': 'GA', 'kentucky': 'KY', 'louisiana': 'LA', 'maine': 'ME', 'maryland': 'MD', 'massachusetts': 'MA', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new york': 'NY', 'north carolina': 'NC', 'ohio': 'OH', 'pennsylvania': 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'tennessee': 'TN', 'utah': 'UT', 'vermont': 'VT', 'virginia': 'VA', 'washington': 'WA', 'wyoming': 'WY'}
PROV = {'ON': 'Canada', 'QC': 'Canada', 'BC': 'Canada', 'AB': 'Canada'}
LAND = ['Israel', 'Canada', 'England', 'France', 'Switzerland', 'Belgium', 'Germany', 'Poland', 'Netherlands', 'Holland', 'Czech Republic', 'Austria', 'Italy', 'Scotland', 'Wales', 'United Kingdom', 'Mexico']
CATLAND = {'Israel': 'Israel', 'UK': 'England', 'France': 'France', 'Netherlands': 'Netherlands', 'Germany': 'Germany', 'Poland': 'Poland', 'Antwerp': 'Belgium', 'Belgium': 'Belgium', 'Prague': 'Czech Republic', 'Switzerland': 'Switzerland', 'Geneva': 'Switzerland', 'Interlaken': 'Switzerland', 'La Plagne': 'France', 'Mont Blanc': 'France', 'Aix': 'France', 'Mont Tremblant': 'Canada', 'Toronto': 'Canada', 'Lizensk': 'Poland'}
# Not trips, or not for this list.
SKIPCAT = {'Deals', 'Lodgings', 'Travel Tips', 'Deals-Northeast Region', 'Deals-Out of Northeast Region', 'Project Mesorah Poland Tour'}
SKIP = re.compile(r"\b(water ?parks?|swim\w*|pools?|beach(es)?|spa|hotel|resort|motel|airbnb|villa|chalet|apartment|cabins?|restaurants?|movies?|theat(er|re)|concert|musical|church|cathedral|chapel|basilica|monastery|abbey|mosque|temple|buddh\w*|shrine|wine\w*|brewery|distillery|casino|gift guide|itinerary|recap|roundup|coupon|sale|giveaway|packing|tips|passes?|deal|restroom)\b", re.I)
TAGS = [
    ('picnic', r'picnic'), ('playground', r'playground|swings|climbing structure'), ('stroller', r'stroller[- ]?(friendly|accessible)|with (a|the|our) stroller|paved (path|trail|walk)'),
    ('wheelchair', r'wheelchair|handicap(ped)?[- ]accessible|accessible (trail|path)'), ('restrooms', r'\brest ?rooms?\b|bathrooms?'), ('shade', r'\bshad(e|y)\b'),
    ('boat', r'boat (ride|tour|rental)|ferry|cruise|kayak|canoe|row ?boat|paddle'), ('train', r'train (ride|museum|rides)|locomotive|railroad'), ('view', r'(scenic|breathtaking|gorgeous|beautiful|panoramic) view|overlook'),
    ('falls', r'waterfalls?'), ('animals', r'petting zoo|feed the|animals'), ('hands', r'hands[- ]on|interactive'), ('ice', r'ice skat'), ('bikes', r'bike (path|trail|rental)|biking|bicycle'),
    ('kosher', r'kosher (food|restaurant|cafe|certif|stand|snack|vending)'), ('minyan', r'\bminyan(im)?\b'), ('reserve', r'reservations? (is|are) (required|necessary|recommended)|timed (entry|ticket)|book in advance|advance (ticket|reservation)'),
]

def text(h):
    t = re.sub(r'<br\s*/?>|</(p|div|li|h\d|td|tr|figure|strong|b)>', '\n', h)
    t = html.unescape(re.sub(r'<[^>]+>', ' ', t)).replace('\u200b', '')
    return re.sub(r'\s*\n\s*', '\n', re.sub(r'[ \t\xa0]+', ' ', t)).strip()

def clean(s, n=160):
    s = html.unescape(re.sub(r'<[^>]+>', ' ', s)); s = re.sub(r'\s+', ' ', s).strip(' ,:;-–\n')
    return s[:n].strip()

LABEL = r'(?:Address|Phone Numbers?|Phone|Website|Websites|Hours|Price|Prices|Pricing|Admission|Approximate Distance from|Approximate Distance|GPS|Directions|Posted|Updated|Hours and Prices? Updated|Information, prices|Parking|Season|Email|Note|Ages?)'
def part(t, names):
    m = re.search(r'(?:^|\n)\s*(?:' + names + r')\s*:\s*([\s\S]*?)(?=\n\s*' + LABEL + r'\b[^\n]{0,24}:|\n\s*Information, prices|\Z)', t)
    return m.group(1).strip() if m else ''

MON = {m: i + 1 for i, m in enumerate('January February March April May June July August September October November December'.split())}
def date(t, post):
    best = ''
    for m in re.finditer(r'(?:Updated|Posted)\s*:?\s*\n?\s*([A-Z][a-z]+)\s+(\d{1,2}),?\s+(\d{4})', t):
        if m.group(1) in MON: best = max(best, f'{m.group(3)}-{MON[m.group(1)]:02d}-{int(m.group(2)):02d}')
    return best or post['date'][:10]

rows, skipped = [], 0
for p in P:
    raw = p['title']['rendered']; cats = [C.get(c, '') for c in p['categories']]
    title = html.unescape(re.sub(r'<br\s*/?>', ' | ', raw)); title = re.sub(r'<[^>]+>', '', title); title = re.sub(r'\s+', ' ', title).strip(' |')
    m = re.match(r'(.*?)\s*:\s*\|?\s*(.+)$', title) or re.match(r'(.*?)\s*\|\s*(.+)$', title)
    name, place = (m.group(1), m.group(2)) if m else (title, '')
    name = clean(name, 70); place = clean(place.replace('|', ' '), 70); t = text(p['content']['rendered'])
    if any(c in SKIPCAT for c in cats) or SKIP.search(name) or len(name) < 4 or re.search(r'^\d+ |things to do|trips? (to|in)|where to|best ', name, re.I): skipped += 1; continue
    addr = re.sub(r'\s*\n\s*', ', ', part(t, 'Address(?:es)?')); addr = clean(re.sub(r'(,\s*)+', ', ', addr), 140)
    if not re.search(r'\d', addr) or len(addr) > 130 or re.search(r'exit|follow|turn (left|right)|GPS', addr, re.I): 
        addr = addr if re.match(r'^[^.]{8,90}\b\d{5}$', addr) and not re.search('exit|follow', addr, re.I) else ''
    addr = re.sub(r', (USA|United States)$', '', addr)
    for full, ab in ST.items(): addr = re.sub(r'\b' + full + r'\b\.?,? (?=\d{5})', ab + ' ', addr, flags=re.I)
    st = ''; land = ''
    for src in (addr, place):
        m = re.search(r',?\s+([A-Z]{2})\b\.?(?:\s+\d{5}(?:-\d{4})?)?$', src) 
        if m and m.group(1) in list(ST.values()) + ['DC']: st = m.group(1); break
        if m and m.group(1) in PROV: land = 'Canada'; break
        k = next((ab for full, ab in ST.items() if re.search(r'\b' + full + r'$', src, re.I)), '')
        if k: st = k; break
        k = next((l for l in LAND if re.search(r'\b' + l + r'$', src, re.I)), '')
        if k: land = k; break
    if re.search(r'Quebec|Ontario|British Columbia', place): st = ''; land = 'Canada'
    if not st and not land:
        cs = ' ; '.join(cats)
        m = re.search(r', ([A-Z]{2})\b', cs); 
        if m and m.group(1) in ST.values(): st = m.group(1)
        else: land = next((v for k, v in CATLAND.items() if k in cs), '')
    if not st and not land:
        if re.search('Washington D', ' '.join(cats) + place): st = 'DC'
        else: skipped += 1; continue
    town = clean(re.sub(r',?\s*(' + '|'.join(list(ST) + [l.lower() for l in LAND]) + r')$', '', re.sub(r',?\s+[A-Z]{2}\.?$', '', place), flags=re.I), 40)
    if len(town.split()) > 5: town = ''
    # A page about a whole town is not a trip.
    n0 = re.sub(r'^the | area$', '', name.lower())
    if n0 == town.lower() or (not addr and not re.search(r'[a-z]', town) ) or n0 in ('denver', 'sedona', 'tampa', 'rochester', 'new orleans', 'scottsdale', 'colorado springs', 'estes park', 'washington dc', 'ocean city', 'outer banks', 'white mountains', 'whistler', 'montreal', 'prague'): 
        if len(n0.split()) < 3: skipped += 1; continue
    ph = re.search(r'\(?\b([2-9]\d\d)\)?[\s.-]*(\d{3})[\s.-]*(\d{4})\b', part(t, 'Phone Numbers?|Phone')); ph = '-'.join(ph.groups()) if ph else ''
    web = re.search(r'https?://[^\s)<>"]+|www\.[^\s)<>"]+', part(t, 'Websites?')); web = web.group(0).rstrip('.,') if web else ''
    d = date(t, p)
    hours = clean(part(t, 'Hours').replace('\n', '; '), 200); price = clean(part(t, 'Prices?|Pricing|Admission').replace('\n', '; '), 200)
    if d < '2023': hours = ''  # too old to trust
    dist = part(t, 'Approximate Distance from|Approximate Distance')
    def drive(w):
        m = re.search(w + r'[^:\n]{0,20}:?\s*([^\n]{3,40})', dist); return clean(m.group(1), 40) if m and re.search(r'\d', m.group(1)) else ''
    low = t.lower(); tags = [k for k, r in TAGS if re.search(r, low)]
    kinds = [c for c in cats if c in ('Amusements', 'Aquariums', 'Crafts', 'Farms', 'Gardens', 'Hikes', 'Historic', 'Museums', 'Parks', 'Playgrounds', 'Scenic Parks', 'Sports', 'Winter Trips', 'Zoos', 'Malls and Outlets')]
    inout = [c.split()[0].lower() for c in cats if c in ('Indoor activities', 'Outdoor Activities')]
    free = 'free' if 'Free Trips' in cats or re.match(r'free\b', price, re.I) else 'paid' if '$' in price else ''
    if 'Palisades Center Mall, NY' in cats: tags.append('mall')
    rows.append(dict(name=name, town=town, state=st, country=land or 'USA', address=addr, phone=ph, website=web, hours=hours, price=price, cost=free,
        drive_brooklyn=drive('Brooklyn'), drive_lakewood=drive('Lakewood'), drive_monsey=drive('Monsey'), kinds=';'.join(kinds), place='both' if len(set(inout)) == 2 else (inout or [''])[0],
        tags=';'.join(tags), date=d, page=p['link']))
seen = set(); keep = []
for r in sorted(rows, key=lambda r: r['date'], reverse=True):
    k = re.sub(r'[^a-z0-9]', '', r['name'].lower()) + r['state'] + r['country']
    if k in seen: continue
    seen.add(k); keep.append(r)
keep.sort(key=lambda r: (r['country'] != 'USA', r['country'], r['state'], r['name']))
with open(OUT, 'w', newline='') as f:
    w = csv.DictWriter(f, fieldnames=list(keep[0]), lineterminator='\n'); w.writeheader(); w.writerows(keep)
print(len(P), 'pages,', len(keep), 'trips,', skipped, 'left out')
