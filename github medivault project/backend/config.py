"""Application configuration loaded from environment variables."""
from functools import lru_cache
from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_ENV: str = "development"
    APP_SECRET_KEY: str = "dev-only-change-before-production-medivault-secret-key"
    ADMIN_REGISTRATION_CODE: str = ""

    USER_FRONTEND_URL: str = "http://localhost:5173"
    ADMIN_FRONTEND_URL: str = "http://localhost:5174"
    CORS_ORIGINS: str = (
        "http://localhost:5173,http://127.0.0.1:5173,"
        "http://localhost:5174,http://127.0.0.1:5174"
    )

    # Database
    DB_ENGINE: str = "sqlite"
    MYSQL_HOST: str = "127.0.0.1"
    MYSQL_PORT: int = 3306
    MYSQL_USER: str = "root"
    MYSQL_PASSWORD: str = ""
    MYSQL_DATABASE: str = "medivault"
    SQLITE_DB_PATH: str = "medivault.db"

    # Sessions & cookies
    SESSION_EXPIRE_HOURS: int = 24
    REMEMBER_ME_DAYS: int = 30
    COOKIE_SECURE: bool = False
    COOKIE_SAMESITE: str = "lax"

    # Security limits
    MAX_FAILED_LOGIN_ATTEMPTS: int = 5
    ACCOUNT_LOCKOUT_MINUTES: int = 15
    RATE_LIMIT_REQUESTS_PER_MINUTE: int = 120

    # OTP / password reset
    OTP_EXPIRE_MINUTES: int = 5
    OTP_MAX_ATTEMPTS: int = 5
    OTP_RESEND_COOLDOWN_SECONDS: int = 60
    RESET_TOKEN_EXPIRE_MINUTES: int = 10

    # SMTP
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USE_SSL: bool = False
    SMTP_USE_TLS: bool = True
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = ""
    SMTP_FROM_NAME: str = "MediVault Security"

    # GitHub OAuth
    GITHUB_CLIENT_ID: str = ""
    GITHUB_CLIENT_SECRET: str = ""
    GITHUB_CALLBACK_URL: str = "http://127.0.0.1:8000/auth/github/callback"

    # Initial admin seed
    SEED_DEFAULT_ADMIN: bool = True
    DEFAULT_ADMIN_USERNAME: str = "admin"
    DEFAULT_ADMIN_EMAIL: str = "admin@medivault.com"
    DEFAULT_ADMIN_PASSWORD: str = "Admin@123"
    DEFAULT_ADMIN_NAME: str = "MediVault Admin"

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def sqlite_path(self) -> Path:
        p = Path(self.SQLITE_DB_PATH)
        return p if p.is_absolute() else BASE_DIR / p

    @property
    def smtp_configured(self) -> bool:
        placeholders = {
            "",
            "your_email@gmail.com",
            "your_gmail_app_password",
            "your-email@gmail.com",
            "your-app-password",
        }
        return bool(
            self.SMTP_HOST.strip()
            and self.SMTP_FROM_EMAIL.strip().lower() not in placeholders
            and self.SMTP_USER.strip().lower() not in placeholders
            and self.SMTP_PASSWORD.strip().lower() not in placeholders
        )

    @property
    def github_configured(self) -> bool:
        placeholders = {
            "",
            "your_github_client_id",
            "your_github_client_secret",
        }
        return bool(
            self.GITHUB_CLIENT_ID.strip().lower() not in placeholders
            and self.GITHUB_CLIENT_SECRET.strip().lower() not in placeholders
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
