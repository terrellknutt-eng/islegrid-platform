"""Name-similarity and proximity deduplication with explicit human review for ambiguity."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from difflib import SequenceMatcher

import numpy as np
import shapely
from shapely.strtree import STRtree

from .config import DedupeSettings


def normalize_name(name: str | None) -> str:
    if not name:
        return ""
    text = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    text = text.replace("&", " and ").replace("'", "")
    text = re.sub(r"\bst\b\.?", "saint", text)
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def distinctive(name: str | None, generic: frozenset[str]) -> str:
    """Normalized name without generic words ("Bar", "The Sports Lounge" -> "")."""
    return " ".join(sorted(t for t in normalize_name(name).split() if t not in generic))


def name_similarity(left: str | None, right: str | None, generic: frozenset[str]) -> float:
    """0-1 similarity of the distinctive part of two names.

    Generic words (bar, lounge, sports, ...) are ignored so that "Lucky Sports Bar" and
    "Dee Links Sports Bar" are not considered similar. Names made only of generic words carry
    no identity and score 0; callers treat them like unnamed features.
    """
    a, b = distinctive(left, generic), distinctive(right, generic)
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    return SequenceMatcher(None, a, b).ratio()


@dataclass(frozen=True)
class Pair:
    left: str
    right: str
    distance_m: float
    similarity: float
    outcome: str  # "auto" or "review"
    reason: str

    @property
    def key(self) -> str:
        return pair_key(self.left, self.right)


def pair_key(left: str, right: str) -> str:
    return "|".join(sorted((left, right)))


def find_pairs(
    refs: list[str],
    names: list[str | None],
    groups: list[str | None],
    geometries: np.ndarray,
    settings: DedupeSettings,
) -> list[Pair]:
    """Compare features within ``review_distance_m`` (geometries in a metric CRS)."""
    if len(refs) < 2:
        return []
    tree = STRtree(geometries)
    left_idx, right_idx = tree.query(
        geometries, predicate="dwithin", distance=settings.review_distance_m
    )
    pairs = []
    for i, j in zip(left_idx, right_idx, strict=True):
        if i >= j:
            continue
        distance = float(shapely.distance(geometries[i], geometries[j]))
        # Only names with distinctive words can justify a merge; "Bar" alone cannot.
        named = bool(distinctive(names[i], settings.generic_tokens)) and bool(
            distinctive(names[j], settings.generic_tokens)
        )
        same_group = groups[i] is not None and groups[i] == groups[j]
        similarity = name_similarity(names[i], names[j], settings.generic_tokens)
        outcome = reason = None
        if named:
            close = distance <= settings.auto_merge_distance_m
            if similarity >= settings.auto_merge_name_similarity and close and same_group:
                outcome, reason = "auto", "near-identical name, same group, within auto distance"
            elif similarity >= settings.auto_merge_name_similarity and close:
                outcome, reason = "review", "similar name nearby but category groups differ"
            elif similarity >= settings.review_name_similarity:
                outcome, reason = "review", "similar name within review distance"
        elif distance <= settings.unnamed_review_distance_m and (same_group or groups[i] is None):
            outcome, reason = (
                "review",
                "unnamed or generic-named feature very close to another of the same group",
            )
        if outcome:
            pairs.append(
                Pair(refs[i], refs[j], round(distance, 1), round(similarity, 3), outcome, reason)
            )
    return pairs


class UnionFind:
    def __init__(self, items: list[str]):
        self.parent = {item: item for item in items}

    def find(self, item: str) -> str:
        while self.parent[item] != item:
            self.parent[item] = self.parent[self.parent[item]]
            item = self.parent[item]
        return item

    def union(self, left: str, right: str) -> None:
        a, b = self.find(left), self.find(right)
        if a != b:
            self.parent[max(a, b)] = min(a, b)


def cluster(
    refs: list[str], pairs: list[Pair], decisions: dict[str, str]
) -> tuple[dict[str, str], list[Pair]]:
    """Merge auto pairs and human 'same' decisions; never merge across a 'different' decision.

    Returns (ref -> cluster root, review pairs still awaiting a decision).
    """
    union = UnionFind(refs)
    different = [key.split("|") for key, value in decisions.items() if value == "different"]
    different = [(a, b) for a, b in different if a in union.parent and b in union.parent]

    def safe(a: str, b: str) -> bool:
        roots = {union.find(a), union.find(b)}
        return not any(
            {union.find(x), union.find(y)} == roots and len(roots) == 2 for x, y in different
        )

    for key, value in sorted(decisions.items()):
        a, b = key.split("|")
        if value == "same" and a in union.parent and b in union.parent and safe(a, b):
            union.union(a, b)
    pending = []
    for pair in sorted(pairs, key=lambda p: (-p.similarity, p.distance_m, p.key)):
        decision = decisions.get(pair.key)
        if decision is not None:
            continue  # already applied above, or explicitly kept apart
        if pair.outcome == "auto" and safe(pair.left, pair.right):
            union.union(pair.left, pair.right)
        elif pair.outcome == "auto":
            pending.append(
                Pair(
                    pair.left,
                    pair.right,
                    pair.distance_m,
                    pair.similarity,
                    "review",
                    "auto-merge would contradict a 'different' decision",
                )
            )
        else:
            pending.append(pair)
    roots = {ref: union.find(ref) for ref in refs}
    pending = [pair for pair in pending if roots[pair.left] != roots[pair.right]]
    return roots, pending
