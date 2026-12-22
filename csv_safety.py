"""CSV formula-injection guard for the CSVs the site publishes (security review 2026-12-22).

Store and product names come from the chains' files. A text cell that starts with = + - @ (or a
tab / carriage return) can run as a formula when someone opens the CSV in Excel or Sheets. Such
cells get a leading apostrophe; numbers (including negative ones like -4.12) are left alone.
"""
import re

_RISKY = ('=', '+', '-', '@', '\t', '\r')
_NUMBER = re.compile(r'^\s*[-+]?\d+(\.\d+)?([eE][-+]?\d+)?\s*$')


def safe_cell(v):
    if isinstance(v, str) and v.startswith(_RISKY) and not _NUMBER.match(v):
        return "'" + v
    return v


def unsafe_cell(v):
    """Reverse safe_cell (for code that reads our own CSVs back, e.g. csv_to_geojson)."""
    if isinstance(v, str) and len(v) > 1 and v[0] == "'" and v[1:].startswith(_RISKY) and not _NUMBER.match(v[1:]):
        return v[1:]
    return v


def csv_safe(df):
    """Copy of a DataFrame with risky text cells defused (text columns only)."""
    out = df.copy()
    for col in out.columns:
        if out[col].dtype == object:
            out[col] = out[col].map(safe_cell)
    return out
