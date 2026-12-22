"""
Build the drugstore map at efoliknot.net/pharm: Super-Pharm, Good Pharm and
Shufersal's Be stores and Super Sapir's Pharm Plus, compared with each other (not with supermarkets).

Usage:
    python update_pharm.py 2026-12-01 [--min-stores 10]

Same method as the main map, on the drugstore universe only:
  popular item  = sold in more than --min-stores drugstores on the date
  regular score = store's mean % gap from the drugstore average shelf price
  effective     = same with LEAST(shelf price, cheapest active promo per unit)

Everything is computed in pandas; no database objects are created, so the main
map's materialized views are untouched.

Output (pharm/data/):
  stores.geojson, stores_effective.geojson     the two map views
  store_comparisons_<date>.csv                  both scores per store (archive)
  store_files/items.json, <store_code>.json   price tables (shelf + promo/effective prices),
                                                same format as export_store_files.py
"""
import argparse
import glob
import json
import math
import os
import re
import time
import xml.etree.ElementTree as ET
from pathlib import Path

from csv_safety import csv_safe
import pandas as pd
import psycopg2

from config import pg_config
from store_promos import best_promos, encode

OUT = Path(__file__).parent / 'pharm' / 'data'
PHARM_CHAINS = ['סופר פארם', 'גוד פארם']
# drugstore subchains of supermarket chains -> the chain name shown on the pharm map
PHARM_SUBCHAINS = {'Be': 'Be (שופרסל)', 'פארם פלוס': 'פארם פלוס (סופר ספיר)'}
RAW_DIR = r"C:\Users\Ariel\OneDrive - Lobby 99\Desktop\Kimonaim"
JUNK_RE = r'^\s*test\s*$|קופון|^הנחה|^הנחת (?!ריסים)'
RAW_FOLDERS = ['superpharm', 'goodpharm', 'shufersal', 'sapir']   # for names the items table lacks


def clean(v):
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None
    return v


def raw_names(date, codes):
    """itemcode -> name from the drugstores' raw PriceFull XML (codes the items table lacks)."""
    names, manuf = {}, {}
    todo = set(codes)
    for folder in RAW_FOLDERS:
        files = sorted(glob.glob(os.path.join(RAW_DIR, folder, date, 'PriceFull*.xml')))
        for f in files:
            if not todo:
                break
            try:
                for _, el in ET.iterparse(f):
                    kids = {c.tag.lower(): (c.text or '').strip() for c in el}
                    code = re.sub(r'\D', '', kids.get('itemcode', ''))
                    if code and int(code) in todo and kids.get('itemname'):
                        names[int(code)] = re.sub(r'\s+', ' ', kids['itemname'])
                        m = kids.get('manufacturername') or kids.get('manufacturename') or ''
                        if m and m.lower() not in ('unknown', 'לא ידוע'):
                            manuf[int(code)] = m
                        todo.discard(int(code))
                    if 'itemcode' in kids:
                        el.clear()
            except ET.ParseError as e:
                print(f'  parse error {os.path.basename(f)}: {e}')
    raw_names.manufacturer = manuf
    return names


def q(cur, sql, params):
    cur.execute(sql, params)
    return pd.DataFrame(cur.fetchall(), columns=[d[0] for d in cur.description])


def main(date, min_stores):
    t0 = time.time()
    conn = psycopg2.connect(**pg_config)
    cur = conn.cursor()

    stores = q(cur, """
        select store_code, storename as store_name, chainname, subchainname, storeid,
               address, city, zipcode, latitude, longitude
        from all_stores
        where (chainname = any(%s) or subchainname = any(%s))
          and coalesce(subchainname, '') <> 'אונליין'
          and coalesce(city, '') <> 'unknown'""", (PHARM_CHAINS, list(PHARM_SUBCHAINS)))
    codes = list(stores.store_code)

    prices = q(cur, """
        select store_code, itemcode, min(itemprice)::float as price
        from allprices
        where upload_date = %s and store_code = any(%s) and itemprice > 0
        group by 1, 2""", (date, codes))
    # cheapest active promo per store+item (same promo value as min(); details for the price tables)
    promos = best_promos(cur, date, where='and a.store_code = any(%(codes)s)',
                         ppu_filter='a.discounted_price_per_unit > 0', params={'codes': codes})
    print(f'{len(stores)} drugstores, {prices.store_code.nunique()} with prices, '
          f'{len(prices):,} prices, {len(promos):,} promo prices ({time.time() - t0:.0f}s)')

    n = prices.groupby('itemcode').store_code.nunique()
    popular = n[n > min_stores].index

    # names: items table, else the drugstores' own PriceFull files (codes the items table lacks)
    names = q(cur, "select itemcode, itemname, supplier, brand, category from items where itemcode = any(%s)",
              ([int(c) for c in popular],)).drop_duplicates('itemcode')
    conn.close()
    names = pd.DataFrame({'itemcode': popular}).merge(names, how='left', on='itemcode')
    missing = set(names.itemcode[names.itemname.isna()].astype(int))
    if missing:
        raw = raw_names(date, missing)
        miss = names.itemname.isna()
        names.loc[miss, 'itemname'] = names.itemcode[miss].astype(int).map(raw)
        names.loc[miss, 'supplier'] = names.itemcode[miss].astype(int).map(raw_names.manufacturer)
        print(f'{len(missing):,} popular items not in items; named {len(missing & set(raw)):,} from raw files')
    # not products: test lines and coupon/discount lines (Good Pharm prices its coupons as items)
    junk = names.itemname.fillna('').str.contains(JUNK_RE)
    print(f'dropped {junk.sum()} non-product items: {list(names.itemname[junk])[:10]}')
    names = names[~junk]
    popular = pd.Index(names.itemcode)
    p = prices[prices.itemcode.isin(popular)].merge(promos, how='left', on=['store_code', 'itemcode'])
    p['effective'] = p[['price', 'promo']].min(axis=1)
    cheaper = p.promo < p.price
    p['promo_enc'] = None
    p.loc[cheaper, 'promo_enc'] = pd.Series([encode(r) for r in p[cheaper].itertuples()],
                                            index=p.index[cheaper], dtype=object)
    avg = p.groupby('itemcode').agg(avg_regular=('price', 'mean'), avg_effective=('effective', 'mean'))
    p = p.join(avg, on='itemcode')
    p['d_regular'] = (p.price - p.avg_regular) / p.avg_regular * 100
    p['d_effective'] = (p.effective - p.avg_effective) / p.avg_effective * 100
    score = p.groupby('store_code').agg(regular=('d_regular', 'mean'), effective=('d_effective', 'mean'),
                                        popular_item_count=('itemcode', 'size'))
    print(f'{len(popular):,} popular items (> {min_stores} drugstores)')

    st = stores.merge(score, left_on='store_code', right_index=True)
    st['chainname'] = st.subchainname.map(PHARM_SUBCHAINS).fillna(st.chainname)
    OUT.mkdir(parents=True, exist_ok=True)
    csv_safe(st).to_csv(OUT / f'store_comparisons_{date}.csv', index=False, encoding='utf-8-sig')
    onmap = st[st.latitude.notna() & st.longitude.notna()]

    def geojson(col):
        feats = []
        for r in onmap.itertuples():
            props = {k: clean(getattr(r, k)) for k in
                     ['store_code', 'store_name', 'chainname', 'subchainname', 'storeid', 'address', 'city', 'zipcode']}
            props['average_price_diff'] = round(float(getattr(r, col)), 3)
            props['popular_item_count'] = int(r.popular_item_count)
            feats.append({'type': 'Feature',
                          'geometry': {'type': 'Point', 'coordinates': [float(r.longitude), float(r.latitude)]},
                          'properties': props})
        return {'type': 'FeatureCollection', 'date': date, 'features': feats}

    for col, name in [('regular', 'stores.geojson'), ('effective', 'stores_effective.geojson')]:
        (OUT / name).write_text(json.dumps(geojson(col), ensure_ascii=False), encoding='utf-8')

    # price tables (shelf prices of the popular items), as on the main map
    items = avg.reset_index().merge(names, how='left', on='itemcode')
    sf = OUT / 'store_files'
    sf.mkdir(exist_ok=True)
    old = {f.name for f in sf.glob('*.json')}
    shared = {'date': date,
              'fields': ['itemname', 'manufacturer', 'brand', 'category', 'average_price', 'average_effective_price'],
              'items': {str(int(r.itemcode)): [clean(r.itemname), clean(r.supplier), clean(r.brand),
                                               clean(r.category), round(float(r.avg_regular), 2),
                                               round(float(r.avg_effective), 2)]
                        for r in items.itertuples()}}
    (sf / 'items.json').write_text(json.dumps(shared, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    written = {'items.json'}
    by_store = dict(tuple(p.groupby('store_code')))
    for r in onmap.itertuples():
        g = by_store[r.store_code]
        doc = {'store_code': r.store_code, 'store_name': clean(r.store_name), 'chainname': clean(r.chainname),
               'subchainname': clean(r.subchainname), 'city': clean(r.city),
               'latitude': float(r.latitude), 'longitude': float(r.longitude),
               'average_price_diff': round(float(r.regular), 2), 'item_count': len(g), 'date': date,
               'items': [[int(c), round(float(v), 2)] + ([e] if isinstance(e, list) else [])
                         for c, v, e in zip(g.itemcode, g.price, g.promo_enc)]}
        name = f'{r.store_code}.json'
        (sf / name).write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        written.add(name)
    for name in old - written:
        (sf / name).unlink()

    print(f'{len(onmap)} stores on the map ({len(st) - len(onmap)} without coordinates)')
    print(onmap.groupby('chainname')[['regular', 'effective', 'popular_item_count']]
          .agg(['count', 'mean']).round(2).to_string())
    print(f'corr regular/effective: {onmap.regular.corr(onmap.effective):.2f}; {time.time() - t0:.0f}s')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('date')
    ap.add_argument('--min-stores', type=int, default=10)
    a = ap.parse_args()
    main(a.date, a.min_stores)
