"""Store price score for the efoliknot maps: weighted store-product dummy (CPD) regression.

    ln p(s,i) = a(i) + b(s) + e(s,i),   weighted least squares with item weights w(i)

  a(i)  item effect: the item's log price at the average store
  b(s)  store effect: the store's log price level, centred so the plain mean over all stores is 0
  score(s) = 100 * (exp(b(s)) - 1): % above (+) or below (-) the average store, like-for-like

Item weights (two-level index, CBS CPI weights at the upper level):
  each popular item's category is mapped to a CBS CPI item (cbs_category_map.csv, CPI weights from
  January 2025). A CBS item's weight is split equally across the popular items mapped to it.
  Items with no category, or a category not in the map, get the mean weight of the mapped items
  (they count as an average item). Categories mapped with weight 0 (tobacco) are left out of the score.

Solved by alternating weighted means, which is exact for this two-way model:
  a(i) = mean over the stores selling i of (y - b(s))          (w is constant within an item)
  b(s) = weighted mean over the items of s of (y - a(i)), then centred
Same estimator as the 2026-11 basket-methods study (PriceTracker/2026-11-01/.../code/lib.py).
"""
from pathlib import Path

import numpy as np
import pandas as pd

CBS_MAP = Path(__file__).parent / 'cbs_category_map.csv'


def cpd(store, item, y, w, it=2000, tol=1e-8):
    """store, item: arrays of keys; y: log prices; w: per-row weight, constant within an item.
    Returns (b per store as a Series, a per item as a Series, iterations used)."""
    s_codes, s_idx = np.unique(np.asarray(store), return_inverse=True)
    i_codes, i_idx = np.unique(np.asarray(item), return_inverse=True)
    y = np.asarray(y, float)
    w = np.asarray(w, float)
    n_i = np.bincount(i_idx, minlength=len(i_codes)).astype(float)
    wsum = np.bincount(s_idx, w, len(s_codes))
    b = np.zeros(len(s_codes))
    for k in range(1, it + 1):
        a = np.bincount(i_idx, y - b[s_idx], len(i_codes)) / n_i
        bn = np.bincount(s_idx, w * (y - a[i_idx]), len(s_codes)) / np.where(wsum > 0, wsum, np.nan)
        bn -= np.nanmean(bn)
        done = np.nanmax(np.abs(bn - b)) < tol
        b = bn
        if done:
            break
    else:
        raise RuntimeError(f'CPD did not converge in {it} iterations')
    a = np.bincount(i_idx, y - b[s_idx], len(i_codes)) / n_i
    return pd.Series(b, index=s_codes), pd.Series(a, index=i_codes), k


def item_weights(items, cbs_map=CBS_MAP, unmapped='mean'):
    """items: DataFrame with itemcode, category (the popular items). Returns a DataFrame indexed by
    itemcode with cbs_item, cbs_w (per 1000) and w (the item's weight; 0 = left out).
    unmapped='mean' gives unmapped items the mean mapped weight; 'drop' gives them 0."""
    m = pd.read_csv(cbs_map, encoding='utf-8-sig').drop_duplicates('category').set_index('category')
    d = items[['itemcode', 'category']].drop_duplicates('itemcode').set_index('itemcode')
    d['cbs_item'] = d.category.map(m.cbs_item)
    d['cbs_w'] = d.category.map(m.cbs_weight_per_1000)
    mapped = d.cbs_w > 0
    d['w'] = 0.0
    d.loc[mapped, 'w'] = d.cbs_w[mapped] / d[mapped].groupby('cbs_item').cbs_w.transform('size')
    if unmapped == 'mean':
        d.loc[d.cbs_w.isna(), 'w'] = d.w[mapped].mean()
    return d


def cpd_scores(p, w, cols=('price', 'effective')):
    """p: store_code, itemcode and price columns; w: item weight Series (itemcode -> w).
    Returns (scores per store in %, reference price per item, iterations), each with one column per price column.
    The reference price exp(a(i)) is the item's price at the average store."""
    p = p[p.itemcode.map(w).fillna(0) > 0]
    wr = p.itemcode.map(w).to_numpy()
    scores, refs, iters = {}, {}, {}
    for c in cols:
        b, a, k = cpd(p.store_code.astype(str).to_numpy(), p.itemcode.to_numpy(), np.log(p[c].to_numpy()), wr)
        scores[c], refs[c], iters[c] = (np.exp(b) - 1) * 100, np.exp(a), k
    s = pd.DataFrame(scores)
    s['scored_items'] = p.groupby(p.store_code.astype(str)).size()
    return s, pd.DataFrame(refs), iters
