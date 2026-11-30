"""Bounded, streaming acquisition into an immutable, checksummed raw store with a manifest."""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import stat
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urljoin, urlparse

import requests

from . import PIPELINE_VERSION
from .catalog import Catalog, Source

CHUNK_BYTES = 1 << 20
MAX_REDIRECTS = 5
TIMEOUT = (15, 120)  # connect, read (seconds)
USER_AGENT = f"islegrid-pipelines/{PIPELINE_VERSION} (+data acquisition)"
MANIFEST_NAME = "manifest.json"
MANIFEST_SCHEMA = 1


class AcquisitionError(RuntimeError):
    pass


@dataclass(frozen=True)
class Area:
    """Storage scope for an acquisition: one country, or a multi-country region."""

    code: str
    iso2: str | None = None
    iso3: str | None = None


def as_area(scope: Catalog | Area) -> Area:
    if isinstance(scope, Area):
        return scope
    return Area(scope.country.iso2.lower(), scope.country.iso2, scope.country.iso3)


@dataclass(frozen=True)
class Manifest:
    schema_version: int
    source_key: str
    title: str
    country_iso2: str | None
    country_iso3: str | None
    data_kind: str
    format: str
    requested_url: str
    download_url: str
    landing_page: str
    license: str
    license_url: str
    attribution: str
    coverage: str
    reference_period: str
    observed_at: str | None
    limitations: list[str]
    method: str
    sha256: str
    md5: str
    size_bytes: int
    acquired_at: str
    http_last_modified: str | None
    http_etag: str | None
    raw_file: str
    pipeline_version: str
    area: str | None = None

    def write(self, directory: Path) -> Path:
        path = directory / MANIFEST_NAME
        with path.open("x", encoding="utf-8") as handle:
            json.dump(asdict(self), handle, indent=2, sort_keys=True)
            handle.write("\n")
        _read_only(path)
        return path

    @classmethod
    def read(cls, path: Path) -> Manifest:
        data = json.loads(path.read_text(encoding="utf-8"))
        if data.get("schema_version") != MANIFEST_SCHEMA:
            raise AcquisitionError(f"Unsupported manifest schema in {path}")
        return cls(**data)


def raw_root(data_dir: Path, source: Source, scope: Catalog | Area) -> Path:
    # Provenance class is declared in the catalog, never inferred from this directory.
    return data_dir / "raw" / source.data_kind / as_area(scope).code / source.key


def _read_only(path: Path) -> None:
    path.chmod(stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH)


def _session() -> requests.Session:
    session = requests.Session()
    session.headers["User-Agent"] = USER_AGENT
    session.trust_env = True
    return session


def _open_https(session: requests.Session, url: str) -> requests.Response:
    """GET with manual redirects so no hop can downgrade to plain HTTP."""
    current = url
    for _ in range(MAX_REDIRECTS + 1):
        if urlparse(current).scheme != "https":
            raise AcquisitionError(f"Refusing non-HTTPS URL or redirect: {current}")
        response = session.get(current, stream=True, timeout=TIMEOUT, allow_redirects=False)
        if response.is_redirect:
            location = response.headers.get("Location")
            response.close()
            if not location:
                raise AcquisitionError("Redirect without a Location header")
            current = urljoin(current, location)
            continue
        response.raise_for_status()
        return response
    raise AcquisitionError(f"Too many redirects for {url}")


def latest_manifest(data_dir: Path, source: Source, scope: Catalog | Area) -> Manifest | None:
    root = raw_root(data_dir, source, scope)
    manifests = [Manifest.read(path) for path in root.glob(f"*/{MANIFEST_NAME}")]
    return max(manifests, key=lambda manifest: manifest.acquired_at, default=None)


def acquire(
    source: Source,
    scope: Catalog | Area,
    data_dir: Path,
    session: requests.Session | None = None,
    now: datetime | None = None,
    refresh: bool = False,
) -> tuple[Manifest, bool]:
    """Download ``source`` once per unique content. Returns (manifest, newly_stored).

    Without ``refresh``, an existing acquisition of the same pinned URL is reused without
    network access. With ``refresh``, the URL is downloaded again and stored as a new version
    only if its checksum differs.
    """
    if not refresh:
        existing = latest_manifest(data_dir, source, scope)
        if existing is not None and existing.requested_url == source.url:
            return existing, False
    session = session or _session()
    area = as_area(scope)
    root = raw_root(data_dir, source, area)
    root.mkdir(parents=True, exist_ok=True)
    acquired_at = (now or datetime.now(UTC)).astimezone(UTC)
    filename = Path(urlparse(source.url).path).name or f"{source.key}.bin"
    staging = root / f".download-{os.getpid()}-{filename}.part"
    sha256, md5, size = hashlib.sha256(), hashlib.md5(usedforsecurity=False), 0
    try:
        with _open_https(session, source.url) as response, staging.open("xb") as output:
            declared = response.headers.get("Content-Length")
            if declared and int(declared) > source.max_bytes:
                raise AcquisitionError(f"{source.key}: {declared} bytes exceeds max_bytes")
            for chunk in response.iter_content(CHUNK_BYTES):
                size += len(chunk)
                if size > source.max_bytes:
                    raise AcquisitionError(f"{source.key}: download exceeds max_bytes")
                sha256.update(chunk)
                md5.update(chunk)
                output.write(chunk)
            final_url = response.url
            last_modified = response.headers.get("Last-Modified")
            etag = response.headers.get("ETag")
        if size == 0:
            raise AcquisitionError(f"{source.key}: empty download")
        digest, md5_digest = sha256.hexdigest(), md5.hexdigest()
        if source.expected_sha256 and digest != source.expected_sha256:
            raise AcquisitionError(f"{source.key}: SHA-256 mismatch ({digest})")
        if source.expected_md5 and md5_digest != source.expected_md5:
            raise AcquisitionError(f"{source.key}: MD5 mismatch ({md5_digest})")
        version_dir = root / digest[:16]
        existing = version_dir / MANIFEST_NAME
        if existing.exists():
            staging.unlink()
            return Manifest.read(existing), False
        version_dir.mkdir()
        target = version_dir / filename
        shutil.move(staging, target)
        _read_only(target)
        manifest = Manifest(
            schema_version=MANIFEST_SCHEMA,
            source_key=source.key,
            title=source.title,
            country_iso2=area.iso2,
            country_iso3=area.iso3,
            data_kind=source.data_kind,
            format=source.format,
            requested_url=source.url,
            download_url=final_url,
            landing_page=source.landing_page,
            license=source.license,
            license_url=source.license_url,
            attribution=source.attribution,
            coverage=source.coverage,
            reference_period=source.reference_period,
            observed_at=source.observed_at.isoformat() if source.observed_at else None,
            limitations=list(source.limitations),
            method=source.method,
            sha256=digest,
            md5=md5_digest,
            size_bytes=size,
            acquired_at=acquired_at.isoformat(),
            http_last_modified=last_modified,
            http_etag=etag,
            raw_file=filename,
            pipeline_version=PIPELINE_VERSION,
            area=area.code,
        )
        manifest.write(version_dir)
        return manifest, True
    finally:
        staging.unlink(missing_ok=True)


def verify_raw(manifest: Manifest, directory: Path) -> Path:
    """Re-hash the raw copy before processing; raw data must be unchanged."""
    path = directory / manifest.raw_file
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(CHUNK_BYTES), b""):
            digest.update(chunk)
    if digest.hexdigest() != manifest.sha256:
        raise AcquisitionError(f"Raw file changed since acquisition: {path}")
    return path
