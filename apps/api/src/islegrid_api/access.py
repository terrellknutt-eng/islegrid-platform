"""Request-local editorial dataset grants, populated from verified server metadata."""

from contextvars import ContextVar

# None means trusted internal administrator/development session. Empty means no grants.
dataset_scope: ContextVar[frozenset[str] | None] = ContextVar("dataset_scope", default=None)
