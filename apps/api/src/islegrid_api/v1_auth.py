"""Commercial API key authentication, role-based access control, and rate limiting for `/v1/*`.

Security & privacy rules:
- Raw API keys are hashed with SHA-256 and compared via `hmac.compare_digest`.
- Raw API keys, tokens, and caller payloads are never logged.
- Restricted endpoints (`/v1/gates`, `/v1/analytics/foot-traffic`) require an authorized
  commercial role (`partner`, `enterprise`, or `administrator`) with explicit scope.
"""

import hashlib
import hmac
import json
import math
import time
from collections import defaultdict, deque
from collections.abc import Callable
from typing import Annotated, Literal

from fastapi import Depends, HTTPException, Request, Response, status
from pydantic import BaseModel

from islegrid_api.config import Settings

ClientRole = Literal["public", "developer", "partner", "enterprise", "administrator"]

V1Scope = Literal[
    "catalog:read",
    "venues:read",
    "events:read",
    "analytics:read",
    "mobility:read",
    "gates:read",
]

CLIENT_ROLE_SCOPES: dict[ClientRole, frozenset[V1Scope]] = {
    "public": frozenset({"catalog:read", "venues:read", "analytics:read"}),
    "developer": frozenset({"catalog:read", "venues:read", "events:read", "analytics:read"}),
    "partner": frozenset(
        {
            "catalog:read",
            "venues:read",
            "events:read",
            "analytics:read",
            "mobility:read",
            "gates:read",
        }
    ),
    "enterprise": frozenset(
        {
            "catalog:read",
            "venues:read",
            "events:read",
            "analytics:read",
            "mobility:read",
            "gates:read",
        }
    ),
    "administrator": frozenset(
        {
            "catalog:read",
            "venues:read",
            "events:read",
            "analytics:read",
            "mobility:read",
            "gates:read",
        }
    ),
}


class ApiClientPrincipal(BaseModel):
    client_id: str
    name: str
    role: ClientRole
    scopes: list[V1Scope]
    rate_limit_per_min: int
    authenticated: bool


class ConfiguredApiKey(BaseModel):
    client_id: str
    name: str
    key_sha256: str
    role: ClientRole
    rate_limit_per_min: int = 120


def hash_api_key(raw_key: str) -> str:
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()


def _load_configured_keys(settings: Settings) -> list[ConfiguredApiKey]:
    if settings.api_keys_json and settings.api_keys_json.get_secret_value().strip():
        raw = json.loads(settings.api_keys_json.get_secret_value())
        return [ConfiguredApiKey.model_validate(item) for item in raw]

    # Non-production local/CI development keys only (disabled in production).
    if settings.environment == "production":
        return []

    return [
        ConfiguredApiKey(
            client_id="dev-explorer",
            name="Local Developer Key",
            key_sha256=hash_api_key("islegrid-dev-key"),
            role="developer",
            rate_limit_per_min=120,
        ),
        ConfiguredApiKey(
            client_id="partner-jamaicahub",
            name="Local Partner Key (JamaicaHub)",
            key_sha256=hash_api_key("islegrid-partner-key"),
            role="partner",
            rate_limit_per_min=240,
        ),
    ]


class SlidingWindowRateLimiter:
    """In-memory per-client sliding-window rate limiter (60-second window)."""

    def __init__(self, window_seconds: int = 60) -> None:
        self._window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, bucket_key: str, limit: int) -> tuple[bool, int, int]:
        now = time.monotonic()
        cutoff = now - self._window_seconds
        queue = self._hits[bucket_key]
        while queue and queue[0] <= cutoff:
            queue.popleft()

        if len(queue) >= limit:
            retry_after = max(1, math.ceil(self._window_seconds - (now - queue[0])))
            return False, 0, retry_after

        queue.append(now)
        remaining = max(0, limit - len(queue))
        reset_seconds = max(1, math.ceil(self._window_seconds - (now - queue[0])))
        return True, remaining, reset_seconds


def v1_http_error(
    *,
    status_code: int,
    code: str,
    message: str,
    request_id: str,
    headers: dict[str, str] | None = None,
) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail={
            "error": {
                "code": code,
                "message": message,
                "status": status_code,
                "request_id": request_id,
            }
        },
        headers=headers,
    )


def _extract_raw_api_key(request: Request) -> str | None:
    direct = request.headers.get("x-api-key")
    if direct and direct.strip():
        return direct.strip()
    auth = request.headers.get("authorization", "")
    scheme, _, token = auth.partition(" ")
    if scheme.lower() == "apikey" and token.strip():
        return token.strip()
    return None


def make_v1_dependencies(
    settings: Settings,
) -> tuple[
    Callable[[Request, Response], ApiClientPrincipal],
    Callable[[V1Scope], Callable[[ApiClientPrincipal, Request], ApiClientPrincipal]],
]:
    configured_keys = _load_configured_keys(settings)
    limiter = SlidingWindowRateLimiter(window_seconds=60)

    def resolve_client(request: Request, response: Response) -> ApiClientPrincipal:
        request_id = getattr(request.state, "request_id", "unknown")
        raw_key = _extract_raw_api_key(request)

        if raw_key is None:
            client_host = request.client.host if request.client else "anonymous"
            principal = ApiClientPrincipal(
                client_id=f"public:{client_host}",
                name="Public Anonymous Client",
                role="public",
                scopes=sorted(CLIENT_ROLE_SCOPES["public"]),
                rate_limit_per_min=settings.rate_limit_per_minute,
                authenticated=False,
            )
        else:
            provided_digest = hash_api_key(raw_key)
            matched: ConfiguredApiKey | None = None
            for record in configured_keys:
                if hmac.compare_digest(record.key_sha256, provided_digest):
                    matched = record
                    break
            if matched is None:
                raise v1_http_error(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    code="invalid_api_key",
                    message="Provided API key is invalid or revoked.",
                    request_id=request_id,
                    headers={"WWW-Authenticate": "ApiKey"},
                )
            principal = ApiClientPrincipal(
                client_id=matched.client_id,
                name=matched.name,
                role=matched.role,
                scopes=sorted(CLIENT_ROLE_SCOPES[matched.role]),
                rate_limit_per_min=matched.rate_limit_per_min,
                authenticated=True,
            )

        request.state.client_id = principal.client_id
        request.state.client_role = principal.role

        allowed, remaining, reset_s = limiter.check(
            principal.client_id, principal.rate_limit_per_min
        )
        response.headers["X-RateLimit-Limit"] = str(principal.rate_limit_per_min)
        response.headers["X-RateLimit-Remaining"] = str(remaining)
        response.headers["X-RateLimit-Reset"] = str(reset_s)
        if not allowed:
            raise v1_http_error(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                code="rate_limit_exceeded",
                message="Rate limit exceeded. Retry after the indicated window.",
                request_id=request_id,
                headers={"Retry-After": str(reset_s)},
            )

        return principal

    def require_scope(
        scope: V1Scope,
    ) -> Callable[[ApiClientPrincipal, Request], ApiClientPrincipal]:
        def _checker(
            client: Annotated[ApiClientPrincipal, Depends(resolve_client)],
            request: Request,
        ) -> ApiClientPrincipal:
            request_id = getattr(request.state, "request_id", "unknown")
            if scope not in client.scopes:
                if not client.authenticated:
                    raise v1_http_error(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        code="authentication_required",
                        message=f"An authorized API key with scope '{scope}' is required.",
                        request_id=request_id,
                        headers={"WWW-Authenticate": "ApiKey"},
                    )
                raise v1_http_error(
                    status_code=status.HTTP_403_FORBIDDEN,
                    code="insufficient_scope",
                    message=f"Client role '{client.role}' lacks required scope '{scope}'.",
                    request_id=request_id,
                )
            return client

        return _checker

    return resolve_client, require_scope
