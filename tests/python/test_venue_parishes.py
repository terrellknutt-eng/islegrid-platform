"""Parish assignment for venues: inside, near-coast fallback, and honest null."""

import geopandas as gpd
from islegrid_pipelines.venues.parishes import assign_parishes
from shapely.geometry import Point, box

# Two adjacent test squares near Kingston (isolated test geometry, not real parishes).
PARISHES = gpd.GeoDataFrame(
    {
        "name": ["West Test", "East Test"],
        "iso_3166_2": ["JM-T1", "JM-T2"],
    },
    geometry=[box(-76.90, 17.95, -76.80, 18.05), box(-76.80, 17.95, -76.70, 18.05)],
    crs="EPSG:4326",
)


def _venues(points):
    return gpd.GeoDataFrame(
        {"venue_id": [str(i) for i in range(len(points))]},
        geometry=[Point(x, y) for x, y in points],
        crs="EPSG:4326",
    )


def test_inside_and_nearby_and_far():
    result = assign_parishes(
        _venues([(-76.85, 18.0), (-76.75, 18.0), (-76.75, 17.945), (-76.75, 17.5)]),
        PARISHES,
        max_distance_m=2000,
    ).set_index("venue_id")
    assert result.loc["0", "parish"] == "West Test"
    assert result.loc["0", "parish_method"] == "within"
    assert result.loc["1", "parish"] == "East Test"
    # ~550 m off the coast edge: nearest parish, with the distance recorded.
    assert result.loc["2", "parish"] == "East Test"
    assert result.loc["2", "parish_method"] == "nearest"
    assert 0 < result.loc["2", "distance_to_parish_m"] <= 2000
    # ~50 km away: stays null, never guessed.
    assert result.loc["3", "parish"] is None
    assert result.loc["3", "parish_method"] == "unassigned"


def test_every_venue_gets_a_row():
    venues = _venues([(-76.85, 18.0), (-76.75, 18.0)])
    assert len(assign_parishes(venues, PARISHES)) == len(venues)
