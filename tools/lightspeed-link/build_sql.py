import pickle, json
f=pickle.load(open('final.pkl','rb')); r=pickle.load(open('result.pkl','rb'))
links=f['links']; ask={b['p']['product_id']:b for b in f['ask']}
rows=json.load(open('rows.json'))
menu=[]
for line in open('menu.md', encoding='utf-8'):
    c=[x.strip() for x in line.strip().strip('|').split('|')]
    if len(c)!=7 or c[0]=='kind' or c[0].startswith('---'): continue
    menu.append(dict(kind=c[0],id=c[1],name=c[2],price=None if c[4]=='null' else float(c[4]),on=c[6]=='true'))
def prod(name, price):
    c=[p for p in rows if p['name']==name and p['price']==price]; assert c,(name,price); return c
def item(name, price):
    c=[m for m in menu if m['name']==name and m['price']==price]; assert c,(name,price)
    free=[m for m in c if m['id'] not in {v[1] for v in links.values()}]
    return (free or c)[0]
MANUAL=[("Vin De Liège - Les Éolides - Wallonie, Belgium",42,"Vin de Liège - Les Éolides",47),
("Casa de Santar Reserva Branco - Dão, PT",41,"Casa de Santar - Reserva Branco",41.5),
("Product tori del Barbaresco - Langhe Nebbiolo - Piedmont",44,"Produttori del Barbaresco - Langhe Nebbiolo",44),
("2023 Dom. des Acolytes “Le Carafon” - Vin de France",49,"Dom. des Accoles - Le Carafon",49),
("Bulleke Johanniter Brut Nature",39,"Domein Wetterberghe - Bulleke Johanniter Brut Nature",39),
("L Roederer - Brut Collection, Champagne",95,"Louis Roederer Champagne - Collection 245",95),
("Crasto Superior Syrah - Duriense, Portugal",49.5,"Quinta do Crasto - Superior Vinho Regional Duriense",49.5),
("Stemberger - Robinia - Kras-Carso, SL",69,"Stemberger - Robinia",69),
("Tannin - Label Brut- Champagne, France",67,"Ta-nnin Label - Ta-nnin Champagne",67),
("Tannin - Label Brut- Champagne, France",12.9,"Ta-nnin Label Brut",12.9),
("Tenuta Scersé - Nettare - Rosso di Valtellina Lombardy Nebbiolo",49.5,"Tenuta Scercé - Nettare - Rosso di Valtellina Lombardy - Nebbiolo",49.5),
("Manoella Rose",46,"Wine & Soul - Manoella Rosé",47),
("SOBER COPPERHEAD N.A. & TONIC",11,"Copperhead 0.0 Gin & Tonic",11),
("MARULA POM & TONIC",13.5,"Marula Pomegranate",13.5),
("Spiced Mule",11,"Spicy Mule",11),
('Tagliata "Carima"',36,"Entrecôte carima ± 300gr",36),
("Salami from the market",9,"Salame market",9),
("Tiramisu",7,"Tanninmisu",7),
("Perseval-Farge - C. De Réserve Brut Premier Cru - Champagne, France",84,"Perseval-Farge Champagne - C. de Chardonnay Brut Premier Cru",84),
("Crème Brûlée",8.5,"Crème brûlée",8.5),
("Paloma Mocktail",11,"Paloma",11),
]
for pn,pp,mn,mp in MANUAL:
    for p in prod(pn,pp):
        if p['product_id'] in links and pn in ("Crème Brûlée",): continue
        m=item(mn,mp); links[p['product_id']]=(m['kind'],m['id']); ask.pop(p['product_id'],None)
# extra questions found by hand
EXTRA_ASK=[("Hans Rottensteiner - Vernatsch - Südtirol-Alto Adige",37,"Tenuta Ebner - Vernatsch",39),
("Domaine Saint-Cyr Beaujolais Nouveau",8.7,"Domaine Saint-Cyr - French Kiss",8.7),
("Paloma",14,"Paloma",11)]
extra=[]
for pn,pp,mn,mp in EXTRA_ASK:
    for p in prod(pn,pp):
        links.pop(p['product_id'],None); ask[p['product_id']]=dict(p=p,m=item(mn,mp))
linked={v[1] for v in links.values()}
missing=[m for m in menu if m['on'] and m['id'] not in linked]
print('links',len(links),'ask',len(ask),'missing',len(missing))
for m in missing: print('  MISSING',m['name'],m['price'])
for b in ask.values(): print('  ASK',b['p']['name'],b['p']['price'],'->',b['m']['name'],b['m']['price'])
# Paloma check
for pid,(k,mid) in links.items():
    pp=[p for p in rows if p['product_id']==pid][0]
    if 'paloma' in pp['name'].lower(): print('  PALOMA',pp['name'],pp['price'],[m['name']+' '+str(m['price']) for m in menu if m['id']==mid])
def q(s): return "null" if s is None else "'"+str(s).replace("'","''")+"'"
vals=[]
for p in rows:
    pid=p['product_id']
    if pid in links:
        k,mid=links[pid]
        w=mid if k in('bottle','glass') else None; d=mid if k=='drink' else None; fo=mid if k=='food' else None
    elif pid in ask: k=w=d=fo=None
    else: k='none'; w=d=fo=None
    price='null' if p['price'] is None else repr(float(p['price']))
    vis='null' if p['visible'] is None else ('true' if p['visible'] else 'false')
    vals.append(f"({q(pid)},{q(p['name'])},{q(p['category'])},{price},{vis},{q(k)},{q(w)}::uuid,{q(d)}::uuid,{q(fo)}::uuid)")
sql=f"""-- Loads the {len(rows)} Lightspeed products and links them to the menu.
-- {len(links)} linked, {len(ask)} left for Sacha to decide, the rest marked "not on our menu".
-- Safe to run twice. Touches only pos_products (no stock, no sales).
begin;
insert into pos_products (product_id, name, category, price, visible, kind, wine_id, drink_id, menu_item_id)
select v.product_id, v.name, v.category, v.price, v.visible, v.kind,
       case when w.id is not null then v.wine_id end,
       case when d.id is not null then v.drink_id end,
       case when m.id is not null then v.menu_item_id end
from (values
{',\n'.join(vals)}
) as v(product_id, name, category, price, visible, kind, wine_id, drink_id, menu_item_id)
left join wines w on w.id = v.wine_id
left join drinks d on d.id = v.drink_id
left join menu_items m on m.id = v.menu_item_id
on conflict (product_id) do update set
  name = excluded.name, category = excluded.category, price = excluded.price, visible = excluded.visible,
  kind = excluded.kind, wine_id = excluded.wine_id, drink_id = excluded.drink_id, menu_item_id = excluded.menu_item_id,
  seen_at = now();
commit;

select coalesce(kind, 'to decide') as kind, count(*) from pos_products group by 1 order by 1;
"""
open('2-load-and-link.sql','w').write(sql)
pickle.dump(dict(links=links,ask=ask,missing=missing),open('final2.pkl','wb'))
