import json, re, unicodedata, sys
from rapidfuzz import fuzz
prods = json.load(open('rows.json'))
menu = []
for line in open('menu.md', encoding='utf-8'):
    c = [x.strip() for x in line.strip().strip('|').split('|')]
    if len(c) != 7 or c[0] == 'kind' or c[0].startswith('---'): continue
    kind, id_, name, vint, price, section, on = c
    menu.append(dict(kind=kind, id=id_, name=name, vintage=None if vint == 'null' else vint,
                     price=None if price == 'null' else float(price), section=section, on=on == 'true'))

STOP = {'dom','domaine','d','chateau','ch','bodega','bodegas','weingut','tenuta','cantina','famille','fam','champagne',
        'the','de','du','des','la','le','les','di','del','y','e','et','and','en','a','l','winery','wines','wine','estate',
        'quinta','vinos','vins','vin','cave','caves','vinhos','g','t'}
# Words that say little about which wine it is.
GENERIC = {'brut','trocken','extra','vineyard','vineyards','selection','single','cru','dry','nv','reserve','reserva','reservation',
           'premier','1er','label','tradicional','classic','classico','doc','docg','aoc','igp','pgi','dop','sur','lie','vinha',
           'n','na','25cl','50cl','33cl','20cl','cl','0','gl','glas','glass','btl','bottle','fles','with','on','rocks','shot','old','year','10','by','maison','cuvee','great','terroirs'}
COLOUR = {'blanc':'w','bianco':'w','branco':'w','blanco':'w','white':'w','weiss':'w','belo':'w','bila':'w',
          'rouge':'r','rosso':'r','tinto':'r','red':'r','negre':'r','crveno':'r','rubin':'r',
          'rose':'p','rosato':'p','rosado':'p','orange':'o','naranjo':'o','amber':'o','laranja':'o','clairet':'p'}
GRAPES = {'pinot','noir','gris','grigio','chardonnay','riesling','syrah','merlot','cabernet','franc','sauvignon','chenin','grenache',
          'viognier','semillon','zinfandel','nebbiolo','sangiovese','gamay','cinsault','carignan','pais','malbec','tempranillo',
          'weissburgunder','grauburgunder','spatburgunder','gewurztraminer','sylvaner','silvaner','muscat','moscatel','assyrtiko',
          'vidiano','liatiko','kotsifali','mtsvane','rkatsiteli','saperavi','dimyat','viura','lemberger','vernatsch','barbera',
          'aligote','auxerrois','ribolla','arvine','listan','maturana','touriga','alvarinho','albarino','furmint','blaufrankisch',
          'zweigelt','gruner','veltliner','malvasia','fiano','erbaluce','verdicchio','tannat','mencia','godello','xinomavro',
          'agiorgitiko','moschofilero','roditis','malagousia','melnik','mavrud','rubin','pamid','gelber','muskateller','frappato'}
GEO = {'france','italy','spain','portugal','germany','austria','greece','slovenia','bulgaria','georgia','serbia','chile','uruguay',
       'australia','zealand','new','south','africa','canada','usa','czech','republic','hungary','cyprus','slovakia','croatia',
       'burgundy','bourgogne','alsace','loire','rhone','southern','northern','provence','savoie','jura','bordeaux','champagne',
       'rioja','douro','alentejo','lisbon','madeira','crete','pfalz','nahe','rheinhessen','reinhessen','mosel','styria','burgenland','burgeland',
       'piedmont','piemonte','piedmonte','toscana','tuscany','veneto','sicily','sicilia','friuli','colli','orientali','sudtirol','alto','adige','etna',
       'brda','vipavska','dolina','moravia','kakheti','kartly','kartli','thracian','tracian','valley','danube','plain','stellenbosch','elgin',
       'swartland','itata','maule','central','coonawarra','adelaide','hills','yarra','otago','auckland','mallorca','galicia','ribeira','sacra',
       'catalunya','penedes','mantineia','aigialeia','jagodina','gr','pt','sl','bl','fr','it','es','de','frabce','grece','origin','originel',
       'alpes','cotes','cote','or','ott','franche','comte','wurttemberg','la','basque','canary','islands','tenerife','tokaj'}

def fold(s):
    s = unicodedata.normalize('NFD', s); s = ''.join(ch for ch in s if unicodedata.category(ch) != 'Mn')
    return s.lower().replace('’', "'").replace('ß', 'ss')
def toks(s):
    s = fold(s)
    s = re.sub(r'\b(19|20)\d\d\b', ' ', s)
    s = re.sub(r"[^a-z0-9]+", ' ', s)
    return [w for w in s.split() if w not in STOP]
def has(tok, ltoks, joined):
    if len(tok) >= 4 and tok in joined: return True
    for w in ltoks:
        if w == tok: return True
        if len(tok) >= 4 and len(w) >= 4 and fuzz.ratio(tok, w) >= 84: return True
    return False
def cover(need, ltoks, joined):
    need = [t for t in need if t not in GENERIC]
    if not need: return None
    return sum(1 for t in need if has(t, ltoks, joined)) / len(need)
def classes(ts):
    return {COLOUR[t] for t in ts if t in COLOUR}, {t for t in ts if t in GRAPES}
def conflict(mt, lt):
    mc, mg = classes(mt); lc, lg = classes(lt)
    if mc and lc and not (mc & lc): return True
    if mg and lg and (lg - mg) and (mg - lg): return True
    return False

for m in menu:
    parts = [x.strip() for x in re.split(r'\s[-–]\s', m['name'], maxsplit=1)]
    m['pt'] = toks(parts[0]); m['wt'] = toks(parts[1]) if len(parts) > 1 else []
    m['all'] = m['pt'] + m['wt']
    m['key'] = ' '.join(m['all'])

GLASS_CATS = {'BTG', 'BY THE GLASS EXTRA'}
DRINK_CATS = {'Cocktail / Gin Tonic', 'Beer', 'Soft Drinks', 'SPIRITS'}
FOOD_CATS = {'Food', 'after hours food', 'FT'}
def kinds_for(p):
    c = p['category'] or ''; n = p['name']
    if c in GLASS_CATS or re.search(r'\b(GL|glass)\b', n, re.I): return ['drink', 'glass']
    if c in DRINK_CATS: return ['drink']
    if c in FOOD_CATS: return ['food']
    if c == 'PAST ITEMS OTHERS' or c == 'NYE' or c.startswith('event'): return ['bottle', 'glass', 'drink', 'food']
    return ['bottle']

def judge(p, lt, joined, m):
    """(score 0-100, level) level: 2 sure, 1 maybe, 0 no."""
    same_price = p['price'] is not None and m['price'] is not None and abs(p['price'] - m['price']) < 0.005
    if m['wt']:  # "Producer - Wine"
        pc = cover(m['pt'], lt, joined)
        if pc is None: pc = 0.5
        wc = cover(m['wt'], lt, joined)
        if wc is None: wc = 1.0 if same_price else 0.6
        if conflict(m['all'], lt): return (pc * 50 + wc * 20, 0, False)
        # LS words that are neither producer, wine, place nor generic: a different cuvee?
        extra = [t for t in lt if t not in GENERIC and t not in GEO and not has(t, m['all'], ' '.join(m['all'])) and len(t) > 2]
        s = pc * 50 + wc * 50 - 4 * len(extra) + (5 if same_price else 0)
        full = pc >= 0.99 and wc >= 0.99
        if full and (not extra or same_price): return (s, 2, True)
        if pc >= 0.99 and (wc >= 0.5 or same_price): return (s, 1, full)
        if pc >= 0.5 and wc >= 0.99: return (s, 1, False)
        return (s, 0, False)
    # Single name (drinks, food, producer-only rows)
    a = cover(m['all'], lt, joined); b = cover([t for t in lt if t not in GEO], m['all'], ' '.join(m['all']))
    if a is None or b is None: return (0, 0, False)
    s = (a + b) * 50 + (5 if same_price else 0)
    if conflict(m['all'], lt): return (s, 0, False)
    if a >= 0.99 and b >= 0.99: return (s, 2, True)
    if a >= 0.99 and (b >= 0.5 or same_price): return (s, 1, False)
    if b >= 0.99 and a >= 0.5: return (s, 1, False)
    return (s, 0, False)

def pick(cands, p):
    """Same menu name twice: same price first, then on the menu."""
    def k(m):
        sp = p['price'] is not None and m['price'] is not None and abs(p['price'] - m['price']) < 0.005
        return (sp, m['on'])
    return max(cands, key=k)

res = {'sure': [], 'unsure': [], 'none': []}
best = []
for p in prods:
    lt = toks(p['name']); joined = ''.join(lt)
    kinds = kinds_for(p)
    if not lt: res['none'].append(dict(p=p, m=None)); continue
    scored = []
    for m in menu:
        if m['kind'] not in kinds: continue
        s, lvl, full = judge(p, lt, joined, m)
        if lvl: scored.append((lvl, s - kinds.index(m['kind']) * 2, m, full))
    if not scored: res['none'].append(dict(p=p, m=None)); continue
    scored.sort(key=lambda x: (-x[0], -x[1]))
    lvl, s, m, full = scored[0]
    same = [x[2] for x in scored if x[2]['key'] == m['key'] and x[0] == lvl]
    m = pick(same, p)
    rivals = [x for x in scored if x[2]['key'] != m['key']]
    clear = not any(r[0] == lvl for r in rivals)
    best.append(dict(p=p, m=m, lvl=lvl, s=s, full=full, clear=clear, rival=rivals[0][2] if rivals else None))

def pdiff(p, m):
    if p['price'] is None or m['price'] is None: return 99
    return abs(p['price'] - m['price']) / max(m['price'], 1)
from collections import defaultdict
by = defaultdict(list)
for b in best: by[b['m']['id']].append(b)
for mid, bs in by.items():
    bs.sort(key=lambda b: (-b['lvl'], -int(b['clear']), pdiff(b['p'], b['m']) > 0.005, b['p']['visible'] is False, pdiff(b['p'], b['m']), -b['s']))
    w = bs[0]
    winelike = bool(w['m']['wt'])
    if w['lvl'] == 2 and w['clear']: res['sure'].append(w)
    elif winelike and w['full'] and w['clear']: res['sure'].append(w)
    else: res['unsure'].append(w)
    for b in bs[1:]:
        if b['lvl'] == 2 and b['clear'] and pdiff(b['p'], b['m']) < 0.005: res['sure'].append(b)
        else: res['none'].append(b)
print({k: len(v) for k, v in res.items()})
import pickle; pickle.dump(res, open('result.pkl', 'wb'))
