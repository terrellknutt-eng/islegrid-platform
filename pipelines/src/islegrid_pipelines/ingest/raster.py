"""Windowed GeoTIFF validation and cleaning; memory stays bounded by the block size."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT
from rasterio.windows import Window

from .catalog import Catalog, Source
from .quality import QualityTracker

WINDOW = 1024


def _windows(width: int, height: int):
    for row in range(0, height, WINDOW):
        for col in range(0, width, WINDOW):
            yield Window(col, row, min(WINDOW, width - col), min(WINDOW, height - row))


def clean_raster(
    path: Path, output: Path, source: Source, catalog: Catalog, tracker: QualityTracker
) -> None:
    """Copy band ``source.raster_band`` to a tiled, compressed EPSG:4326 GeoTIFF.

    Cells that are non-finite or below ``raster_valid_min`` become nodata; values are otherwise
    unchanged. Rasters already in EPSG:4326 keep their exact grid. Other CRSs are only warped when
    the catalog names a resampling method, because resampling count data changes totals.
    """
    with rasterio.open(path) as src:
        if src.crs is None:
            tracker.add("crs_missing")
            raise ValueError(f"{source.key}: raster has no CRS; refusing to assume one")
        if src.transform.b != 0 or src.transform.d != 0:
            raise ValueError(f"{source.key}: rotated rasters are not supported")
        nodata = src.nodatavals[source.raster_band - 1]
        if nodata is None:
            tracker.add("raster_nodata_undefined")
        dtype = np.dtype(src.dtypes[source.raster_band - 1])
        if nodata is None:
            nodata = np.nan if dtype.kind == "f" else np.iinfo(dtype).min
        reader = src
        if src.crs.to_epsg() != 4326:
            if source.raster_resampling is None:
                raise ValueError(
                    f"{source.key}: CRS {src.crs} needs an explicit raster_resampling to warp"
                )
            tracker.metrics["reprojected_from"] = src.crs.to_string()
            reader = WarpedVRT(
                src,
                crs="EPSG:4326",
                resampling=Resampling[source.raster_resampling],
                src_nodata=nodata,
                nodata=nodata,
            )
        profile = {
            "driver": "GTiff",
            "width": reader.width,
            "height": reader.height,
            "count": 1,
            "dtype": dtype.name,
            "crs": "EPSG:4326",
            "transform": reader.transform,
            "nodata": nodata,
            "tiled": True,
            "blockxsize": 512,
            "blockysize": 512,
            "compress": "deflate",
            "predictor": 3 if dtype.kind == "f" else 2,
            "BIGTIFF": "IF_SAFER",
        }
        total, valid, nodata_cells, nonfinite, below = 0.0, 0, 0, 0, 0
        vmin, vmax = np.inf, -np.inf
        with rasterio.open(output, "w", **profile) as dst:
            for window in _windows(reader.width, reader.height):
                data = reader.read(source.raster_band, window=window)
                is_nodata = np.isnan(data) if np.isnan(nodata) else data == nodata
                bad = (
                    ~is_nodata & ~np.isfinite(data)
                    if dtype.kind == "f"
                    else np.zeros_like(is_nodata)
                )
                low = np.zeros_like(is_nodata)
                if source.raster_valid_min is not None:
                    low = ~is_nodata & ~bad & (data < source.raster_valid_min)
                nonfinite += int(bad.sum())
                below += int(low.sum())
                data = np.where(bad | low, nodata, data).astype(dtype, copy=False)
                is_nodata = is_nodata | bad | low
                values = data[~is_nodata].astype(np.float64)
                nodata_cells += int(is_nodata.sum())
                valid += values.size
                if values.size:
                    total += float(values.sum())
                    vmin, vmax = min(vmin, values.min()), max(vmax, values.max())
                dst.write(data, 1, window=window)
            dst.update_tags(
                data_kind=source.data_kind,
                source_key=source.key,
                license=source.license,
                units=source.raster_units or "unknown",
            )
            bounds = dst.bounds
        if reader is not src:
            reader.close()
    tracker.add("raster_nonfinite", nonfinite)
    tracker.add("raster_below_valid_min", below)
    tracker.input_features = (profile["width"]) * (profile["height"])
    tracker.output_features = valid
    min_lon, min_lat, max_lon, max_lat = catalog.bbox
    inside = (
        bounds.left >= min_lon - 1
        and bounds.right <= max_lon + 1
        and bounds.bottom >= min_lat - 1
        and bounds.top <= max_lat + 1
    )
    if not inside:
        tracker.add("outside_country_bbox", sample=str(tuple(bounds)))
    tracker.metrics.update(
        {
            "width": profile["width"],
            "height": profile["height"],
            "pixel_size_deg": abs(profile["transform"].a),
            "nodata_value": None if np.isnan(nodata) else float(nodata),
            "nodata_cells": nodata_cells,
            "valid_cells": valid,
            "valid_min": None if valid == 0 else round(float(vmin), 6),
            "valid_max": None if valid == 0 else round(float(vmax), 6),
            "valid_sum": round(total, 3),
            "units": source.raster_units or "unknown",
            "bounds": [round(v, 6) for v in bounds],
        }
    )
