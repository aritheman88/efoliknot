"""Store filters shared by the regular and effective price maps (efoliknot.net).

Both views must use the same store set, so the toggle on the main page only
recolours markers. Pharmacies, convenience/fuel chains and online/Be stores are
not supermarkets and stay off the map.
"""
EXCLUDED_CHAINS = ['סופר פארם', 'Yellow', 'דור אלון', 'גוד פארם']
# 'פארם פלוס' is Super Sapir's drugstore; like Be it is on the pharm map (update_pharm.PHARM_SUBCHAINS).
EXCLUDED_SUBCHAINS = ['Be', 'פארם פלוס', 'אונליין']
EXCLUDED_CITIES = ['unknown']
# Online-only stores (Tiv Taam "ליקוט ..." picking stores, "... אונליין ...", or a website as the
# address, e.g. Carrefour online / Quik): not a shop a visitor can walk into.
# Applied to the store markers only; the item averages are unchanged.
# Not '@': Netiv HaHesed and Bar-Kol put it in the names of physical stores.
# 'וולט': Super Sapir / King Store price lists for Wolt deliveries (about 20% above their shelf prices).
EXCLUDED_STORENAME_LIKE = ['%ליקוט%', '%אונליין%', '%וולט%']
EXCLUDED_ADDRESS_LIKE = ['http%']


def is_online_store(storename, address):
    """Python twin of the two LIKE lists, for scripts that filter in pandas."""
    # pandas passes NaN (a float) for a missing name or address
    name = storename if isinstance(storename, str) else ''
    addr = address.strip() if isinstance(address, str) else ''
    return 'ליקוט' in name or 'אונליין' in name or 'וולט' in name or addr.startswith('http')


def sql_list(values):
    return ', '.join("'" + v.replace("'", "''") + "'" for v in values)
