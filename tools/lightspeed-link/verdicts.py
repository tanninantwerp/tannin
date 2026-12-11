import pickle, json, re
r=pickle.load(open('result.pkl','rb'))
menu=[]
for line in open('menu.md', encoding='utf-8'):
    c=[x.strip() for x in line.strip().strip('|').split('|')]
    if len(c)!=7 or c[0]=='kind' or c[0].startswith('---'): continue
    menu.append(dict(kind=c[0],id=c[1],name=c[2],price=None if c[4]=='null' else float(c[4]),on=c[6]=='true'))
def find(name, price=None):
    c=[m for m in menu if m['name']==name and (price is None or m['price']==price)]
    assert c, (name, price); return c[0]
REJECT={'Kapistoni - Shavkapito - Kartlie, Georgia','Ta-nnin Funky bucket','Les Accoles - Le Rose des Acolytes',
 'Casa da Passarella - A Descoberta Branco - Dao, Portugal','Belles du Sud - Ciceron - Pays d’Oc, France',
 'Domaine Saint-Cyr Beaujolais Nouveau','Albeisa - Langhe Nebbiolo - Barbaresco, Piedmont, Italy','Gin Mare (shot)',
 'COPPERHEAD & TONIC'}
ASK={'Vina Ljalba - Graciano - Rioja','Piedra Fluida - Listan Negro - Tenerife, ES','Perseval-Farge - C. De Réserve Brut Premier Cru - Champagne, France',
 'Tannin Limoncello - On The Rocks','Saveur d’Antan Salad'}
FORCE={'COPPERHEAD & TONIC':('Copperhead',15.0),'GIN MARE + TONIC':('Gin Mare',15.0)}
links={}   # product_id -> (kind, menu id)
ask=[]
for b in r['sure']:
    if b['p']['name'] in REJECT: continue
    links[b['p']['product_id']]=(b['m']['kind'],b['m']['id'])
for b in r['unsure']:
    n=b['p']['name']
    if n in REJECT: continue
    if n in ASK: ask.append(b); continue
    links[b['p']['product_id']]=(b['m']['kind'],b['m']['id'])
allp={p['product_id']:p for p in json.load(open('rows.json'))}
for pid,p in allp.items():
    if p['name'] in FORCE:
        m=find(*FORCE[p['name']]); links[pid]=(m['kind'],m['id'])
askids={b['p']['product_id'] for b in ask}
linked={v[1] for v in links.values()}
missing=[m for m in menu if m['on'] and m['id'] not in linked]
print('linked',len(links),'ask',len(ask),'none',len(allp)-len(links)-len(ask),'menu lines on menu',sum(m['on'] for m in menu),'missing',len(missing))
for m in missing: print('  MISSING',m['kind'],m['name'],m['price'])
pickle.dump(dict(links=links,ask=ask,missing=missing),open('final.pkl','wb'))
