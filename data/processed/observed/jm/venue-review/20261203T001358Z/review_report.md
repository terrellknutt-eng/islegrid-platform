# Venue verification review (Jamaica)

Candidates are restricted. Only approved and auto_verified records are exported (`verified_venues.*`).

| Status | Records |
| --- | ---: |
| approved | 0 |
| auto_verified | 340 |
| needs_human_review | 64 |
| pending_human_review | 0 |
| candidate | 160 |
| rejected | 0 |
| duplicate | 0 |

| Flag | Records |
| --- | ---: |
| ambiguous_name | 143 |
| confirm_entertainment_use | 56 |
| possible_duplicate | 45 |
| stale_or_damaged_status | 23 |
| automated_evidence_only | 20 |
| coordinates_copied_from_osm_unconfirmed | 9 |
| stale_osm_check_date | 1 |

Merge proposals awaiting decision: 27

## Policy

- Records scoring >= 0.7 with no conflicts are `auto_verified` (source-backed), labeled as automated, never as human-approved.
- Coordinate, duplicate and status conflicts go to `needs_human_review`; weak or unprovenanced records stay `candidate` and are never presented as verified.
- Human approval (named reviewer) still overrides and is required for commercial release and safety-critical layouts.
- Unreachable sources are recorded as unreachable, not as verification.
- Capacity, prices, parking, gates, accessibility and exits are never inferred.
- Candidates stay restricted; only approved and auto_verified records are exported.
