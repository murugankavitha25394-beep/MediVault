"""Cryptographic helpers: Argon2id password hashing, token hashing, OTP hashing, validation."""
import hashlib
import hmac
import re
import secrets
from typing import Tuple
from argon2 import PasswordHasher, Type
from argon2.exceptions import VerifyMismatchError, VerificationError, InvalidHashError
from config import get_settings

# Strong Argon2id configuration (RFC 9106 balanced parameters)
_ph = PasswordHasher(
    time_cost=3,
    memory_cost=65536,  # 64 MiB
    parallelism=2,
    hash_len=32,
    salt_len=16,
    type=Type.ID,
)

PASSWORD_POLICY_REGEX = re.compile(
    r"^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,128}$"
)
USERNAME_REGEX = re.compile(r"^[a-zA-Z0-9_.-]{3,40}$")


def hash_password(password: str) -> str:
    """Hash a password using Argon2id."""
    return _ph.hash(password)


def verify_password(password: str, stored_hash: str) -> Tuple[bool, bool]:
    """Verify a password against Argon2id (or legacy PBKDF2-SHA256).

    Returns (is_valid, needs_rehash_to_argon2id).
    """
    if not stored_hash or not password:
        return False, False

    if stored_hash.startswith("$argon2id$"):
        try:
            _ph.verify(stored_hash, password)
            return True, _ph.check_needs_rehash(stored_hash)
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            return False, False

    # Backward-compatible verification for existing medivault.db PBKDF2 hashes
    if stored_hash.startswith("pbkdf2_sha256$"):
        try:
            _, salt, digest = stored_hash.split("$", 2)
            actual = hashlib.pbkdf2_hmac(
                "sha256", password.encode("utf-8"), salt.encode("utf-8"), 180000
            ).hex()
            if hmac.compare_digest(actual, digest):
                return True, True  # Transparently upgrade to Argon2id on next login
            return False, False
        except Exception:
            return False, False

    return False, False


def validate_password_strength(password: str) -> Tuple[bool, str]:
    if len(password) < 8:
        return False, "Password must be at least 8 characters long."
    if len(password) > 128:
        return False, "Password must not exceed 128 characters."
    if not re.search(r"[A-Z]", password):
        return False, "Password must include at least one uppercase letter."
    if not re.search(r"[a-z]", password):
        return False, "Password must include at least one lowercase letter."
    if not re.search(r"\d", password):
        return False, "Password must include at least one number."
    if not re.search(r"[^A-Za-z0-9]", password):
        return False, "Password must include at least one special character."
    return True, ""


def generate_token(nbytes: int = 48) -> str:
    return secrets.token_urlsafe(nbytes)


def hash_token(token: str) -> str:
    """SHA-256 hash for storing high-entropy random tokens securely."""
    secret = get_settings().APP_SECRET_KEY.encode("utf-8")
    return hmac.new(secret, token.encode("utf-8"), hashlib.sha256).hexdigest()


def generate_otp() -> str:
    """Cryptographically secure 6-digit numeric OTP."""
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_otp(email: str, otp: str) -> str:
    """HMAC-SHA256 hash bound to email and server secret (never store plain OTP)."""
    secret = get_settings().APP_SECRET_KEY.encode("utf-8")
    msg = f"{email.strip().lower()}:{otp.strip()}".encode("utf-8")
    return hmac.new(secret, msg, hashlib.sha256).hexdigest()


def constant_time_equals(a: str, b: str) -> bool:
    if not a or not b:
        return False
    return hmac.compare_digest(a, b)


def make_username_base(raw: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_.-]+", "", raw.strip().lower())
    if len(cleaned) < 3:
        cleaned = f"user_{secrets.token_hex(3)}"
    return cleaned[:32]
