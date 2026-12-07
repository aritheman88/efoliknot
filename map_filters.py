"""Store filters shared by the regular and effective price maps (efoliknot.net).

Both views must use the same store set, so the toggle on the main page only
recolours markers. Pharmacies, convenience/fuel chains and online/Be stores are
not supermarkets and stay off the map.
"""
EXCLUDED_CHAINS = ['סופר פארם', 'Yellow', 'דור אלון', 'גוד פארם']
EXCLUDED_SUBCHAINS = ['Be', 'אונליין']
EXCLUDED_CITIES = ['unknown']
# Online order-picking stores (Tiv Taam "ליקוט ..."): not a shop a visitor can walk into.
# Applied to the store markers only; the item averages are unchanged.
EXCLUDED_STORENAME_LIKE = '%ליקוט%'


def sql_list(values):
    return ', '.join("'" + v.replace("'", "''") + "'" for v in values)
