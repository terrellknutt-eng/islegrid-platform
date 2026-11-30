import argparse
from pathlib import Path

import geopandas as gpd
import numpy as np


def make_synthetic_points(count: int = 12, seed: int = 42) -> gpd.GeoDataFrame:
    """Invented offshore demonstration points, never observations of people or assets."""
    if count < 1 or count > 10_000:
        raise ValueError("count must be between 1 and 10000")
    rng = np.random.default_rng(seed)
    return gpd.GeoDataFrame(
        {
            "id": [f"synthetic-{i:04d}" for i in range(count)],
            "data_kind": "synthetic",
            "source": "islegrid deterministic demo generator",
            "method": f"uniform random coordinates; seed={seed}",
            "license": "CC0-1.0",
            "value": rng.integers(0, 100, count),
        },
        geometry=gpd.points_from_xy(rng.uniform(-74, -73, count), rng.uniform(16, 17, count)),
        crs="EPSG:4326",
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate clearly labeled synthetic GeoJSON")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--count", type=int, default=12)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    # Refuse accidental overwrite of an existing dataset.
    frame = make_synthetic_points(args.count, args.seed)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("x", encoding="utf-8") as output:
        output.write(frame.to_json(drop_id=True))
    print(f"Wrote {len(frame)} SYNTHETIC points to {args.output}")


if __name__ == "__main__":
    main()
