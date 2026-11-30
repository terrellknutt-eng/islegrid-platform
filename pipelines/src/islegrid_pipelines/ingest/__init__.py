"""Reproducible source acquisition, cleaning, quality reporting and local PostGIS loading.

Stages are deliberately separate: ``acquire`` keeps an immutable raw copy plus a manifest,
``process`` writes versioned cleaned outputs and quality reports, and ``load`` writes only
explicitly approved bundles to a local database.
"""

PIPELINE_VERSION = "2026.11.30"
