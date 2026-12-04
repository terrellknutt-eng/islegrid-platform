from pathlib import Path
from typing import Literal

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="ISLEGRID_",
        env_file=Path(__file__).resolve().parents[2] / ".env",
        extra="ignore",
    )
    environment: Literal["development", "test", "production"] = "development"
    cors_origins: list[str] = [
        "http://127.0.0.1:3000",
        "http://localhost:3000",
        "http://127.0.0.1:8080",
        "http://localhost:8080",
    ]
    database_url: SecretStr | None = None
    supabase_url: str | None = None
    supabase_secret_key: SecretStr | None = None
    internal_auth_secret: SecretStr = SecretStr("dev-only-change-in-production")
    # Optional JSON array of commercial API key records:
    # [{"client_id":"...","name":"...","key_sha256":"...","role":"developer|partner|enterprise"}]
    api_keys_json: SecretStr | None = None
    rate_limit_per_minute: int = 60
    # Optional single authoritative data directory (overrides default `<repo>/data`).
    data_dir: Path | None = None
    # Simulation router is isolated for local research/tests only; never enabled in production.
    enable_simulation_router: bool = False
