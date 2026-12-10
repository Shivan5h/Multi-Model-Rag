"""
config.py — settings loader using pydantic-settings.
Reads from environment variables (which can be populated from .env or config.yaml).
The YAML file is read at startup and merged; env vars always override.
"""
from __future__ import annotations

import os
import yaml
from pathlib import Path
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Locate the config.yaml relative to this file: ../config.yaml
_CONFIG_YAML = Path(__file__).parent.parent / "config.yaml"

def _load_yaml_defaults() -> dict:
    """Load defaults from config.yaml if present."""
    if _CONFIG_YAML.exists():
        with open(_CONFIG_YAML, "r") as f:
            return yaml.safe_load(f) or {}
    return {}

_yaml_defaults = _load_yaml_defaults()


DISALLOWED_MEDIA_EXTENSIONS = {
    # Audio formats
    "mp3", "wav", "m4a", "flac", "aac", "ogg", "wma", "aiff", "alac", "opus",
    # Video formats
    "mp4", "mkv", "avi", "mov", "wmv", "flv", "webm", "m4v", "3gp", "ts", "mpg", "mpeg",
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(Path(__file__).parent.parent.parent / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Core RAG URL — primary config knob
    rag_base_url: str = _yaml_defaults.get("rag_base_url", "https://replace-me.ngrok-free.app")

    # Request handling
    request_timeout: float = float(_yaml_defaults.get("request_timeout", 60))
    max_retries: int = int(_yaml_defaults.get("max_retries", 2))
    max_file_size_mb: int = int(_yaml_defaults.get("max_file_size_mb", 50))

    # Server
    backend_port: int = int(_yaml_defaults.get("backend_port", 8000))
    log_level: str = _yaml_defaults.get("log_level", "INFO")

    # Derived
    @property
    def max_file_size_bytes(self) -> int:
        return self.max_file_size_mb * 1024 * 1024

    @property
    def disallowed_extensions(self) -> set[str]:
        return DISALLOWED_MEDIA_EXTENSIONS

    def is_allowed_file(self, filename: str) -> bool:
        ext = Path(filename).suffix.lstrip(".").lower()
        return ext not in DISALLOWED_MEDIA_EXTENSIONS

    @field_validator("rag_base_url", mode="before")
    @classmethod
    def strip_trailing_slash(cls, v: str) -> str:
        return str(v).rstrip("/")


# Singleton — import this everywhere
settings = Settings()


def update_rag_url(new_url: str) -> None:
    """
    Update the RAG base URL at runtime and persist to config.yaml.
    The settings object is mutated in place so all in-flight imports
    see the new value immediately.
    """
    new_url = new_url.rstrip("/")
    settings.rag_base_url = new_url  # type: ignore[assignment]

    # Persist to YAML
    current: dict = {}
    if _CONFIG_YAML.exists():
        with open(_CONFIG_YAML, "r") as f:
            current = yaml.safe_load(f) or {}
    current["rag_base_url"] = new_url
    with open(_CONFIG_YAML, "w") as f:
        yaml.dump(current, f, default_flow_style=False)
