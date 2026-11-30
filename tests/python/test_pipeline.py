import pytest
from islegrid_pipelines.synthetic import make_synthetic_points


def test_synthetic_data_is_reproducible_and_labeled() -> None:
    frame = make_synthetic_points()
    assert frame.equals(make_synthetic_points())
    assert set(frame.data_kind) == {"synthetic"}
    assert frame.crs.to_epsg() == 4326
    assert frame.geometry.is_valid.all()
    assert frame.id.is_unique
    assert frame.source.notna().all()
    assert frame.method.notna().all()


@pytest.mark.parametrize("count", [0, -1, 10_001])
def test_invalid_counts_are_rejected(count: int) -> None:
    with pytest.raises(ValueError):
        make_synthetic_points(count=count)
