"""
Promo details for the store price tables (export_store_files.py, update_pharm.py).

The map's effective price per store+item is LEAST(shelf price, cheapest active
promo per unit), counting every promo in allpromos (club, credit-card and coupon
promos included). best_promos() returns that cheapest promo row with the details
the table shows; encode() packs it for the store files.

Store file item: [itemcode, shelf_price] or, when a promo is cheaper than the
shelf price, [itemcode, shelf_price, promo] with
    promo = [price_per_unit, end 'DD.MM.YY', who, min_qty, bundle_price]
    who   = club_id (0 everyone, 1 club, 2 credit card, 3 other) + 10 if coupon
min_qty and bundle_price are left out when the promo is for a single unit.
js/map.js (expandStoreFile / promoText) reads this.
"""
import math

import pandas as pd

BEST_PROMOS_SQL = """
    select distinct on (a.store_code, a.itemcode)
           a.store_code, a.itemcode,
           a.discounted_price_per_unit::float as promo,
           a.discounted_price::float          as bundle_price,
           a.min_qty::float                   as min_qty,
           a.promotion_end_date               as end_date,
           a.club_id, a.is_coupon
    from allpromos a
    {join}
    where a.upload_date = %(date)s
      and a.promotion_end_date >= %(date)s
      and {ppu_filter}
      {where}
    -- cheapest per unit; on a tie prefer a promo for everyone, then the longest
    order by a.store_code, a.itemcode, a.discounted_price_per_unit,
             a.club_id, a.is_coupon, a.promotion_end_date desc
"""


def best_promos(cur, date, join='', where='', ppu_filter='a.discounted_price_per_unit is not null', params=None):
    """Cheapest active promo per store+item on `date`, one row each."""
    sql = BEST_PROMOS_SQL.format(join=join, where=where, ppu_filter=ppu_filter)
    cur.execute(sql, {'date': date, **(params or {})})
    return pd.DataFrame(cur.fetchall(), columns=[d[0] for d in cur.description])


def _num(v):
    v = round(float(v), 2)
    return int(v) if v == int(v) else v


def encode(r):
    """Pack one best_promos row (itertuples) for a store file; None if no promo."""
    if r.promo is None or (isinstance(r.promo, float) and math.isnan(r.promo)):
        return None
    who = int(r.club_id or 0) + (10 if r.is_coupon else 0)
    out = [round(float(r.promo), 2), r.end_date.strftime('%d.%m.%y'), who]
    qty = r.min_qty
    if qty is not None and not math.isnan(qty) and qty != 1 and r.bundle_price is not None \
            and not math.isnan(r.bundle_price):
        out += [_num(qty), round(float(r.bundle_price), 2)]
    return out
