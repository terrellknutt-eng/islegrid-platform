import pandas as pd
import pytest
from islegrid_pipelines.mobility.counts import CountsError, validate


def _row(**kw):
    base = {
        "site_id": "S1",
        "longitude": "-76.79",
        "latitude": "18.01",
        "interval_start": "2027-04-04T10:00:00-05:00",
        "interval_end": "2027-04-04T10:15:00-05:00",
        "measure_type": "pedestrian_count",
        "value": "42",
        "unit": "people",
        "method": "automatic counter, calibrated",
        "coverage": "one counting line",
        "source": "operator export",
        "rights": "licensed to ISLE GRID",
        "uncertainty": "+/-5%",
    }
    return {**base, **kw}


def test_valid_counts_pass_and_small_groups_are_suppressed() -> None:
    out = validate(pd.DataFrame([_row(), _row(site_id="S2", value="3")]))
    assert out.loc[0, "value"] == 42 and not out.loc[0, "suppressed"]
    assert pd.isna(out.loc[1, "value"]) and out.loc[1, "suppressed"]
    assert out.loc[0, "interval_minutes"] == 15


@pytest.mark.parametrize(
    "bad",
    [
        {"measure_type": "attendance_estimate"},
        {"unit": "devices"},
        {"measure_type": "occupancy"},
        {"source": "synthetic generator"},
        {"value": ""},
        {"longitude": "0", "latitude": "0"},
        {"interval_end": "2027-04-04T09:00:00-05:00"},
        {"rights": ""},
    ],
)
def test_invalid_or_unsupported_rows_are_rejected(bad) -> None:
    with pytest.raises(CountsError):
        validate(pd.DataFrame([_row(**bad)]))
