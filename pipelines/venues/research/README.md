# Jamaica venue verification pilot (Step 13A)

`jamaica_pilot_2026-11.csv` holds 20 prominent Jamaica entertainment venues, researched on 2026-11-30. They cover Kingston, Montego Bay, Negril, Ocho Rios/St Ann, Trelawny and St Elizabeth. The columns follow the manual-record template, plus `evidence_url` and `evidence_summary`.

- **Who verified them:** every row has `verified_by = automated web research (Claude)`. That was a web check, not a site visit or a phone call, and a person should review it before anything is published.
- **Verified (12):** an official or reputable 2025-2026 source shows events at the venue after Hurricane Melissa.
- **Unverified (8):** no such evidence was found. These are kept so a person can follow up.
- **Locations:** coordinates come from the linked OpenStreetMap feature (`osm_ref`), or are copied from the OSM way or node named in `source_description`. Nothing is estimated.
- **Not recorded:** capacity, prices, attendance and contacts.
- **Catherine Hall:** the two OSM features for the complex were resolved as the same venue in `merge_decisions.csv`.

To use the file, copy it to `data/raw/observed/jm/venues-manual/manual_venue_records.csv`, then rebuild:

```sh
uv run islegrid-venues build --country JM
uv run islegrid-intelligence
```
