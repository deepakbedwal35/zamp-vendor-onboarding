from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

_PARENTS = Path(__file__).resolve().parents
# Repo-root .env in local development. In Docker (/app/app/config.py) there is no repo root;
# variables come from compose instead.
ROOT_ENV = _PARENTS[3] / ".env" if len(_PARENTS) > 3 else None


class Settings(BaseSettings):
    """Read from environment variables (and the repo-root .env in local development)."""

    # env_ignore_empty: a blank `GEMINI_TEXT_MODEL=` in .env means "use the default".
    model_config = SettingsConfigDict(env_file=ROOT_ENV, extra="ignore", env_ignore_empty=True)

    ai_provider: Literal["groq", "gemini", "mock"] = "mock"
    ai_fallback_provider: Literal["", "groq", "gemini"] = ""  # "" = no fallback
    groq_api_key: str = ""
    groq_text_model: str = "openai/gpt-oss-120b"
    groq_vision_model: str = ""
    gemini_api_key: str = ""
    gemini_text_model: str = "gemini-3.5-flash-lite"
    ai_internal_token: str = ""
    ai_timeout_seconds: float = 20.0


@lru_cache
def get_settings() -> Settings:
    return Settings()
