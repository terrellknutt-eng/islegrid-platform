# Venue verification review

`islegrid-venues review` gathers evidence for every venue candidate and produces a **restricted** review queue. Automation only collects evidence and raises flags. **Only a named human reviewer can approve a venue**, and only when the evidence gate passes. Candidates are never published as verified.

```sh
uv run islegrid-venues build --country JM
uv run islegrid-venues review --country JM --check-urls
```

`build` refreshes the venue repository. `review` writes the evidence ledger, flags and review queue, and the `--check-urls` option re-checks each evidence URL over the network (once per day; results are cached).

Outputs are written to `data/processed/observed/<iso2>/venue-review/<UTC timestamp>/` (git-ignored, restricted), and `LATEST` points to the newest run.

| File                      | Contents                                                                                                                                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `venue_review_queue.gpkg` | QGIS layers `review_queue` (every candidate, with status, flags and evidence counts) and `merge_proposals` (lines between possible duplicates)                                                                                                               |
| `venue_review_queue.csv`  | The same queue as a table                                                                                                                                                                                                                                    |
| `evidence_ledger.csv`     | One row per field and source: candidate, field (name, category, location, operating_status), value, source type, source URL or OSM reference, source date, method, reviewer, licence, coordinate accuracy, limitations, and whether the source was reachable |
| `review_report.{json,md}` | Counts of approved, pending, candidate, rejected and duplicate records, flag counts and the policy                                                                                                                                                           |

URL checks are cached in `data/raw/observed/<iso2>/venues-manual/url_checks.csv` (status, final URL, time), so review runs are reproducible.

## Evidence and flags

| Evidence source                | How it is recorded                                                                                                                                                                                    |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenStreetMap feature          | Name, category and location for each OSM member, with the snapshot date and ODbL licence. Accuracy is "not stated", and OSM is crowd-sourced, not proof of current operation.                         |
| Manual and pilot evidence URLs | Classified as `official_or_organizer`, `government`, `press_or_directory` or `web_unclassified`, with HTTP reachability. **An unreachable source is recorded as unreachable, never as verification.** |
| Field observations             | Entered by reviewers (`location_method = field_gnss`)                                                                                                                                                 |

| Flag                                      | Meaning                                                                                            |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `ambiguous_name`                          | No name, or only generic words ("Bar")                                                             |
| `possible_duplicate`                      | Part of an unresolved merge pair. Original source IDs are always kept, and no new IDs are created. |
| `stale_or_damaged_status`                 | OSM lifecycle or hurricane-damage tags                                                             |
| `stale_osm_check_date`                    | OSM `check_date` more than 2 years old                                                             |
| `stale_verification`                      | Last verified more than 365 days ago                                                               |
| `missing_provenance`                      | No OSM source and no manual record                                                                 |
| `source_unreachable`                      | An evidence URL failed                                                                             |
| `automated_evidence_only`                 | Evidence came from automated research. A human must confirm it.                                    |
| `coordinates_copied_from_osm_unconfirmed` | Manual coordinates were copied from OSM, not independently confirmed                               |
| `conflicting_coordinates`                 | Manual coordinates are more than 100 m from the record's OSM feature                               |
| `confirm_entertainment_use`               | The category only _possibly_ hosts entertainment, such as a stadium or community centre            |

## Human review and approval policy

Reviewers record decisions in `data/raw/observed/<iso2>/venues-manual/review_decisions.csv`. The template is `pipelines/venues/templates/review_decisions.csv`, with the columns `candidate_id, decision, duplicate_of, reviewer, reviewed_on, evidence_urls, location_method, coordinate_accuracy_m, notes`.

- **Decisions:** `approve`, `reject`, `duplicate` (with `duplicate_of`) or `needs_more_evidence`.
- **Reviewer:** must be a named human. Rows naming an automated reviewer (`automated…`, `Claude…`, `AI…`) and future dates are rejected.
- **An approval takes effect only if all of these hold:**
  - there is reachable non-OSM evidence, or a field observation;
  - `location_method` is `field_gnss`, `operator_record` or `osm_feature_confirmed_on_imagery`;
  - there are no unresolved `possible_duplicate`, `stale_or_damaged_status` or `ambiguous_name` flags.

  Otherwise the record stays `pending_human_review`, and the reason is shown in `approval_blocked`.

- **Loader and intelligence engine:** they now need `human_verified` in the venue build. The manual record must be `verified` by a reviewer who isn't automated. The 12 pilot venues, verified only by automated research, are therefore **excluded** until a person reviews them.
- **Never inferred:** capacity, prices, parking, gate positions, accessibility and emergency exits.

## Jamaica run (2026-12-02, `20261202T043756Z`)

| Status               | Records |
| -------------------- | ------: |
| approved             |       0 |
| pending_human_review |      15 |
| candidate            |     549 |
| rejected / duplicate |   0 / 0 |

Flags:

| Flag                                      | Records |
| ----------------------------------------- | ------: |
| `ambiguous_name`                          |     143 |
| `confirm_entertainment_use`               |      56 |
| `possible_duplicate`                      |      45 |
| `stale_or_damaged_status`                 |      23 |
| `automated_evidence_only`                 |      20 |
| `coordinates_copied_from_osm_unconfirmed` |       9 |
| `stale_osm_check_date`                    |       1 |

There are 27 merge proposals. All 16 evidence URLs returned HTTP 200 on the 2026-12-02 re-run (build `1018af01d6321c33-i22b6b3fa-p2026.12.01`). The re-run matches the 2026-12-01 run exactly: `review_decisions.csv` still holds no human decisions. The 1,683-row field-level evidence ledger, the QGIS queue (`venue_review_queue.gpkg`/`.csv`) and the report are in `data/processed/observed/jm/venue-review/20261202T043756Z/` (git-ignored, restricted).

No record is approved, because no human review has happened yet. The automated research shows the 15 pending records have current evidence, but **coordinates were not confirmed by map inspection or field visits**. That needs a reviewer with imagery access or a site visit.
