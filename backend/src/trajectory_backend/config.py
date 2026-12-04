from __future__ import annotations

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "dev"
    database_url: str = "sqlite+aiosqlite:///./trajectory.db"

    session_secret: str = ""
    session_ttl_seconds: int = 60 * 60 * 24 * 7
    allowed_origins: list[str] = []

    storage_node_name_max: int = 255
    storage_max_depth: int = 32
    storage_node_count_max: int = 10_000

    note_title_max_chars: int = 200
    note_max_bytes: int = 1_000_000
    note_links_per_note: int = 200
    note_version_count: int = 20
    note_search_query_max: int = 100
    notes_page_size: int = 50

    @property
    def is_production(self) -> bool:
        return self.app_env.lower() in {"prod", "production"}

    @property
    def session_cookie_name(self) -> str:
        return "__Host-sid" if self.is_production else "sid"

    @property
    def csrf_cookie_name(self) -> str:
        return "__Host-csrf" if self.is_production else "csrf"
