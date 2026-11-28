"""Application settings, loaded from environment variables (see `.env.example`)."""

from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # --- General ---------------------------------------------------------
    environment: Literal["development", "test", "production"] = "development"
    log_level: str = "INFO"
    api_prefix: str = "/api/v1"
    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost:5173"]
    )

    # --- Database --------------------------------------------------------
    database_url: str = "postgresql+asyncpg://ustozpro:ustozpro@localhost:5432/ustozpro"

    # --- Telegram --------------------------------------------------------
    bot_token: str = ""
    bot_mode: Literal["polling", "webhook", "disabled"] = "polling"
    webhook_base_url: str = ""  # e.g. https://ustozpro.uz
    webhook_secret: str = "change-me"
    webapp_url: str = ""  # public HTTPS URL of the Mini App
    admin_telegram_ids: Annotated[list[int], NoDecode] = Field(default_factory=list)
    # Platform owners: only they see every school and may add teachers in the admin panel.
    owner_telegram_ids: Annotated[list[int], NoDecode] = Field(default_factory=list)
    # Key for encrypting teachers' bot tokens. Empty = derived from JWT_SECRET.
    token_encryption_key: str = ""
    init_data_max_age_seconds: int = 24 * 60 * 60

    # --- Auth ------------------------------------------------------------
    jwt_secret: str = "change-me-in-production"
    jwt_ttl_minutes: int = 60 * 12
    # Allows logging in without Telegram (local development only).
    dev_auth_enabled: bool = False

    # --- Video: Mux signed playback -------------------------------------
    mux_signing_key_id: str = ""
    mux_signing_private_key: str = ""  # base64-encoded PEM, as provided by Mux
    video_token_ttl_seconds: int = 60 * 60

    # --- File storage: DigitalOcean Spaces (S3 compatible) --------------
    s3_endpoint_url: str = ""
    s3_region: str = "fra1"
    s3_bucket: str = ""
    s3_access_key: str = ""
    s3_secret_key: str = ""
    file_url_ttl_seconds: int = 15 * 60

    # --- Learning rules --------------------------------------------------
    lesson_complete_ratio: float = 0.9
    tts_cache_dir: str = "/tmp/ustozpro-tts"  # pronunciation audio cache
    reading_dir: str = "/tmp/ustozpro-reading"  # uploaded reading PDFs (private)
    app_release: str = ""  # set by scripts/deploy.sh; added to Mini App links
    reading_max_mb: int = 40
    timezone: str = "Asia/Tashkent"  # defines when a "day" starts for daily tasks

    # --- Daily speaking task --------------------------------------------
    speaking_prompts_path: Path = (
        Path(__file__).resolve().parents[3] / "content" / "speaking" / "prompts.yaml"
    )
    speaking_daily_attempts: int = 3
    speaking_max_seconds: int = 180

    # --- AI speaking evaluation (tried in order; providers without a key are skipped)
    speaking_ai_providers: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["gemini", "groq"]
    )
    gemini_api_key: str = ""
    # Tried in order; a busy or missing model hands over to the next one.
    gemini_models: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["gemini-flash-latest", "gemini-flash-lite-latest"]
    )
    groq_api_key: str = ""
    # Empty = pick automatically from the models the Groq account can use.
    groq_stt_model: str = ""
    groq_llm_model: str = ""
    ai_timeout_seconds: float = 40  # one HTTP request to an AI provider
    speaking_total_timeout_seconds: float = 120  # the whole check, all providers
    topic_timeout_seconds: float = 20  # generating one daily topic; then the YAML bank is used
    prewarm_topics: bool = True  # create every level's topics in the background

    # --- Billing (USD). Payments are simulated outside production. -------------
    price_setup_usd: int = 250  # one-time: the school, admin panel and onboarding
    price_platform_usd: int = 5  # per month: hosting, updates, support
    price_ai_usd: int = 20  # per month: AI features (speaking feedback)
    trial_days: int = 14  # a new school works for free this long, before any payment
    setup_includes_months: int = 1  # platform months included in the setup fee
    billing_grace_days: int = 5  # after paid_until, before the school is suspended
    billing_remind_days: int = 3  # remind the teacher this many days before it ends
    payments_mode: Literal["mock", "manual"] = "mock"  # mock = test cards; no real money

    @field_validator(
        "cors_origins",
        "admin_telegram_ids",
        "owner_telegram_ids",
        "speaking_ai_providers",
        "gemini_models",
        mode="before",
    )
    @classmethod
    def _split_csv(cls, value: object) -> object:
        if isinstance(value, str):
            value = value.strip()
            if value.startswith("["):
                import json

                return json.loads(value)
            return [item.strip() for item in value.split(",") if item.strip()]
        return value

    @model_validator(mode="after")
    def _check_production_secrets(self) -> "Settings":
        if self.environment == "production":
            if len(self.jwt_secret) < 32 or self.jwt_secret.startswith("change-me"):
                raise ValueError("JWT_SECRET must be a random string of at least 32 characters")
            if self.webhook_secret.startswith("change-me"):
                raise ValueError("WEBHOOK_SECRET must be set in production")
            if self.dev_auth_enabled:
                raise ValueError("DEV_AUTH_ENABLED must be false in production")
        return self

    @property
    def owners(self) -> list[int]:
        return self.owner_telegram_ids

    @property
    def is_production(self) -> bool:
        return self.environment == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
