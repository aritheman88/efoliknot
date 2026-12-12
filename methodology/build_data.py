"""Data for the methodology page (methodology/index.html) -> methodology/data/methodology.json.

Reads the map's own outputs (data/*.csv, data/store_files/) and, for the per-day example, the DB.
Run after update_multi_sample.py:  python methodology/build_data.py
"""
import json, sys
from pathlib import Path

import numpy as np
import pandas as pd
import psycopg2

EF = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(EF))
from config import pg_config
from price_index import item_weights

SF = EF / 'data' / 'store_files'
OUT = Path(__file__).parent / 'data'
OUT.mkdir(exist_ok=True)

# the worked example: four branches in Talpiot, Jerusalem, and a handful of everyday items
STORES = ['osh_026', 'ram_001', 'shu_045', 'shu_002']
MINI_ITEMS = [7290000041445,   # cottage Tnuva 5%
              7290107871990,   # Osem pasta
              7290000211985,   # Sugat round rice 1kg
              7290017947891,   # Angel spelt bread
              7290011018832,   # Coca-Cola 6x330
              7290100687109,   # Bamba nougat
              7296073011224,   # Shufersal private-label fusilli (Shufersal only)
              7290016273540]   # Rami Levi private-label rice cakes (Rami Levi only)
DAY_ITEM = 7290011018832      # Coca-Cola six-pack: price and promotions change between days
DAY_STORE = 'ram_001'
PRICE_LIST_STORE = 'ram_001'
CHAINS = ['אושר עד', 'יוחננוף', 'רמי לוי', 'חצי חינם', 'מחסני השוק', 'ויקטורי', 'שופרסל', 'קרפור',
          'טיב טעם', 'סיטי מרקט', 'סופר יודה']
BREAKS = [-8, -3, 3, 8]


def r2(x):
    return None if x is None else round(x, 2)


def load(code):
    return json.loads((SF / f'{code}.json').read_text(encoding='utf-8'))


meta = json.loads((SF / 'items.json').read_text(encoding='utf-8'))
items = pd.DataFrame([(int(k), v[0], v[3], v[4], v[5]) for k, v in meta['items'].items()],
                     columns=['itemcode', 'itemname', 'category', 'ref', 'ref_eff'])
W = item_weights(items)
dates = meta['dates']
J = {'dates': dates}

# ---- the map's outputs
reg = pd.read_csv(EF / 'data' / 'store_price_comparisons.csv')
eff = pd.read_csv(EF / 'data' / 'store_effective_comparisons.csv')
reg, eff = reg[reg.latitude.notna()], eff[eff.latitude.notna()]   # branches drawn on the map
J['counts'] = {'map_stores': int(reg.latitude.notna().sum()), 'popular_items': int(len(items))}
J['hist'] = {v: np.histogram(d.average_price_diff.clip(-25, 30), bins=np.arange(-25, 31, 1))[0].tolist()
             for v, d in (('regular', reg), ('effective', eff))}
J['hist_edges'] = [-25, 30]
J['bands'] = {v: np.bincount(np.digitize(d.average_price_diff, BREAKS, right=True), minlength=5).tolist()
              for v, d in (('regular', reg), ('effective', eff))}
ch = pd.DataFrame({'stores': reg.groupby('chainname').size(),
                   'regular': reg.groupby('chainname').average_price_diff.mean(),
                   'effective': eff.groupby('chainname').average_price_diff.mean()}).loc[CHAINS].round(1)
J['chains'] = [{'chain': c, **{k: (int(v) if k == 'stores' else float(v)) for k, v in r.items()}}
               for c, r in ch.iterrows()]

# ---- weights by CBS group
g = W[W.w > 0].assign(grp=W.cbs_item.fillna('(ללא קבוצת למ"ס: משקל ממוצע)'))
gw = g.groupby('grp').agg(items=('w', 'size'), weight=('w', 'sum')).sort_values('weight', ascending=False)
gw['share'] = gw.weight / gw.weight.sum() * 100
gw['per_item'] = gw.share / gw['items']
J['weights'] = [{'group': k, 'items': int(r['items']), 'share': round(r.share, 2), 'per_item': round(r.per_item, 5)}
                for k, r in gw.head(12).iterrows()]
for k in ('ביצים', 'חטיפים'):  # the two groups the text compares
    m = gw.index.str.contains(k)
    if m.any():
        r = gw[m].iloc[0]
        J.setdefault('weights_compare', []).append({'group': gw[m].index[0], 'items': int(r['items']),
                                                     'share': round(r.share, 2), 'per_item': round(r.per_item, 5)})

# ---- stores of the worked example
S = {c: load(c) for c in STORES}
J['stores'] = [{'code': c, 'name': s['store_name'], 'chain': s['chainname'], 'subchain': s['subchainname'],
                'city': s['city'], 'score': s['average_price_diff'], 'items': s['item_count']} for c, s in S.items()]
px = {c: {r[0]: r[1] for r in s['items']} for c, s in S.items()}
name = items.set_index('itemcode').itemname
J['mini'] = [{'itemcode': i, 'name': name.get(i, str(i)), 'prices': [px[c].get(i) for c in STORES]} for i in MINI_ITEMS]

# ---- per-day example and the 2-of-3 rule, from the DB
conn = psycopg2.connect(**pg_config); cur = conn.cursor()
cur.execute("""select store_code, upload_date::text, min(itemprice)::float from allprices
               where upload_date = any(%s::date[]) and store_code = any(%s) and itemcode = %s group by 1, 2""",
            (dates, STORES, DAY_ITEM))
pr = {(s, d): p for s, d, p in cur.fetchall()}
cur.execute("""select store_code, upload_date::text, min(discounted_price_per_unit)::float from allpromos
               where upload_date = any(%s::date[]) and store_code = any(%s) and itemcode = %s
                 and promotion_end_date >= upload_date and discounted_price_per_unit > 0 group by 1, 2""",
            (dates, STORES, DAY_ITEM))
pm = {(s, d): p for s, d, p in cur.fetchall()}
J['days'] = {'itemcode': DAY_ITEM, 'name': name.get(DAY_ITEM),
             'rows': [{'store': c, 'price': [r2(pr.get((c, d))) for d in dates], 'promo': [r2(pm.get((c, d))) for d in dates]}
                      for c in STORES]}
cur.execute("""select itemcode, array_agg(upload_date::text order by upload_date), array_agg(itemprice::float order by upload_date)
               from allprices where upload_date = any(%s::date[]) and store_code = %s and itemprice > 0 group by 1""",
            (dates, DAY_STORE))
d = pd.DataFrame(cur.fetchall(), columns=['itemcode', 'days', 'prices'])
d['n'] = d.days.str.len()
J['day_rule'] = {'store': DAY_STORE, 'n_days': d.n.value_counts().sort_index().astype(int).to_dict(), 'examples': []}
for n in (3, 2, 1):
    for r in d[(d.n == n) & d.itemcode.isin(items.itemcode)].head(2).itertuples():
        J['day_rule']['examples'].append({'name': name.get(r.itemcode), 'days': r.days,
                                          'prices': [round(x, 2) for x in r.prices]})
conn.close()

# ---- the branch's price list: reference prices and the score identity
s = load(PRICE_LIST_STORE)
pl = pd.DataFrame([(r[0], r[1]) for r in s['items']], columns=['itemcode', 'price']).merge(items, on='itemcode')
pl['w'] = pl.itemcode.map(W.w)
pl = pl[pl.w > 0]
pl['ratio'] = pl.price / pl.ref
total = float(100 * (np.exp(np.average(np.log(pl.ratio), weights=pl.w)) - 1))
pick = pl[pl.itemcode.isin(MINI_ITEMS)]
J['price_list'] = {'store': PRICE_LIST_STORE, 'score': s['average_price_diff'], 'identity': round(total, 2),
                   'n': int(len(pl)), 'below_ref_pct': round(float((pl.ratio < 1).mean() * 100), 1),
                   'rows': [{'name': r.itemname, 'price': r.price, 'ref': round(r.ref, 2), 'w_share': round(r.w / pl.w.sum() * 100, 4)}
                            for r in pick.itertuples()]}

(OUT / 'methodology.json').write_text(json.dumps(J, ensure_ascii=False, default=float), encoding='utf-8')
print('wrote', OUT / 'methodology.json', {k: (len(v) if isinstance(v, (list, dict)) else v) for k, v in J.items()})
