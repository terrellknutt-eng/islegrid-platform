"""Entertainment venue candidate repository built from OpenStreetMap plus manual verification.

OSM features matching configurable tag rules become *candidates*. Nothing is treated as a
confirmed venue until a person records a verification with an official URL and date. Names,
coordinates, capacities, contacts, attendance and prices are only ever copied from a source;
missing values stay null.
"""

VENUE_PIPELINE_VERSION = "2026.12.01"
