"""ISO 3166 country and subdivision normalization for the Caribbean region.

Codes follow ISO 3166-1 (alpha-2, alpha-3, numeric). Only identifiers are normalized: values that
cannot be matched unambiguously are returned as ``None`` instead of being guessed.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass


@dataclass(frozen=True)
class Country:
    iso2: str
    iso3: str
    numeric: str
    name: str


_COUNTRIES = (
    Country("AG", "ATG", "028", "Antigua and Barbuda"),
    Country("AI", "AIA", "660", "Anguilla"),
    Country("AW", "ABW", "533", "Aruba"),
    Country("BB", "BRB", "052", "Barbados"),
    Country("BL", "BLM", "652", "Saint Barthélemy"),
    Country("BM", "BMU", "060", "Bermuda"),
    Country("BQ", "BES", "535", "Bonaire, Sint Eustatius and Saba"),
    Country("BS", "BHS", "044", "Bahamas"),
    Country("BZ", "BLZ", "084", "Belize"),
    Country("CU", "CUB", "192", "Cuba"),
    Country("CW", "CUW", "531", "Curaçao"),
    Country("DM", "DMA", "212", "Dominica"),
    Country("DO", "DOM", "214", "Dominican Republic"),
    Country("GD", "GRD", "308", "Grenada"),
    Country("GP", "GLP", "312", "Guadeloupe"),
    Country("GY", "GUY", "328", "Guyana"),
    Country("HT", "HTI", "332", "Haiti"),
    Country("JM", "JAM", "388", "Jamaica"),
    Country("KN", "KNA", "659", "Saint Kitts and Nevis"),
    Country("KY", "CYM", "136", "Cayman Islands"),
    Country("LC", "LCA", "662", "Saint Lucia"),
    Country("MF", "MAF", "663", "Saint Martin (French part)"),
    Country("MQ", "MTQ", "474", "Martinique"),
    Country("MS", "MSR", "500", "Montserrat"),
    Country("PR", "PRI", "630", "Puerto Rico"),
    Country("SR", "SUR", "740", "Suriname"),
    Country("SX", "SXM", "534", "Sint Maarten (Dutch part)"),
    Country("TC", "TCA", "796", "Turks and Caicos Islands"),
    Country("TT", "TTO", "780", "Trinidad and Tobago"),
    Country("VC", "VCT", "670", "Saint Vincent and the Grenadines"),
    Country("VG", "VGB", "092", "Virgin Islands (British)"),
    Country("VI", "VIR", "850", "Virgin Islands (U.S.)"),
)


def name_key(value: str) -> str:
    """Comparison key: accent/case/punctuation-insensitive, 'St.' == 'Saint'."""
    text = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode().lower()
    text = re.sub(r"\bst\b\.?", "saint", text)
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


_LOOKUP: dict[str, Country] = {}
for _country in _COUNTRIES:
    for _value in (_country.iso2, _country.iso3, _country.numeric):
        _LOOKUP[_value] = _country
    _LOOKUP[name_key(_country.name)] = _country


def normalize_country(value: object) -> Country:
    """Resolve an ISO alpha-2/alpha-3/numeric code or exact English name; raise if unknown."""
    country = find_country(value)
    if country is None:
        raise ValueError(f"Unrecognized country identifier: {value!r}")
    return country


def find_country(value: object) -> Country | None:
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    if text.isdigit():
        return _LOOKUP.get(text.zfill(3))
    return _LOOKUP.get(text.upper()) or _LOOKUP.get(name_key(text))


def normalize_subdivision(
    value: object, admin_codes: dict[str, str], name: object = None
) -> tuple[str | None, str]:
    """Return (ISO 3166-2 code or None, method).

    A source code is accepted only if it is in the catalog's reviewed code list. If the source
    has no usable code, an exact (normalized) name match is used and labeled as such. Anything
    else stays null.
    """
    if value is not None and str(value).strip():
        code = str(value).strip().upper().replace("_", "-")
        if code in admin_codes:
            return code, "source_code"
        return None, "source_code_unrecognized"
    if name is not None and str(name).strip():
        wanted = name_key(str(name))
        matches = [code for code, label in admin_codes.items() if name_key(label) == wanted]
        if len(matches) == 1:
            return matches[0], "exact_name_match"
    return None, "unmatched"
