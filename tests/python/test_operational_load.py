import pandas as pd
import pytest
from islegrid_pipelines.operational_load import Snapshot, _check_loopback


def _snapshot(review: str) -> Snapshot:
    empty = pd.DataFrame()
    return Snapshot(empty, empty, empty, None, {"review": review, "festival": "f", "release": "r"})


def test_dataset_id_is_stable_per_inputs_and_changes_with_them() -> None:
    assert _snapshot("a").dataset_id == _snapshot("a").dataset_id
    assert _snapshot("a").dataset_id != _snapshot("b").dataset_id


def test_only_loopback_databases_are_accepted() -> None:
    _check_loopback("postgresql://u:p@127.0.0.1:54322/postgres")
    with pytest.raises(SystemExit):
        _check_loopback("postgresql://u:p@db.example.com:5432/postgres")
