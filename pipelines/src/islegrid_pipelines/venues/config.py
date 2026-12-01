"""Validated classification rules and the Caribbean extract/country registry."""

from __future__ import annotations

import re
import tomllib
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from ..ingest.countries import Country, normalize_country

RELEVANCE = ("core", "possible", "context")
ID_PATTERN = re.compile(r"^[a-z0-9][a-z0-9_-]{1,62}$")


class ConfigError(ValueError):
    pass


@dataclass(frozen=True)
class Rule:
    id: str
    match: dict[str, tuple[str, ...]]
    category: str
    group: str
    relevance: str
    include: bool


@dataclass(frozen=True)
class DedupeSettings:
    auto_merge_name_similarity: float
    auto_merge_distance_m: float
    review_name_similarity: float
    review_distance_m: float
    unnamed_review_distance_m: float
    generic_tokens: frozenset[str]


@dataclass(frozen=True)
class Classification:
    version: str
    retain_tags: tuple[str, ...]
    lifecycle_flags: tuple[str, ...]
    dedupe: DedupeSettings
    rules: tuple[Rule, ...]

    @property
    def included(self) -> tuple[Rule, ...]:
        return tuple(rule for rule in self.rules if rule.include)

    def category_group(self, category: str) -> str | None:
        return next((rule.group for rule in self.rules if rule.category == category), None)


@dataclass(frozen=True)
class Extract:
    id: str
    url: str
    area: str
    max_bytes: int
    license: str
    license_url: str
    attribution: str
    landing_page: str


@dataclass(frozen=True)
class LoadApproval:
    status: str
    reviewer: str | None = None
    reviewed_on: date | None = None
    confidence: float | None = None
    rationale: str | None = None


@dataclass(frozen=True)
class CountryEntry:
    country: Country
    extract: str | None
    projected_crs: str | None
    approval: LoadApproval
    note: str | None = None
    # "osm": national relation in the extract; "geoboundaries": gbOpen ADM0 outline (fallback
    # when the extract's relation is incomplete), widened by boundary_buffer_m for coastlines.
    boundary: str = "osm"
    boundary_buffer_m: float = 0.0

    @property
    def slug(self) -> str:
        return re.sub(r"[^a-z0-9]+", "_", self.country.name.lower()).strip("_")


@dataclass(frozen=True)
class Registry:
    path: Path
    extracts: dict[str, Extract]
    countries: tuple[CountryEntry, ...]
    max_verification_age_days: int

    def country(self, value: str) -> CountryEntry:
        wanted = normalize_country(value)
        for entry in self.countries:
            if entry.country == wanted:
                return entry
        raise ConfigError(f"{value!r} is not in the venue registry")

    def sharing(self, extract_id: str) -> tuple[CountryEntry, ...]:
        return tuple(entry for entry in self.countries if entry.extract == extract_id)


def _number(section: dict, name: str, low: float, high: float) -> float:
    value = section.get(name)
    if not isinstance(value, int | float) or not low <= value <= high:
        raise ConfigError(f"dedupe.{name} must be a number in [{low}, {high}]")
    return float(value)


def parse_classification(data: dict) -> Classification:
    rules, seen = [], set()
    for entry in data.get("rules", []):
        rule_id = entry.get("id", "")
        if not ID_PATTERN.match(rule_id) or rule_id in seen:
            raise ConfigError(f"rule id {rule_id!r} is invalid or duplicated")
        seen.add(rule_id)
        match = entry.get("match")
        if not isinstance(match, dict) or not match:
            raise ConfigError(f"rule {rule_id}: match must map OSM keys to value lists")
        normalized = {}
        for key, values in match.items():
            if (
                not isinstance(values, list)
                or not values
                or not all(isinstance(v, str) and v for v in values)
            ):
                raise ConfigError(f"rule {rule_id}: {key} needs a non-empty list of values")
            normalized[key] = tuple(values)
        relevance = entry.get("relevance")
        if relevance not in RELEVANCE:
            raise ConfigError(f"rule {rule_id}: relevance must be one of {RELEVANCE}")
        for field in ("category", "group"):
            if not ID_PATTERN.match(str(entry.get(field, ""))):
                raise ConfigError(f"rule {rule_id}: {field} must be a lowercase identifier")
        include = entry.get("include", relevance != "context")
        rules.append(
            Rule(rule_id, normalized, entry["category"], entry["group"], relevance, bool(include))
        )
    if not any(rule.include for rule in rules):
        raise ConfigError("at least one rule must be included")
    section = data.get("dedupe", {})
    dedupe = DedupeSettings(
        auto_merge_name_similarity=_number(section, "auto_merge_name_similarity", 0.5, 1),
        auto_merge_distance_m=_number(section, "auto_merge_distance_m", 0, 1000),
        review_name_similarity=_number(section, "review_name_similarity", 0, 1),
        review_distance_m=_number(section, "review_distance_m", 0, 5000),
        unnamed_review_distance_m=_number(section, "unnamed_review_distance_m", 0, 1000),
        generic_tokens=frozenset(str(t).lower() for t in section.get("generic_tokens", [])),
    )
    if dedupe.review_name_similarity > dedupe.auto_merge_name_similarity:
        raise ConfigError("review similarity must not exceed auto-merge similarity")
    if dedupe.auto_merge_distance_m > dedupe.review_distance_m:
        raise ConfigError("auto-merge distance must not exceed review distance")
    version = data.get("version")
    if not isinstance(version, str) or not version:
        raise ConfigError("classification version is required")
    retain = tuple(data.get("retain_tags", ()))
    blocked = {"phone", "email", "contact:phone", "contact:email", "contact:mobile", "fax"}
    if blocked & set(retain):
        raise ConfigError("personal contact tags may not be retained")
    return Classification(
        version=version,
        retain_tags=retain,
        lifecycle_flags=tuple(data.get("lifecycle_flags", ())),
        dedupe=dedupe,
        rules=tuple(rules),
    )


def load_classification(path: Path) -> Classification:
    with path.open("rb") as handle:
        return parse_classification(tomllib.load(handle))


def _approval(entry: dict, where: str) -> LoadApproval:
    status = entry.get("status", "pending")
    if status == "pending":
        return LoadApproval("pending")
    if status != "approved":
        raise ConfigError(f"{where}: approval status must be pending or approved")
    confidence = entry.get("confidence")
    if not isinstance(confidence, int | float) or not 0 <= confidence <= 1:
        raise ConfigError(f"{where}: approved loads need a reviewed confidence in [0, 1]")
    for field in ("reviewer", "rationale"):
        if not str(entry.get(field, "")).strip():
            raise ConfigError(f"{where}: approved loads need {field}")
    if not isinstance(entry.get("reviewed_on"), date):
        raise ConfigError(f"{where}: approved loads need reviewed_on")
    return LoadApproval(
        "approved", entry["reviewer"], entry["reviewed_on"], float(confidence), entry["rationale"]
    )


def parse_registry(data: dict, path: Path) -> Registry:
    defaults = data.get("defaults", {})
    extracts = {}
    for entry in data.get("extracts", []):
        extract_id = entry.get("id", "")
        if not ID_PATTERN.match(extract_id) or extract_id in extracts:
            raise ConfigError(f"extract id {extract_id!r} is invalid or duplicated")
        url = entry.get("url", "")
        if not url.startswith("https://"):
            raise ConfigError(f"extract {extract_id}: URL must use https")
        max_bytes = entry.get("max_bytes")
        if not isinstance(max_bytes, int) or not 0 < max_bytes <= 2_000_000_000:
            raise ConfigError(f"extract {extract_id}: max_bytes must be at most 2 GB")
        fields = {
            k: entry.get(k, defaults.get(k))
            for k in ("license", "license_url", "attribution", "landing_page")
        }
        if not all(fields.values()):
            raise ConfigError(f"extract {extract_id}: license and attribution are required")
        area = entry.get("area", "")
        if not ID_PATTERN.match(area):
            raise ConfigError(f"extract {extract_id}: area must be a lowercase identifier")
        extracts[extract_id] = Extract(extract_id, url, area, max_bytes, **fields)
    countries, seen = [], set()
    for entry in data.get("countries", []):
        country = normalize_country(entry.get("iso3"))
        if country in seen:
            raise ConfigError(f"{country.iso3} is listed twice")
        seen.add(country)
        extract = entry.get("extract")
        if extract is not None and extract not in extracts:
            raise ConfigError(f"{country.iso3}: unknown extract {extract!r}")
        if extract is None and not entry.get("note"):
            raise ConfigError(f"{country.iso3}: explain why no extract is configured")
        boundary = entry.get("boundary", "osm")
        if boundary not in {"osm", "geoboundaries"}:
            raise ConfigError(f"{country.iso3}: boundary must be 'osm' or 'geoboundaries'")
        buffer = entry.get("boundary_buffer_m", 0)
        if not isinstance(buffer, int | float) or not 0 <= buffer <= 2000:
            raise ConfigError(f"{country.iso3}: boundary_buffer_m must be between 0 and 2000")
        countries.append(
            CountryEntry(
                country=country,
                extract=extract,
                projected_crs=entry.get("projected_crs"),
                approval=_approval(entry.get("load_approval", {}), country.iso3),
                note=entry.get("note"),
                boundary=boundary,
                boundary_buffer_m=float(buffer),
            )
        )
    age = defaults.get("max_verification_age_days", 365)
    if not isinstance(age, int) or not 1 <= age <= 3650:
        raise ConfigError("max_verification_age_days must be between 1 and 3650")
    return Registry(path, extracts, tuple(countries), age)


def load_registry(path: Path) -> Registry:
    with path.open("rb") as handle:
        return parse_registry(tomllib.load(handle), path)
