"""
Build the efoliknot maps from several sample dates (e.g. Tue 12-01, Mon 12-07, Thu 12-10),
so that day-of-week pricing (weekend promos, mid-week price changes) averages out.

Usage:
    python update_multi_sample.py --dates 2026-12-01,2026-12-07,2026-12-10
           [--min-days 2] [--min-stores 10] [--only main|pharm] [--out-main DIR] [--out-pharm DIR]

Method (agreed 2026-12-07), per map universe:
  store-item day price  = shelf price that day (min if listed twice); effective = LEAST(shelf,
                          cheapest active promo per unit that day), same rule as the single-date maps
  store-item price      = mean of its day prices over the sample dates, kept only if the store
                          listed the item on at least --min-days of the dates
  popular item          = kept store-items exist in more than --min-stores stores
  store score (--method cpd, default from 2026-12-10)
                        = weighted store-product dummy (CPD) regression on log prices, item weights
                          from CBS CPI weights by category; see price_index.py and the methodology note
                          (kimonaim repo: analysis/efoliknot_methodology/cpd/). Score = % above/below
                          the average store, like-for-like. Item reference price = exp(item effect),
                          the item's price at the average store (shown as the item's average on the site).
  store score (--method mean, the map until 2026-12)
                        = mean % gap of the store's popular items from the item's mean over stores
                          (regular and effective separately)
With a single date, --min-days 1 and --method mean this reproduces the single-date scripts.

Universes:
  main  = map_filters (no drugstores / Yellow / Dor Alon, no Be / online subchains, city known);
          items must be in the items table, as in popular_items_avg_prices.
          Markers also drop online-only stores (EXCLUDED_STORENAME_LIKE / ADDRESS_LIKE).
  pharm = Super-Pharm, Good Pharm, Be and Pharm Plus (Super Sapir), as in update_pharm.py.

Output (default: the live folders, like the single-date scripts):
  main  -> data/store_price_comparisons[_<label>].csv, data/store_effective_comparisons[_<label>].csv,
           data/stores.geojson, data/stores_effective.geojson, data/store_files/
  pharm -> pharm/data/store_comparisons_<label>.csv, stores.geojson, stores_effective.geojson, store_files/
Store-file rows are [itemcode, mean shelf price, promo, mean effective price]:
  promo = the cheapest promo on the LAST sample date (store_promos.encode), when it is cheaper than
          that day's shelf price, else null; it is what a visitor finds now.
  The 4th value (multi-date only) is given only when it differs from what js/map.js would derive
  from the first three, i.e. when the promo was not active on every sample date.
No database objects are created.
"""
import argparse
import hashlib
import io
import json
import math
import socket
import threading
import time
from pathlib import Path

import pandas as pd
import psycopg2

from config import pg_config
from map_filters import (EXCLUDED_CHAINS, EXCLUDED_SUBCHAINS, EXCLUDED_CITIES,
                         EXCLUDED_STORENAME_LIKE, EXCLUDED_ADDRESS_LIKE, is_online_store)
from store_promos import best_promos, encode
from csv_to_geojson import csv_to_geojson
from csv_safety import csv_safe
from price_index import item_weights, cpd_scores

HERE = Path(__file__).parent
STORE_COLS = ['store_code', 'store_name', 'chainname', 'subchainname', 'storeid',
              'address', 'city', 'zipcode', 'latitude', 'longitude']

# Per store+item over the sample dates. %(codes)s limits the work to the map's stores.
# fetch_agg runs it in store chunks and keeps items found in more than min_stores stores.
AGG_SQL = """
    with pr as (
        select upload_date, store_code, itemcode, min(itemprice)::float as price
        from allprices
        where upload_date = any(%(dates)s::date[]) and store_code = any(%(codes)s)
          and itemprice > 0
        group by 1, 2, 3),
    pm as (
        select upload_date, store_code, itemcode, min(discounted_price_per_unit)::float as promo
        from allpromos
        where upload_date = any(%(dates)s::date[]) and store_code = any(%(codes)s)
          and promotion_end_date >= upload_date and discounted_price_per_unit > 0
        group by 1, 2, 3),
    agg as (
        select pr.store_code, pr.itemcode, count(*) as n_days,
               avg(pr.price) as price,
               avg(least(pr.price, coalesce(pm.promo, pr.price))) as effective
        from pr left join pm using (upload_date, store_code, itemcode)
        group by 1, 2
        having count(*) >= %(min_days)s)
    -- compact rows for slow links: the store's position in codes, 4 decimals, effective only if it differs
    select array_position(%(codes)s::text[], store_code::text) as s, itemcode, n_days,
           round(price::numeric, 4)::float as price,
           nullif(round(effective::numeric, 4), round(price::numeric, 4))::float as effective
    from agg
"""


def clean(v):
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None
    return v


def connect():
    # keepalives: the aggregation runs for minutes with no traffic, and idle-looking connections get dropped
    conn = psycopg2.connect(**pg_config, keepalives=1, keepalives_idle=30, keepalives_interval=10, keepalives_count=5)
    conn.cursor().execute("set statement_timeout = 0")
    return conn


class Cur:
    """Cursor that can reconnect: the RDS link sometimes drops mid-query."""
    def __init__(self):
        self.conn = connect()
        self.cur = self.conn.cursor()

    def __getattr__(self, name):
        return getattr(self.cur, name)

    def reset(self):
        try:
            self.conn.close()
        except Exception:
            pass
        self.conn = connect()
        self.cur = self.conn.cursor()

    def _watch(self, done, limit):
        while not done.wait(min(5, limit)):
            if time.time() - self.beat > limit:   # beat moves whenever COPY data arrives
                return self._cut()

    def _cut(self):
        """Watchdog: a stalled link raises no error (the server sits in ClientWrite), so shut the
        socket down; libpq then fails the call and run() retries it."""
        print('  no data for too long; cutting the connection', flush=True)
        try:
            s = socket.socket(fileno=self.conn.fileno())
        except psycopg2.Error:   # already closed
            return
        try:
            s.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        finally:
            s.detach()   # the socket belongs to libpq

    def run(self, fn, tries=4, limit=1200):
        """fn(cursor) with reconnect-and-retry on a dropped or stalled connection (limit: seconds without data)."""
        for t in range(tries):
            self.beat = time.time()
            done = threading.Event()
            threading.Thread(target=self._watch, args=(done, limit), daemon=True).start()
            try:
                return fn(self.cur)
            except (psycopg2.DatabaseError, psycopg2.InterfaceError) as e:
                done.set()   # stop this attempt's watchdog before the reconnect
                # a link lost mid-COPY surfaces as a bare DatabaseError; real SQL errors are subclasses
                if not (isinstance(e, (psycopg2.OperationalError, psycopg2.InterfaceError))
                        or type(e) is psycopg2.DatabaseError) or t == tries - 1:
                    raise
                print(f'  connection lost ({str(e).strip().splitlines()[0]}); retry {t + 1}/{tries - 1}', flush=True)
                time.sleep(15 * (t + 1))
                self.reset()
            finally:
                done.set()


def q(cur, sql, params=None):
    def go(c):
        c.execute(sql, params)
        return pd.DataFrame(c.fetchall(), columns=[d[0] for d in c.description])
    return cur.run(go)


class Beat(io.StringIO):
    """COPY target that tells the watchdog data is still arriving (slow is fine, stalled is not)."""
    def __init__(self, cur):
        super().__init__()
        self.owner = cur

    def write(self, b):
        self.owner.beat = time.time()
        return super().write(b)


def fetch_copy(cur, sql, params, limit=1200):
    """Large result via COPY (much lighter than fetchall for ~10M rows)."""
    def go(c):
        buf = Beat(cur)
        c.copy_expert(f'copy ({c.mogrify(sql, params).decode()}) to stdout with csv header', buf)
        buf.seek(0)
        return pd.read_csv(buf)
    return cur.run(go, limit=limit)


def fetch_agg(cur, dates, codes, a, chunk=100):
    """AGG_SQL in store chunks, so a dropped connection costs one chunk, not the whole query.
    The per-store rows do not depend on other stores; the item filter (in more than
    min_stores stores) is applied here, over all chunks. With --cache-dir finished chunks are
    kept on disk and a rerun resumes from them (use a new folder after any database change)."""
    codes = sorted(codes)
    parts = []
    for i in range(0, len(codes), chunk):
        part = codes[i:i + chunk]
        key = hashlib.md5(json.dumps([AGG_SQL, dates, part, a.min_days]).encode()).hexdigest()
        f = Path(a.cache_dir) / f'{key}.pkl' if a.cache_dir else None
        if f and f.exists():
            d = pd.read_pickle(f)
        else:
            # 7 min of silence means the link stalled
            d = fetch_copy(cur, AGG_SQL, {'dates': dates, 'codes': part, 'min_days': a.min_days}, limit=420)
            d.insert(0, 'store_code', d.pop('s').map(dict(enumerate(part, 1))))
            d['effective'] = d.effective.astype(float).fillna(d.price)
            if f:
                f.parent.mkdir(parents=True, exist_ok=True)
                d.to_pickle(f.with_suffix('.tmp'))
                f.with_suffix('.tmp').replace(f)
        d['store_code'] = d.store_code.astype(pd.CategoricalDtype(codes))
        parts.append(d)
        print(f'  {time.strftime("%H:%M:%S")} fetched stores {i + 1}-{i + len(part)} of {len(codes)} ({len(d):,} rows)', flush=True)
    p = pd.concat(parts, ignore_index=True)
    n_stores = p.groupby('itemcode').size()
    p = p[p.itemcode.isin(n_stores.index[n_stores > a.min_stores])].reset_index(drop=True)
    p['store_code'] = p.store_code.cat.remove_unused_categories()
    return p


def score(p, names, method='cpd'):
    """Item reference prices, per-row % gaps and store scores (regular + effective)."""
    avg = p.groupby('itemcode').agg(avg_regular=('price', 'mean'), avg_effective=('effective', 'mean'))
    if method == 'cpd':
        w = item_weights(names[names.itemcode.isin(p.itemcode)])
        s, ref, iters = cpd_scores(p, w.w)
        print(f'  CPD: {int((w.w > 0).sum()):,} scored items ({int((w.cbs_w > 0).sum()):,} with CBS weights, '
              f'{int(w.cbs_w.isna().sum()):,} at the average weight, {int((w.cbs_w == 0).sum()):,} tobacco left out); '
              f'iterations {iters}')
        # reference price = price at the average store; items left out of the score keep the plain mean
        avg['avg_regular'] = ref.price.reindex(avg.index).fillna(avg.avg_regular)
        avg['avg_effective'] = ref.effective.reindex(avg.index).fillna(avg.avg_effective)
    p = p.join(avg, on='itemcode')
    p['d_regular'] = (p.price - p.avg_regular) / p.avg_regular * 100
    p['d_effective'] = (p.effective - p.avg_effective) / p.avg_effective * 100
    if method == 'cpd':
        s = s.rename(columns={'price': 'regular'})[['regular', 'effective']]
        s['popular_item_count'] = p.groupby(p.store_code.astype(str), observed=True).size()
    else:
        s = p.groupby('store_code', observed=True).agg(regular=('d_regular', 'mean'),
                                                       effective=('d_effective', 'mean'),
                                                       popular_item_count=('itemcode', 'size'))
    s.index = s.index.astype(str)
    return p, avg, s


def cached(cache_dir, key, fn):
    """fn() once per key when cache_dir is set (see --cache-dir)."""
    if not cache_dir:
        return fn()
    f = Path(cache_dir) / (hashlib.md5(json.dumps(key).encode()).hexdigest() + '.pkl')
    if f.exists():
        return pd.read_pickle(f)
    d = fn()
    d.to_pickle(f.with_suffix('.tmp'))
    f.with_suffix('.tmp').replace(f)
    return d


SHELF_SQL = """select store_code, itemcode, min(itemprice)::float as last_price from allprices
               where upload_date = %(date)s and store_code = any(%(codes)s) and itemprice > 0 group by 1, 2"""


def add_promos(cur, p, last_date, cache_dir=None):
    """Attach the last date's cheapest promo (details for the table) and the explicit effective."""
    codes = sorted(p.store_code.cat.categories)
    promos = cached(cache_dir, ['promos', last_date, codes], lambda: cur.run(
        lambda c: best_promos(c, last_date, where='and a.store_code = any(%(codes)s)',
                              ppu_filter='a.discounted_price_per_unit > 0', params={'codes': codes})))
    print(f'  {time.strftime("%H:%M:%S")} promos for {last_date}: {len(promos):,} rows', flush=True)
    shelf = cached(cache_dir, ['shelf', SHELF_SQL, last_date, codes], lambda: fetch_copy(
        cur, SHELF_SQL, {'date': last_date, 'codes': codes}, limit=420))
    shelf['store_code'] = shelf.store_code.astype(str)
    print(f'  {time.strftime("%H:%M:%S")} shelf prices for {last_date}: {len(shelf):,} rows', flush=True)
    p = p.astype({'store_code': str}).merge(promos, how='left', on=['store_code', 'itemcode']) \
         .merge(shelf, how='left', on=['store_code', 'itemcode'])
    cheaper = p.promo < p.last_price
    p['promo_enc'] = None
    p.loc[cheaper, 'promo_enc'] = pd.Series([encode(r) for r in p[cheaper].itertuples()],
                                            index=p.index[cheaper], dtype=object)
    # what js/map.js would show without a 4th value
    implied = p.price.where(~cheaper, p[['price', 'promo']].min(axis=1))
    p['eff_out'] = p.effective.round(2).where((p.effective - implied).abs() >= 0.005)
    return p


def row(code, price, enc, eff):
    out = [int(code), round(float(price), 2)]
    if isinstance(enc, list) or not pd.isna(eff):
        out.append(enc if isinstance(enc, list) else None)
    if not pd.isna(eff):
        out.append(float(eff))
    return out


def write_store_files(sf, p, avg, names, onmap, label, dates, diff_col):
    sf.mkdir(parents=True, exist_ok=True)
    old = {f.name for f in sf.glob('*.json')}
    items = avg.reset_index().merge(names, how='inner', on='itemcode')
    shared = {'date': label, 'dates': dates,
              'fields': ['itemname', 'manufacturer', 'brand', 'category', 'average_price', 'average_effective_price'],
              'items': {str(int(r.itemcode)): [clean(r.itemname), clean(r.supplier), clean(r.brand),
                                               clean(r.category), round(float(r.avg_regular), 2),
                                               round(float(r.avg_effective), 2)]
                        for r in items.itertuples()}}
    (sf / 'items.json').write_text(json.dumps(shared, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    written = {'items.json'}
    by_store = dict(tuple(p.groupby('store_code')))
    for r in onmap.itertuples():
        g = by_store.get(r.store_code)
        if g is None:
            continue
        doc = {'store_code': r.store_code, 'store_name': clean(r.store_name), 'chainname': clean(r.chainname),
               'subchainname': clean(r.subchainname), 'city': clean(r.city),
               'latitude': float(r.latitude), 'longitude': float(r.longitude),
               'average_price_diff': round(float(getattr(r, diff_col)), 2), 'item_count': len(g),
               'date': label, 'dates': dates,
               'items': [row(c, v, e, x) for c, v, e, x in zip(g.itemcode, g.price, g.promo_enc, g.eff_out)]}
        name = f'{r.store_code}.json'
        (sf / name).write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        written.add(name)
    for name in old - written:
        (sf / name).unlink()
    size = sum(f.stat().st_size for f in sf.glob('*.json')) / 1e6
    print(f'  {len(written) - 1:,} store files + items.json ({size:.0f} MB), removed {len(old - written)} old')


def build_main(cur, dates, label, a, out):
    t0 = time.time()
    print(f'\n== main map ({label}) ==')
    stores = q(cur, """
        select store_code, storename as store_name, chainname, subchainname, storeid,
               address, city, zipcode, latitude, longitude
        from all_stores
        where chainname <> all(%s) and subchainname <> all(%s) and city <> all(%s)  -- NULLs out, as in the views
        """,
               (EXCLUDED_CHAINS, EXCLUDED_SUBCHAINS, EXCLUDED_CITIES))
    p = fetch_agg(cur, dates, list(stores.store_code), a)
    # items must be in the items table (as popular_items_avg_prices joins items)
    names = q(cur, "select itemcode, itemname, supplier, brand, category from items where itemcode = any(%s)",
              ([int(c) for c in p.itemcode.unique()],)).drop_duplicates('itemcode')
    p = p[p.itemcode.isin(names.itemcode)]
    print(f'  {len(p):,} store-items, {p.itemcode.nunique():,} popular items, {p.store_code.nunique():,} stores '
          f'({time.time() - t0:.0f}s)')
    print('  days per kept store-item:', p.n_days.value_counts().sort_index().to_dict())
    p, avg, s = score(p, names, a.method)

    st = stores.merge(s, left_on='store_code', right_index=True)
    markers = st[~st.apply(lambda r: is_online_store(r.store_name, r.address), axis=1)]
    out.mkdir(parents=True, exist_ok=True)
    for col, stem, geo in [('regular', 'store_price_comparisons', 'stores.geojson'),
                           ('effective', 'store_effective_comparisons', 'stores_effective.geojson')]:
        df = markers[STORE_COLS + [col, 'popular_item_count']].rename(columns={col: 'average_price_diff'}) \
            .sort_values('store_code')
        df = csv_safe(df)   # names starting with = + - @ can run as formulas in Excel
        df.to_csv(out / f'{stem}_{label}.csv', index=False, encoding='utf-8-sig')
        df.to_csv(out / f'{stem}.csv', index=False, encoding='utf-8-sig')
        csv_to_geojson(str(out / f'{stem}.csv'), str(out / geo))
    print(f'  {len(markers):,} stores ({markers.latitude.notna().sum():,} with coordinates)')
    print(markers.groupby('chainname')[['regular', 'effective']].mean().round(2).sort_values('regular').to_string())

    p = p[p.store_code.isin(markers.store_code)]
    p['store_code'] = p.store_code.astype(str).astype('category')
    p = add_promos(cur, p, dates[-1], a.cache_dir)
    onmap = markers[markers.latitude.notna() & markers.longitude.notna()]
    write_store_files(out / 'store_files', p, avg, names, onmap, label, dates, 'regular')
    print(f'  main done ({time.time() - t0:.0f}s)')
    return markers


def build_pharm(cur, dates, label, a, out):
    from update_pharm import PHARM_CHAINS, PHARM_SUBCHAINS, JUNK_RE, raw_names
    t0 = time.time()
    print(f'\n== pharm map ({label}) ==')
    stores = q(cur, """
        select store_code, storename as store_name, chainname, subchainname, storeid,
               address, city, zipcode, latitude, longitude
        from all_stores
        where (chainname = any(%s) or subchainname = any(%s))
          and coalesce(subchainname, '') <> 'אונליין'
          and coalesce(city, '') <> 'unknown'""", (PHARM_CHAINS, list(PHARM_SUBCHAINS)))
    p = fetch_agg(cur, dates, list(stores.store_code), a)
    popular = sorted(p.itemcode.unique())
    names = q(cur, "select itemcode, itemname, supplier, brand, category from items where itemcode = any(%s)",
              ([int(c) for c in popular],)).drop_duplicates('itemcode')
    names = pd.DataFrame({'itemcode': popular}).merge(names, how='left', on='itemcode')
    miss = names.itemname.isna()
    if miss.any():
        # raw PriceFull names, newest date first
        for d in reversed(dates):
            m = names.itemname.isna()
            if not m.any():
                break
            raw = raw_names(d, set(names.itemcode[m].astype(int)))
            names.loc[m, 'itemname'] = names.itemcode[m].astype(int).map(raw)
            names.loc[m, 'supplier'] = names.itemcode[m].astype(int).map(raw_names.manufacturer)
    names = names[~names.itemname.fillna('').str.contains(JUNK_RE)]
    p = p[p.itemcode.isin(names.itemcode)]
    print(f'  {len(p):,} store-items, {p.itemcode.nunique():,} popular items, {p.store_code.nunique():,} stores '
          f'({time.time() - t0:.0f}s)')
    p, avg, s = score(p, names, a.method)

    st = stores.merge(s, left_on='store_code', right_index=True)
    st['chainname'] = st.subchainname.map(PHARM_SUBCHAINS).fillna(st.chainname)
    out.mkdir(parents=True, exist_ok=True)
    csv_safe(st).to_csv(out / f'store_comparisons_{label}.csv', index=False, encoding='utf-8-sig')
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
        return {'type': 'FeatureCollection', 'date': label, 'dates': dates, 'features': feats}

    for col, name in [('regular', 'stores.geojson'), ('effective', 'stores_effective.geojson')]:
        (out / name).write_text(json.dumps(geojson(col), ensure_ascii=False), encoding='utf-8')
    print(f'  {len(onmap):,} stores on the map')
    print(onmap.groupby('chainname')[['regular', 'effective']].agg(['count', 'mean']).round(2).to_string())

    p['store_code'] = p.store_code.astype(str).astype('category')
    p = add_promos(cur, p, dates[-1], a.cache_dir)
    write_store_files(out / 'store_files', p, avg, names, onmap, label, dates, 'regular')
    print(f'  pharm done ({time.time() - t0:.0f}s)')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dates', required=True, help='comma-separated YYYY-MM-DD sample dates')
    ap.add_argument('--min-days', type=int, default=2)
    ap.add_argument('--min-stores', type=int, default=10)
    ap.add_argument('--only', choices=['main', 'pharm'])
    ap.add_argument('--method', choices=['cpd', 'mean'], default='cpd',
                    help='store score: cpd (weighted CPD, default) or mean (the map until 2026-12)')
    ap.add_argument('--out-main', default=str(HERE / 'data'))
    ap.add_argument('--out-pharm', default=str(HERE / 'pharm' / 'data'))
    ap.add_argument('--cache-dir', help='keep fetched chunks here, so a failed run can resume')
    a = ap.parse_args()
    dates = sorted(d.strip() for d in a.dates.split(','))
    if a.min_days > len(dates):
        ap.error('--min-days is larger than the number of dates')
    label = dates[0] if len(dates) == 1 else '_'.join([dates[0]] + [d[5:] for d in dates[1:]])

    cur = Cur()
    for d in dates:   # cheap existence checks (a count over allprices takes minutes)
        for t in ('allprices', 'allpromos'):
            if q(cur, f"select 1 from {t} where upload_date = %s limit 1", (d,)).empty:
                raise SystemExit(f'{t} has no rows for {d}')
    if a.only != 'pharm':
        build_main(cur, dates, label, a, Path(a.out_main))
    if a.only != 'main':
        build_pharm(cur, dates, label, a, Path(a.out_pharm))
    cur.conn.close()


if __name__ == '__main__':
    main()
