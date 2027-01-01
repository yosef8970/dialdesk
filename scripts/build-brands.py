"""Builds src/brands-data.js for src/products.js (owner, Jan 1).
Usage: python3 -I scripts/build-brands.py brands.json facts.json
brands.json: brand names, kinds and sizes counted from Open Food Facts, Open
Beauty Facts and Open Products Facts (ODbL) and data/shopping/.
facts.json: company facts from Wikidata (CC0). Only facts that are clear: a
name that could be two different companies gets none."""
import json, re, sys, collections
BR = json.load(open(sys.argv[1])); FX = {}
for f in sys.argv[2:]: FX.update(json.load(open(f)))
MORE = open('data/shopping/more-brands.txt', encoding='utf8').read().strip().split(',')
fold = lambda s: re.sub(r'[^a-z0-9]', '', s.lower().replace('&', 'and').replace('é', 'e'))
hk = {fold(b): b for b in MORE}
by = {o['k']: o for o in BR}
for k, b in hk.items():
    if k in by: by[k]['b'] = b; by[k]['cur'] = True; by[k]['more'] = True
    else: BR.append({'k': k, 'b': b, 'n': 0, 's': 0, 'src': '', 'cur': True, 'kos': False, 'more': True, 't': []})
BR.sort(key=lambda o: -(o['cur'] * 5000 + o['n'] + o['s']))
GENERIC = {'groceries', 'undefined', 'open beauty facts', 'open products facts', 'snacks', 'plant based beverages', 'plant based foods', 'foods', 'food', 'beverages', 'cooking helpers', 'pastry helpers', 'non food products', 'hygiene', 'other', 'null', 'unknown', 'sweet snacks', 'salty snacks', 'dairies', 'desserts', 'meals', 'condiments', 'spreads', 'household chemicals', 'fermented foods', 'fresh foods', 'frozen foods', 'canned foods', 'dried products', 'seafood', 'seeds', 'meats', 'verzorging', 'product', 'products', 'open beauty'}
NOTIT = re.compile(r'chain|transport|optician|restaurant|dry clean|theat|radio|political|church|school|museum|hotel|real estate|clothing store|nightclub|publisher|mining|oil company|shipping|startup|web|internet|payment|club|street|label|fashion house|law\b|consult|semiconductor|motorcycle|railway|architect|agency|bus\b|mall|plantation|slaughter|pork|wine|beer|brew|spirits|vodka|energy company|steel|aircraft|weapon|firearm|gun|casino|lottery|gambling|dating|adult|tobacco|condom|sexual|feminine|menstrua|contracept|lingerie|underwear for women', re.I)
INV = re.compile(r'vanguard|blackrock|state street|capital|investment|holdings? trust|fund|private equity|berkshire|government|family|partners|equity', re.I)
SRC = {'food': r'food|snack|beverage|drink|kosher|cereal|candy|confection|chocolate|bak(?:ery|ing|ed)|dairy|sauce|condiment|coffee|tea\b|soup|ketchup|cheese|ice cream|cookie|cracker|pasta|spice|water|juice|yogurt|gum|grocer|supermarket|retail|store|brand of|matzo|nut|rice|flour|sugar|oil|salt|consumer goods|milk|frozen|chips|egg|bread|farm|agri', 'x': r'cosmetic|personal care|hygiene|beauty|skin|hair|soap|shampoo|tooth|oral|household|cleaning|detergent|diaper|paper|tissue|consumer|brand of|appliance|batter|razor|deodorant|toy|stationery|pharma|medic|baby|electronic|office|kitchen|retail|plastic|bag|pen|footwear|cloth|candle|lotion|perfume|fragrance'}
byname = collections.defaultdict(list)
for q, e in FX.items():
    for l in e['l']: byname[fold(l)].append((q, e))
# Read through by eye (Jan 1): a different company with the same name ...
NOFACTS = {fold(x) for x in "Viva,Method,Ajax,Solo,Secret,Joy,Braun,Echo,Nashua,APC,Riedel,Sparkle,Shoprite,Ralph Lauren,Softsoap,Eucerin".split(',')}
# ... an owner that changed or is not the owner, and a year that is not the brand's.
NOMAKER = {fold(x) for x in "Nestlé,Utz,Hasbro,Mattel,Cole Haan,Brooks Brothers,Pringles,Tropicana,Poland Spring,Maxwell House,Tums,Sensodyne,Aquafresh,Tylenol,CorningWare,Rowenta,Scott,Victorinox,Georgia-Pacific,Snapple".split(',')}
NOYEAR = {fold(x) for x in "Pepsi,Energizer,Motorola,Listerine,Garnier".split(',')}
PERSON = re.compile(r'^[A-Z][a-z]+ (?:[A-Z]\. ?)*[A-Z][a-z]+$')
SURE = {'osem': 'Q2915350'}  # looked at by hand
def pick(o):
    if o['k'] in SURE and SURE[o['k']] in FX: return FX[SURE[o['k']]]
    if o['k'] in NOFACTS: return None
    c = {q: e for q, e in byname.get(o['k'], []) + byname.get(fold(o['b']), [])}
    if o['cur']: ok = re.compile(SRC['food'] + '|' + SRC['x'], re.I)
    else: ok = re.compile(SRC['food'] if o['src'] in ('food', '') else SRC['x'], re.I)
    c = [e for e in c.values() if ok.search(e['d'] + ' ' + ' '.join(e['c']))]
    c = [e for e in c if not NOTIT.search(e['d'] + ' ' + ' '.join(e['c']))]
    if not c: return None
    c.sort(key=lambda e: -e.get('links', 0))
    # A lesser known brand: only when the name is one company's alone.
    if not o['cur'] and (len({q for q, _ in byname.get(o['k'], [])}) > 1 or len(o['k']) < 5): return None
    # Two companies with the name, both as well known: not clear, so nothing.
    if len(c) > 1 and c[1].get('links', 0) * 2 > c[0].get('links', 0) and c[0].get('inc') != c[1].get('inc'): return None
    return c[0]
makers = collections.Counter(x for e in FX.values() for x in set(e.get('parent', []) + e.get('maker', []) + e.get('own', [])))
out = []; n = collections.Counter(); seen = set()
for o in BR:
    if len(o['k']) < 2 or o['k'] in seen or re.search(r'[^\x20-\x7e’é]', o['b']): continue
    seen.add(o['k'])
    e = pick(o) if o['n'] >= 8 or o['cur'] or o['kos'] else None
    what = maker = country = founder = ''; year = 0
    if e:
        what = re.sub(r'\s*\([^)]*\)', '', e['d']).strip().rstrip('.')
        if len(what) > 110 or re.search(r'kosher|former|defunct|owned by', what, re.I) or re.search(r'[^\x20-\x7e’é]', what): what = ''
        ps = [x for x in e.get('parent', []) + e.get('maker', []) + e.get('own', []) if not INV.search(x) and fold(x) != o['k'] and not re.search(r'[^\x20-\x7e’é]', x)]
        # More than one owner on file (sold over the years): none is said.
        maker = ps[0] if len(set(ps)) == 1 and o['k'] not in NOMAKER and not (PERSON.match(ps[0]) and makers[ps[0]] < 2) and 'stock' not in ps[0] else ''
        if re.fullmatch(r'(?:food |clothing )?(?:brand|business|business enterprise|company|food company)', what, re.I): what = ''
        ys = sorted(set(e.get('inc', []))); year = int(ys[0]) if o['k'] not in NOYEAR and len(ys) == 1 and ys[0].isdigit() and 1500 < int(ys[0]) < 2027 else 0
        fs = list(dict.fromkeys(e.get('fn', []))); founder = ' and '.join(fs) if 0 < len(fs) <= 2 and not re.search(r'[^\x20-\x7e’é]', ''.join(fs)) else ''
        cs = set(e.get('cn', [])); country = cs.pop() if len(cs) == 1 else ''
        n['facts'] += 1; n['year'] += bool(year); n['maker'] += bool(maker)
    kinds = [[t, [z for z in s if not re.match(r'^(121|400) |^1 (oz|ct)$', z)][:5]] for t, c, s in o['t'] if t not in GENERIC and not re.search(r'\b(open|facts|non|products?)\b', t) and re.match(r"^[a-z' ]{3,30}$", t) and c >= 2][:4]
    if re.search(r"church|jesus|christ(?:mas|ian)|santa's|easter|halloween|seafood|shrimp|lobster|shellfish|vape", o['b'], re.I): continue
    if not (what or kinds or o['cur'] or o['kos']): continue
    b = o['b'].replace('’', "'")
    if b == b.lower(): b = b.title().replace("'S", "'s")
    b = re.sub(r"'S\b", "'s", b)
    out.append([b, what, maker, year, country, founder, kinds])
# The line's own decency filter (src/decency.js) has the last word.
import subprocess
ok = json.loads(subprocess.run(['node', '-e', "const{badText}=require('./src/decency');let d='';process.stdin.on('data',x=>d+=x).on('end',()=>console.log(JSON.stringify(JSON.parse(d).map(t=>!badText(t)))))"], input=json.dumps([f'{r[0]} {r[1]}' for r in out]), capture_output=True, text=True, check=True).stdout)
n['left out'] = ok.count(False); out = [r for r, k in zip(out, ok) if k]
n['brands'] = len(out); n['kinds'] = sum(bool(r[6]) for r in out); n['sizes'] = sum(any(k[1] for k in r[6]) for r in out)
def trim(r):
    while r and not r[-1]: r = r[:-1]
    return r
open('src/brands-data.js', 'w', encoding='utf8').write("'use strict';\n// Brands for src/products.js: [name, what it is, maker, year, country, founder, kinds]. Kinds and sizes: Open Food Facts, Open Beauty Facts, Open Products Facts (ODbL). Company facts: Wikidata (CC0).\n// Built by scripts/build-brands.py. Never used to say a product is kosher.\nmodule.exports = { brands: " + json.dumps([trim(r) for r in out], ensure_ascii=False, separators=(',', ':')) + " };\n")
print(dict(n))
