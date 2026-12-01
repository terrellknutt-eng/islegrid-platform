"""Entertainment spatial intelligence metrics.

All geometry arrives in EPSG:4326 and is projected to `params.projected_crs` (metres) for every
distance, area and density. Event metrics count *listings*; they never estimate attendance.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import geopandas as gpd
import h3
import numpy as np
import pandas as pd
import shapely
from rasterio.features import geometry_mask
from rasterio.transform import from_origin
from shapely.geometry import Polygon
from shapely.strtree import STRtree
from sklearn.cluster import DBSCAN, KMeans

WGS84 = "EPSG:4326"
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


@dataclass(frozen=True)
class Params:
    projected_crs: str
    timezone: str
    kde_bandwidth_m: float
    kde_cell_m: float
    h3_resolution: int
    dbscan_eps_m: float
    dbscan_min_samples: int
    community_max_distance_m: float
    competition_radius_m: float
    competition_window_hours: float
    population_cell_m: float
    accessibility_thresholds_km: tuple[float, ...]
    catchment_radii_km: tuple[float, ...]
    genre_clusters: int
    seasons: dict[str, tuple[int, ...]]


@dataclass
class Inputs:
    venues: gpd.GeoDataFrame  # venue_id, name, category, geometry (points)
    events: pd.DataFrame  # validated events (see events.read_events)
    parishes: gpd.GeoDataFrame  # name, iso_3166_2, geometry
    country: object  # national outline (shapely)
    places: gpd.GeoDataFrame  # name, place, geometry (points)
    roads: gpd.GeoDataFrame  # highway, geometry (lines)
    population: gpd.GeoDataFrame  # population, geometry (cell centre points)


@dataclass
class Results:
    venues: gpd.GeoDataFrame
    parishes: gpd.GeoDataFrame
    h3_cells: gpd.GeoDataFrame
    clusters: gpd.GeoDataFrame
    temporal: dict[str, pd.DataFrame]
    competition: pd.DataFrame
    saturation: pd.DataFrame
    genre_clusters: pd.DataFrame
    price_by_parish: pd.DataFrame
    accessibility: pd.DataFrame
    kde: dict
    summary: dict = field(default_factory=dict)


def _project(frame: gpd.GeoDataFrame, crs: str) -> gpd.GeoDataFrame:
    return frame.to_crs(crs)


# Assignment -----------------------------------------------------------------------------------


def assign_parish_and_community(inputs: Inputs, params: Params) -> gpd.GeoDataFrame:
    venues = inputs.venues.copy()
    joined = gpd.sjoin(
        venues,
        inputs.parishes[["name", "iso_3166_2", "geometry"]].rename(columns={"name": "parish"}),
        how="left",
        predicate="within",
    ).drop(columns="index_right")
    joined = joined[~joined.index.duplicated()]
    venues["parish"] = joined["parish"]
    venues["parish_code"] = joined["iso_3166_2"]
    venues["community"] = None
    venues["community_place_type"] = None
    venues["community_distance_m"] = np.nan
    places = inputs.places.dropna(subset=["name"])
    if len(places) and len(venues):
        crs = params.projected_crs
        vp = _project(venues, crs).geometry.values
        pp = _project(places, crs).geometry.values
        tree = STRtree(pp)
        idx = tree.nearest(vp)
        distance = shapely.distance(vp, pp[idx])
        near = distance <= params.community_max_distance_m
        venues.loc[near, "community"] = places["name"].values[idx][near]
        venues.loc[near, "community_place_type"] = places["place"].values[idx][near]
        venues["community_distance_m"] = np.round(np.where(near, distance, np.nan), 1)
    return venues


# Density, KDE and H3 ---------------------------------------------------------------------------


def parish_density(inputs: Inputs, venues: gpd.GeoDataFrame, params: Params) -> gpd.GeoDataFrame:
    parishes = inputs.parishes[["name", "iso_3166_2", "geometry"]].copy()
    parishes["area_km2"] = (_project(parishes, params.projected_crs).area / 1e6).round(3)
    counts = venues.groupby("parish").size()
    parishes["venues"] = parishes["name"].map(counts).fillna(0).astype(int)
    events = inputs.events.merge(
        venues[["venue_id", "parish"]], left_on="venue_ref", right_on="venue_id", how="left"
    )
    parishes["event_listings"] = parishes["name"].map(events.groupby("parish").size())
    parishes["event_listings"] = parishes["event_listings"].fillna(0).astype(int)
    pop = gpd.sjoin(inputs.population, parishes[["name", "geometry"]], predicate="within")
    parishes["population_estimate"] = parishes["name"].map(pop.groupby("name")["population"].sum())
    parishes["population_estimate"] = parishes["population_estimate"].fillna(0).round(0)
    parishes["venues_per_100km2"] = (parishes["venues"] / parishes["area_km2"] * 100).round(3)
    per = parishes["population_estimate"].replace(0, np.nan)
    parishes["venues_per_10k_people"] = (parishes["venues"] / per * 1e4).round(3)
    parishes["event_listings_per_venue"] = (
        parishes["event_listings"] / parishes["venues"].replace(0, np.nan)
    ).round(2)
    return parishes


def kernel_density(inputs: Inputs, venues: gpd.GeoDataFrame, params: Params) -> dict:
    """Gaussian KDE on a metric grid. Band 1: venues/km²; band 2: event listings/km²."""
    crs = params.projected_crs
    country = gpd.GeoSeries([inputs.country], crs=WGS84).to_crs(crs).iloc[0]
    minx, miny, maxx, maxy = country.bounds
    cell, h = params.kde_cell_m, params.kde_bandwidth_m
    width = int(math.ceil((maxx - minx) / cell))
    height = int(math.ceil((maxy - miny) / cell))
    transform = from_origin(minx, maxy, cell, cell)
    xs = minx + (np.arange(width) + 0.5) * cell
    ys = maxy - (np.arange(height) + 0.5) * cell
    pts = _project(venues, crs)
    weights_events = pts["event_listings"].to_numpy(dtype=float)
    bands = np.zeros((2, height, width), dtype="float32")
    norm = 1e6 / (2 * math.pi * h * h)  # kernel per m² -> per km²
    reach = 4 * h
    for (x, y), w in zip(
        zip(pts.geometry.x, pts.geometry.y, strict=True), weights_events, strict=True
    ):
        cols = np.where(np.abs(xs - x) <= reach)[0]
        rows = np.where(np.abs(ys - y) <= reach)[0]
        if not len(cols) or not len(rows):
            continue
        dx = xs[cols][None, :] - x
        dy = ys[rows][:, None] - y
        kernel = (norm * np.exp(-(dx * dx + dy * dy) / (2 * h * h))).astype("float32")
        window = (slice(rows[0], rows[-1] + 1), slice(cols[0], cols[-1] + 1))
        bands[0][window] += kernel
        bands[1][window] += kernel * w
    outside = geometry_mask([country], out_shape=(height, width), transform=transform)
    bands[:, outside] = np.nan
    return {
        "array": bands,
        "transform": transform,
        "crs": crs,
        "bands": ["venue_density_per_km2", "event_listing_density_per_km2"],
        "peak_venue_density_per_km2": float(np.nanmax(bands[0])) if len(pts) else 0.0,
        "peak_event_listing_density_per_km2": float(np.nanmax(bands[1])) if len(pts) else 0.0,
    }


def h3_aggregation(venues: gpd.GeoDataFrame, events: pd.DataFrame, params: Params):
    res = params.h3_resolution
    v = venues.assign(h3=[h3.latlng_to_cell(p.y, p.x, res) for p in venues.geometry])
    e = events.merge(v[["venue_id", "h3"]], left_on="venue_ref", right_on="venue_id")
    cells = sorted(set(v["h3"]))
    rows = []
    for cell in cells:
        ev = e[e["h3"] == cell]
        priced = ev.dropna(subset=["price_min"])
        currency = priced["currency"].mode().iloc[0] if len(priced) else None
        priced = priced[priced["currency"] == currency] if currency else priced
        rows.append(
            {
                "h3_cell": cell,
                "h3_resolution": res,
                "venues": int((v["h3"] == cell).sum()),
                "event_listings": len(ev),
                "event_days": ev["starts_at_utc"].dt.tz_convert(params.timezone).dt.date.nunique()
                if len(ev)
                else 0,
                "price_currency": currency,
                "median_price_min": float(priced["price_min"].median()) if len(priced) else None,
                "geometry": Polygon([(lng, lat) for lat, lng in h3.cell_to_boundary(cell)]),
            }
        )
    frame = (
        gpd.GeoDataFrame(rows, geometry="geometry", crs=WGS84)
        if rows
        else gpd.GeoDataFrame(
            columns=["h3_cell", "venues", "event_listings", "geometry"],
            geometry="geometry",
            crs=WGS84,
        )
    )
    if len(frame):
        frame["area_km2"] = (frame.to_crs(params.projected_crs).area / 1e6).round(4)
        frame["venues_per_km2"] = (frame["venues"] / frame["area_km2"]).round(3)
    return v, frame


# Clustering -----------------------------------------------------------------------------------


def dbscan_clusters(venues: gpd.GeoDataFrame, params: Params):
    venues = venues.copy()
    venues["dbscan_cluster"] = -1
    if len(venues) < params.dbscan_min_samples:
        return venues, gpd.GeoDataFrame(
            columns=["cluster", "geometry"], geometry="geometry", crs=WGS84
        )
    projected = _project(venues, params.projected_crs)
    xy = np.column_stack([projected.geometry.x, projected.geometry.y])
    labels = DBSCAN(eps=params.dbscan_eps_m, min_samples=params.dbscan_min_samples).fit_predict(xy)
    venues["dbscan_cluster"] = labels
    rows = []
    for label in sorted(set(labels) - {-1}):
        members = projected[labels == label]
        hull = shapely.convex_hull(shapely.multipoints(members.geometry.values)).buffer(50)
        rows.append(
            {
                "cluster": int(label),
                "venues": len(members),
                "event_listings": int(members["event_listings"].sum()),
                "parishes": ";".join(sorted(members["parish"].dropna().unique())),
                "top_categories": ";".join(members["category"].value_counts().index[:3]),
                "area_km2": round(hull.area / 1e6, 4),
                "geometry": hull,
            }
        )
    clusters = gpd.GeoDataFrame(
        rows or None,
        columns=[
            "cluster",
            "venues",
            "event_listings",
            "parishes",
            "top_categories",
            "area_km2",
            "geometry",
        ],
        geometry="geometry",
        crs=params.projected_crs,
    ).to_crs(WGS84)
    return venues, clusters


def genre_profiles(venues: gpd.GeoDataFrame, events: pd.DataFrame, params: Params):
    exploded = events[["venue_ref", "genre_list"]].explode("genre_list").dropna()
    if exploded.empty:
        venues = venues.assign(genre_cluster=-1, top_genres=None)
        return venues, pd.DataFrame(columns=["genre_cluster", "venues", "top_genres"])
    matrix = pd.crosstab(exploded["venue_ref"], exploded["genre_list"])
    shares = matrix.div(matrix.sum(axis=1), axis=0)
    k = max(1, min(params.genre_clusters, len(shares)))
    labels = KMeans(n_clusters=k, n_init=10, random_state=0).fit_predict(shares.values)
    profile = pd.DataFrame({"venue_id": shares.index, "genre_cluster": labels})
    top = matrix.apply(lambda r: ";".join(r[r > 0].sort_values(ascending=False).index[:3]), axis=1)
    profile["top_genres"] = profile["venue_id"].map(top)
    venues = venues.merge(profile, on="venue_id", how="left")
    venues["genre_cluster"] = venues["genre_cluster"].fillna(-1).astype(int)
    summary = []
    for label in range(k):
        members = shares[labels == label]
        mean = members.mean().sort_values(ascending=False)
        summary.append(
            {
                "genre_cluster": label,
                "venues": len(members),
                "top_genres": ";".join(f"{g} ({s:.0%})" for g, s in mean.head(3).items()),
            }
        )
    return venues, pd.DataFrame(summary)


# Time, competition and utilization -------------------------------------------------------------


def temporal_profile(events: pd.DataFrame, params: Params) -> dict[str, pd.DataFrame]:
    local = events["starts_at_utc"].dt.tz_convert(params.timezone)
    season_of = {m: name for name, months in params.seasons.items() for m in months}
    weekday = local.dt.day_name().value_counts().reindex(WEEKDAYS, fill_value=0)
    month = local.dt.month.value_counts().reindex(range(1, 13), fill_value=0)
    season = local.dt.month.map(season_of).value_counts()
    season = season.reindex(list(params.seasons), fill_value=0)
    hour = local.dt.hour.value_counts().reindex(range(24), fill_value=0)
    return {
        "weekday": weekday.rename_axis("weekday").reset_index(name="event_listings"),
        "month": month.rename_axis("month").reset_index(name="event_listings"),
        "season": season.rename_axis("season").reset_index(name="event_listings"),
        "start_hour": hour.rename_axis("local_start_hour").reset_index(name="event_listings"),
    }


def competition(venues: gpd.GeoDataFrame, events: pd.DataFrame, params: Params):
    """Overlapping listings nearby. Counts listings, not people or lost attendance."""
    if events.empty:
        empty = pd.DataFrame(columns=["event_id", "competing_listings"])
        return empty, pd.DataFrame(columns=["local_date", "h3_cell", "event_listings"])
    pv = _project(venues, params.projected_crs).set_index("venue_id")
    ev = events.copy()
    margin = np.timedelta64(int(params.competition_window_hours * 3600), "s")
    # Listings without an end time are assumed to last 4 hours for overlap checks only.
    assumed_end = ev["starts_at_utc"] + pd.to_timedelta(4, unit="h")
    ev["end"] = ev["ends_at_utc"].where(ev["ends_at_utc"].notna(), assumed_end)
    xy = pv.loc[ev["venue_ref"]].geometry
    ev["x"], ev["y"] = xy.x.values, xy.y.values
    ev = ev.sort_values("starts_at_utc").reset_index(drop=True)
    start = ev["starts_at_utc"].values.astype("datetime64[ns]")
    end = ev["end"].values.astype("datetime64[ns]")
    counts = np.zeros(len(ev), dtype=int)
    for i in range(len(ev)):
        overlap = (start <= end[i] + margin) & (end >= start[i] - margin)
        near = np.hypot(ev["x"].values - ev["x"].values[i], ev["y"].values - ev["y"].values[i])
        mask = overlap & (near <= params.competition_radius_m)
        mask[i] = False
        counts[i] = int(mask.sum())
    out = ev[["event_id", "venue_ref", "name", "starts_at"]].assign(competing_listings=counts)
    local_date = ev["starts_at_utc"].dt.tz_convert(params.timezone).dt.date
    cells = venues.set_index("venue_id")["h3"]
    saturation = (
        pd.DataFrame({"local_date": local_date, "h3_cell": ev["venue_ref"].map(cells).values})
        .value_counts()
        .rename("event_listings")
        .reset_index()
        .sort_values(["event_listings", "local_date"], ascending=[False, True])
    )
    return out, saturation


def utilization(venues: gpd.GeoDataFrame, events: pd.DataFrame, params: Params):
    """Listing-based activity per venue over the observed listing period (not attendance)."""
    venues = venues.copy()
    if events.empty:
        for col in (
            "event_listings",
            "listing_days",
            "first_listing",
            "last_listing",
            "active_months",
            "listing_day_share",
        ):
            venues[col] = 0 if col in {"event_listings", "listing_days", "active_months"} else None
        return venues, None
    local = events.assign(local=events["starts_at_utc"].dt.tz_convert(params.timezone))
    local["day"], local["month"] = (
        local["local"].dt.date,
        local["local"].dt.tz_localize(None).dt.to_period("M"),
    )
    period_days = (local["day"].max() - local["day"].min()).days + 1
    grouped = local.groupby("venue_ref")
    stats = pd.DataFrame(
        {
            "event_listings": grouped.size(),
            "listing_days": grouped["day"].nunique(),
            "first_listing": grouped["day"].min().astype(str),
            "last_listing": grouped["day"].max().astype(str),
            "active_months": grouped["month"].nunique(),
        }
    )
    venues = venues.merge(stats, left_on="venue_id", right_index=True, how="left")
    for col in ("event_listings", "listing_days", "active_months"):
        venues[col] = venues[col].fillna(0).astype(int)
    venues["listing_day_share"] = (venues["listing_days"] / period_days).round(4)
    return venues, {
        "start": str(local["day"].min()),
        "end": str(local["day"].max()),
        "days": period_days,
    }


# Prices -------------------------------------------------------------------------------------


def price_geography(venues: gpd.GeoDataFrame, events: pd.DataFrame) -> pd.DataFrame:
    priced = events.dropna(subset=["price_min"]).merge(
        venues[["venue_id", "parish"]], left_on="venue_ref", right_on="venue_id"
    )
    if priced.empty:
        return pd.DataFrame(columns=["parish", "currency", "priced_listings"])
    return (
        priced.groupby(["parish", "currency"])
        .agg(
            priced_listings=("event_id", "size"),
            median_price_min=("price_min", "median"),
            min_price_min=("price_min", "min"),
            max_price_max=("price_max", "max"),
        )
        .round(2)
        .reset_index()
    )


# Population, roads and catchments ---------------------------------------------------------------


def road_proximity(inputs: Inputs, venues: gpd.GeoDataFrame, params: Params):
    venues = venues.copy()
    if inputs.roads.empty or venues.empty:
        venues["nearest_road_m"], venues["nearest_road_class"] = np.nan, None
        return venues
    crs = params.projected_crs
    roads = _project(inputs.roads, crs)
    tree = STRtree(roads.geometry.values)
    vp = _project(venues, crs).geometry.values
    idx = tree.nearest(vp)
    venues["nearest_road_m"] = np.round(shapely.distance(vp, roads.geometry.values[idx]), 1)
    venues["nearest_road_class"] = roads["highway"].values[idx]
    return venues


def accessibility_and_catchments(inputs: Inputs, venues: gpd.GeoDataFrame, params: Params):
    """Straight-line access from ~1 km population cells to the nearest verified venue."""
    crs = params.projected_crs
    pop = _project(inputs.population, crs)
    venues = venues.copy()
    for radius in params.catchment_radii_km:
        venues[f"population_within_{radius:g}km"] = 0.0
    venues["population_nearest_allocation"] = 0.0
    if venues.empty or pop.empty:
        return venues, pd.DataFrame(), {}
    vp = _project(venues, crs).geometry.values
    tree = STRtree(vp)
    nearest = tree.nearest(pop.geometry.values)
    distance_km = shapely.distance(pop.geometry.values, vp[nearest]) / 1000
    population = pop["population"].to_numpy(dtype=float)
    total = population.sum()
    allocation = np.bincount(nearest, weights=population, minlength=len(vp))
    venues["population_nearest_allocation"] = allocation.round(0)
    for radius in params.catchment_radii_km:
        cells, hits = STRtree(pop.geometry.values).query(
            vp, predicate="dwithin", distance=radius * 1000
        )
        sums = np.bincount(cells, weights=population[hits], minlength=len(vp))
        venues[f"population_within_{radius:g}km"] = sums.round(0)
    national = {
        "population_estimate_total": round(total, 0),
        "population_weighted_mean_distance_km": round(
            float((distance_km * population).sum() / total), 3
        )
        if total
        else None,
    }
    for threshold in params.accessibility_thresholds_km:
        national[f"share_within_{threshold:g}km"] = (
            round(float(population[distance_km <= threshold].sum() / total), 4) if total else None
        )
    cell_parish = gpd.sjoin(
        inputs.population.assign(distance_km=distance_km),
        inputs.parishes[["name", "geometry"]],
        predicate="within",
    )
    rows = []
    for parish, group in cell_parish.groupby("name"):
        weight = group["population"].sum()
        row = {
            "parish": parish,
            "population_estimate": round(weight, 0),
            "population_weighted_mean_distance_km": round(
                float((group["distance_km"] * group["population"]).sum() / weight), 3
            )
            if weight
            else None,
        }
        for threshold in params.accessibility_thresholds_km:
            within = group.loc[group["distance_km"] <= threshold, "population"].sum()
            row[f"share_within_{threshold:g}km"] = (
                round(float(within / weight), 4) if weight else None
            )
        rows.append(row)
    return venues, pd.DataFrame(rows), national


# Orchestration --------------------------------------------------------------------------------


def run_analysis(inputs: Inputs, params: Params) -> Results:
    venues = assign_parish_and_community(inputs, params)
    venues, period = utilization(venues, inputs.events, params)
    venues, h3_cells = h3_aggregation(venues, inputs.events, params)
    venues, clusters = dbscan_clusters(venues, params)
    venues, genre_summary = genre_profiles(venues, inputs.events, params)
    venues = road_proximity(inputs, venues, params)
    venues, access_by_parish, national_access = accessibility_and_catchments(inputs, venues, params)
    competing, saturation = competition(venues, inputs.events, params)
    if len(competing):
        mean_comp = competing.groupby("venue_ref")["competing_listings"].mean().round(2)
        venues["mean_competing_listings"] = venues["venue_id"].map(mean_comp)
    else:
        venues["mean_competing_listings"] = np.nan
    parishes = parish_density(inputs, venues, params)
    kde = kernel_density(inputs, venues, params)
    results = Results(
        venues=venues,
        parishes=parishes,
        h3_cells=h3_cells,
        clusters=clusters,
        temporal=temporal_profile(inputs.events, params),
        competition=competing,
        saturation=saturation,
        genre_clusters=genre_summary,
        price_by_parish=price_geography(venues, inputs.events),
        accessibility=access_by_parish,
        kde=kde,
    )
    results.summary = {
        "venues": len(venues),
        "event_listings": len(inputs.events),
        "listing_period": period,
        "dbscan_clusters": len(clusters),
        "dbscan_noise_venues": int((venues["dbscan_cluster"] == -1).sum()),
        "h3_cells_with_venues": len(h3_cells),
        "genre_clusters": len(genre_summary),
        "kde_peak_venue_density_per_km2": round(kde["peak_venue_density_per_km2"], 4),
        "kde_peak_event_listing_density_per_km2": round(
            kde["peak_event_listing_density_per_km2"], 4
        ),
        "median_nearest_road_m": None
        if venues.empty
        else float(np.nanmedian(venues["nearest_road_m"])),
        "accessibility": national_access,
        "max_competing_listings": int(competing["competing_listings"].max())
        if len(competing)
        else 0,
    }
    return results
