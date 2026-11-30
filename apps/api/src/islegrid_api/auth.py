"""Server-enforced authentication and role-based access control for internal endpoints.

Security is never delegated to hidden frontend controls: every `/internal/*` route
validates a signed bearer token and checks the caller's role against an explicit
server-side permission matrix.
"""

import base64
import hashlib
import hmac
import json
import time
from collections.abc import Callable
from typing import Annotated, Literal

from fastapi import Depends, HTTPException, Request, status
from pydantic import BaseModel

from islegrid_api.config import Settings

InternalRole = Literal["administrator", "data_editor", "reviewer"]

Permission = Literal[
    "venues:read",
    "venues:write",
    "uploads:create",
    "candidates:review",
    "datasets:read",
    "datasets:manage",
    "quality:read",
    "versions:publish",
]

ROLE_PERMISSIONS: dict[InternalRole, frozenset[Permission]] = {
    "administrator": frozenset(
        {
            "venues:read",
            "venues:write",
            "uploads:create",
            "candidates:review",
            "datasets:read",
            "datasets:manage",
            "quality:read",
            "versions:publish",
        }
    ),
    "data_editor": frozenset(
        {
            "venues:read",
            "venues:write",
            "uploads:create",
            "datasets:read",
            "quality:read",
        }
    ),
    "reviewer": frozenset(
        {
            "venues:read",
            "candidates:review",
            "datasets:read",
            "quality:read",
        }
    ),
}

TOKEN_TTL_SECONDS = 60 * 60 * 8


class AuthenticatedUser(BaseModel):
    subject: str
    email: str
    name: str
    role: InternalRole
    permissions: list[Permission]


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def issue_signed_token(
    *,
    subject: str,
    email: str,
    name: str,
    role: InternalRole,
    secret: str,
    ttl_seconds: int = TOKEN_TTL_SECONDS,
) -> str:
    """Issue a compact HMAC-SHA256 signed bearer token."""
    header = _b64url_encode(
        json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode()
    )
    payload_dict = {
        "sub": subject,
        "email": email,
        "name": name,
        "role": role,
        "iat": int(time.time()),
        "exp": int(time.time()) + ttl_seconds,
    }
    payload = _b64url_encode(json.dumps(payload_dict, separators=(",", ":")).encode())
    signing_input = f"{header}.{payload}".encode("ascii")
    sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{header}.{payload}.{_b64url_encode(sig)}"


def verify_signed_token(token: str, secret: str) -> AuthenticatedUser:
    """Verify signature, expiry, and role claim of a bearer token."""
    parts = token.split(".")
    if len(parts) != 3:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    header_b64, payload_b64, sig_b64 = parts
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    expected_sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    try:
        provided_sig = _b64url_decode(sig_b64)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token encoding",
            headers={"WWW-Authenticate": "Bearer"},
        ) from None

    if not hmac.compare_digest(expected_sig, provided_sig):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token signature",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token payload",
            headers={"WWW-Authenticate": "Bearer"},
        ) from None

    exp = payload.get("exp")
    if not isinstance(exp, int) or exp < int(time.time()):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token has expired",
            headers={"WWW-Authenticate": "Bearer"},
        )

    role = payload.get("role")
    if role not in ROLE_PERMISSIONS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Token role is not authorized for internal access",
        )

    typed_role: InternalRole = role
    return AuthenticatedUser(
        subject=str(payload.get("sub", "")),
        email=str(payload.get("email", "")),
        name=str(payload.get("name", "")),
        role=typed_role,
        permissions=sorted(ROLE_PERMISSIONS[typed_role]),
    )


def get_auth_secret(settings: Settings) -> str:
    secret = settings.internal_auth_secret.get_secret_value()
    if settings.environment == "production" and secret == "dev-only-change-in-production":
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Internal authentication secret is not configured for production",
        )
    return secret


def make_auth_dependencies(
    settings: Settings,
) -> tuple[
    Callable[[Request], AuthenticatedUser],
    Callable[[Permission], Callable[[AuthenticatedUser], AuthenticatedUser]],
]:
    """Create FastAPI dependencies bound to a Settings instance."""

    def get_current_user(request: Request) -> AuthenticatedUser:
        header = request.headers.get("authorization", "")
        scheme, _, token = header.partition(" ")
        if scheme.lower() != "bearer" or not token.strip():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication required",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return verify_signed_token(token.strip(), get_auth_secret(settings))

    def require_permission(
        permission: Permission,
    ) -> Callable[[AuthenticatedUser], AuthenticatedUser]:
        def _checker(
            user: Annotated[AuthenticatedUser, Depends(get_current_user)],
        ) -> AuthenticatedUser:
            if permission not in ROLE_PERMISSIONS[user.role]:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Role '{user.role}' lacks required permission '{permission}'",
                )
            return user

        return _checker

    return get_current_user, require_permission
