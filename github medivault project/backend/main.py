"""MediVault Advanced Medical Pharmacy Management System - FastAPI Backend.

Features:
- Argon2id password hashing (with transparent upgrade of legacy PBKDF2 hashes)
- Secure random sessions (only SHA-256 hashes stored in DB)
- HTTP-only cookies + CSRF double-submit protection + Bearer token support
- Email OTP password reset via real SMTP (5-min expiry, attempt limit, cooldown, single-use)
- Real GitHub OAuth with state verification and safe account linking
- Role-based access control (Admin / User) and immediate session revocation on block
- Admin User Management, live Admin Dashboard, full Order Status History & Tracking
- Medicine CRUD, Cart persistence, transactional Order creation & stock deduction
- Dual database layer: MySQL (production) and SQLite (zero-config local fallback)
- Rate limiting, login lockout protection, security headers, and audit logs
"""
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from datetime import timedelta
import json
import logging
import secrets
import time
from typing import Any, Dict, List, Optional
from urllib.parse import urlencode

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse

from config import get_settings
from database import (
    check_db_health,
    get_db,
    init_db,
    is_mysql,
    parse_dt,
    to_db_dt,
    utc_now_dt,
    utc_now_str,
)
from email_service import send_otp_email
from schemas import (
    ALLOWED_ORDER_STATUSES,
    CartIn,
    ForgotPasswordIn,
    GitHubExchangeIn,
    LoginIn,
    MedicineIn,
    MedicinePatchIn,
    OrderCreateIn,
    OrderStatusIn,
    ProfileUpdateIn,
    RegisterIn,
    ResetPasswordIn,
    ChangePasswordIn,
    VerifyOtpIn,
)
from security import (
    constant_time_equals,
    generate_otp,
    generate_token,
    hash_otp,
    hash_password,
    hash_token,
    make_username_base,
    validate_password_strength,
    verify_password,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("medivault.api")

BLOCKED_MESSAGE = "Your Account Has Been Blocked. Please Contact Administrator."
OTP_SENT_MESSAGE = "OTP Sent Successfully to Your Email."
PASSWORD_UPDATED_MESSAGE = "Password Updated Successfully."

# Simple sliding-window in-memory rate limiter (IP -> deque[timestamps])
_rate_buckets: Dict[str, deque] = defaultdict(deque)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    settings = get_settings()
    logger.info(
        "MediVault API started (env=%s, db=%s, smtp=%s, github_oauth=%s)",
        settings.APP_ENV,
        "mysql" if is_mysql() else "sqlite",
        "configured" if settings.smtp_configured else "unconfigured",
        "configured" if settings.github_configured else "unconfigured",
    )
    yield


settings = get_settings()
app = FastAPI(
    title="MediVault Pharmacy Management API",
    version="2.0.0",
    description=(
        "Industry-grade FastAPI backend for MediVault with Argon2id auth, "
        "Email OTP password reset, GitHub OAuth, Admin User Management, "
        "live dashboard metrics, and full order tracking."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=["X-CSRF-Token"],
)


# ---------------------------------------------------------------------------
# Middleware: Security Headers & Rate Limiting
# ---------------------------------------------------------------------------
@app.middleware("http")
async def security_and_rate_limit_middleware(request: Request, call_next):
    path = request.url.path
    # Skip strict rate-limit on health probes and preflight OPTIONS
    if request.method != "OPTIONS" and path not in ("/health", "/api/health"):
        ip = _client_ip(request)
        now_ts = time.monotonic()
        is_sensitive = path.startswith("/auth/forgot-password") or path.startswith("/auth/verify-otp")
        bucket_key = f"{ip}:otp" if is_sensitive else f"{ip}:api"
        bucket = _rate_buckets[bucket_key]
        while bucket and now_ts - bucket[0] > 60.0:
            bucket.popleft()
        limit = 30 if is_sensitive else get_settings().RATE_LIMIT_REQUESTS_PER_MINUTE
        if len(bucket) >= limit:
            return JSONResponse(
                status_code=429,
                content={"detail": "Too many requests. Please slow down and try again shortly."},
            )
        bucket.append(now_ts)

    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=()"
    return response


# ---------------------------------------------------------------------------
# Helper utilities
# ---------------------------------------------------------------------------
def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()[:64]
    return (request.client.host if request.client else "unknown")[:64]


def _user_agent(request: Request) -> str:
    return (request.headers.get("User-Agent") or "")[:500]


def _cookie_names(portal: str):
    p = "admin" if portal == "admin" else "user"
    return f"mv_session_{p}", f"mv_csrf_{p}"


def _detect_portal(request: Request, explicit: Optional[str] = None) -> str:
    if explicit in ("admin", "user"):
        return explicit
    hdr = (request.headers.get("X-MediVault-Portal") or "").strip().lower()
    if hdr in ("admin", "user"):
        return hdr
    origin = (request.headers.get("Origin") or "").lower()
    if "5174" in origin:
        return "admin"
    return "user"


def _set_session_cookies(
    response: Response, portal: str, raw_token: str, csrf_token: str, max_age_seconds: int
):
    s = get_settings()
    sess_cookie, csrf_cookie = _cookie_names(portal)
    response.set_cookie(
        key=sess_cookie,
        value=raw_token,
        max_age=max_age_seconds,
        httponly=True,
        secure=s.COOKIE_SECURE,
        samesite=s.COOKIE_SAMESITE,
        path="/",
    )
    response.set_cookie(
        key=csrf_cookie,
        value=csrf_token,
        max_age=max_age_seconds,
        httponly=False,  # Readable by JS only for double-submit CSRF header
        secure=s.COOKIE_SECURE,
        samesite=s.COOKIE_SAMESITE,
        path="/",
    )
    response.headers["X-CSRF-Token"] = csrf_token


def _clear_session_cookies(response: Response, portal: str):
    s = get_settings()
    sess_cookie, csrf_cookie = _cookie_names(portal)
    response.delete_cookie(key=sess_cookie, path="/", samesite=s.COOKIE_SAMESITE)
    response.delete_cookie(key=csrf_cookie, path="/", samesite=s.COOKIE_SAMESITE)


def public_user(row: Dict[str, Any]) -> Dict[str, Any]:
    """Return safe user profile dict — NEVER includes password_hash or tokens."""
    return {
        "id": row["id"],
        "username": row.get("username") or "",
        "full_name": row.get("full_name") or row.get("name") or "",
        "name": row.get("full_name") or row.get("name") or "",
        "email": row["email"],
        "role": row["role"],
        "status": row.get("status") or "active",
        "phone": row.get("phone") or "",
        "address": row.get("address") or "",
        "avatar_url": row.get("avatar_url") or "",
        "github_linked": bool(row.get("github_id")),
        "last_login": to_db_dt(row.get("last_login")),
        "created_at": to_db_dt(row.get("created_at")),
        "updated_at": to_db_dt(row.get("updated_at")),
    }


def format_medicine(row: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "name": row["name"],
        "category": row["category"],
        "stock": int(row["stock"]),
        "price": float(row["price"]),
        "image": row.get("image") or "/images/tablet.svg",
        "uses": row.get("uses") or "",
        "description": row.get("description") or "",
        "dose_info": row.get("dose_info") or row.get("doseInfo") or "",
        "doseInfo": row.get("dose_info") or row.get("doseInfo") or "",
        "created_at": to_db_dt(row.get("created_at")),
        "updated_at": to_db_dt(row.get("updated_at")),
    }


def format_order(row: Dict[str, Any]) -> Dict[str, Any]:
    try:
        items = json.loads(row.get("items_json") or "[]")
    except Exception:
        items = []
    try:
        history = json.loads(row.get("status_history_json") or "[]")
    except Exception:
        history = []
    created = to_db_dt(row.get("created_at") or row.get("date"))
    return {
        "id": row["id"],
        "user_id": row.get("user_id"),
        "customer_name": row.get("customer_name") or row.get("customer") or "Customer",
        "customer": row.get("customer_name") or row.get("customer") or "Customer",
        "items": items,
        "amount": float(row.get("amount") or 0),
        "total": float(row.get("amount") or 0),
        "status": row.get("status") or "Pending",
        "status_history": history,
        "shipping_address": row.get("shipping_address") or "",
        "created_at": created,
        "updated_at": to_db_dt(row.get("updated_at")),
        "date": created,
    }


def _log_activity(
    db,
    action: str,
    details: str = "",
    user_id: Optional[int] = None,
    actor_id: Optional[int] = None,
    ip_address: str = "",
):
    db.run_write(
        """
        INSERT INTO user_activity_logs (user_id, actor_id, action, details, ip_address, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (user_id, actor_id, action[:100], details[:2000], ip_address[:64], utc_now_str()),
    )


def _log_login_attempt(
    db,
    identifier: str,
    portal: str,
    success: bool,
    user_id: Optional[int] = None,
    failure_reason: str = "",
    ip_address: str = "",
    user_agent: str = "",
):
    db.run_write(
        """
        INSERT INTO login_history
        (user_id, identifier, portal, success, failure_reason, ip_address, user_agent, login_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            user_id,
            identifier[:191],
            portal,
            1 if success else 0,
            failure_reason[:255],
            ip_address[:64],
            user_agent[:500],
            utc_now_str(),
        ),
    )


def _create_session(
    db,
    user_id: int,
    portal: str,
    remember_me: bool,
    request: Request,
    response: Response,
) -> Dict[str, Any]:
    s = get_settings()
    raw_token = generate_token(48)
    csrf_token = generate_token(24)
    duration = (
        timedelta(days=s.REMEMBER_ME_DAYS)
        if remember_me
        else timedelta(hours=s.SESSION_EXPIRE_HOURS)
    )
    now_dt = utc_now_dt()
    expires_dt = now_dt + duration
    db.run_write(
        """
        INSERT INTO sessions
        (token_hash, csrf_token_hash, user_id, portal, remember_me, ip_address, user_agent, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            hash_token(raw_token),
            hash_token(csrf_token),
            user_id,
            portal,
            1 if remember_me else 0,
            _client_ip(request),
            _user_agent(request),
            to_db_dt(now_dt),
            to_db_dt(expires_dt),
        ),
    )
    _set_session_cookies(
        response, portal, raw_token, csrf_token, int(duration.total_seconds())
    )
    return {
        "expires_at": to_db_dt(expires_dt),
        "csrf_token": csrf_token,
        "bearer_token": raw_token,  # Returned ONLY for API/Swagger clients when explicitly requested
    }


def _extract_auth_token(request: Request, authorization: Optional[str]):
    """Return (raw_token, auth_source, portal) where auth_source is 'bearer' or 'cookie'."""
    if authorization and authorization.startswith("Bearer "):
        tok = authorization[7:].strip()
        if tok:
            return tok, "bearer", _detect_portal(request)

    portal = _detect_portal(request)
    sess_cookie, _ = _cookie_names(portal)
    cookie_tok = request.cookies.get(sess_cookie)
    if cookie_tok:
        return cookie_tok, "cookie", portal

    # Fallback: check the other portal cookie only if no X-MediVault-Portal header was sent
    if not request.headers.get("X-MediVault-Portal"):
        alt_portal = "admin" if portal == "user" else "user"
        alt_cookie, _ = _cookie_names(alt_portal)
        alt_tok = request.cookies.get(alt_cookie)
        if alt_tok:
            return alt_tok, "cookie", alt_portal

    return None, None, portal


def get_current_user(
    request: Request,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    raw_token, source, portal = _extract_auth_token(request, authorization)
    if not raw_token:
        raise HTTPException(status_code=401, detail="Authentication required. Please login.")

    tok_hash = hash_token(raw_token)
    with get_db() as db:
        row = db.fetchone(
            """
            SELECT u.*, s.id AS session_id, s.csrf_token_hash, s.portal AS session_portal,
                   s.expires_at AS session_expires_at, s.revoked_at AS session_revoked_at
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = ?
            """,
            (tok_hash,),
        )
    if not row:
        raise HTTPException(status_code=401, detail="Invalid or expired session. Please login again.")
    if row.get("session_revoked_at"):
        raise HTTPException(status_code=401, detail="Your session has been revoked. Please login again.")

    exp_dt = parse_dt(row.get("session_expires_at"))
    if not exp_dt or exp_dt <= parse_dt(utc_now_dt()):
        raise HTTPException(status_code=401, detail="Session expired. Please login again.")

    if row.get("status") == "blocked":
        raise HTTPException(status_code=403, detail=BLOCKED_MESSAGE)

    # CSRF check for cookie-authenticated state-changing requests
    if source == "cookie" and request.method in ("POST", "PUT", "PATCH", "DELETE"):
        csrf_hdr = request.headers.get("X-CSRF-Token") or ""
        expected_hash = row.get("csrf_token_hash") or ""
        if not csrf_hdr or not constant_time_equals(hash_token(csrf_hdr), expected_hash):
            raise HTTPException(status_code=403, detail="CSRF verification failed. Refresh and try again.")

    row["_session_portal"] = row.get("session_portal") or portal
    return row


def require_admin(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Administrator privileges required.")
    return user


# ---------------------------------------------------------------------------
# Health & Info Endpoints
# ---------------------------------------------------------------------------
@app.get("/", tags=["System"])
def root():
    return {
        "service": "MediVault Pharmacy Management API",
        "version": "2.0.0",
        "docs": "/docs",
        "health": "/health",
    }


@app.get("/health", tags=["System"])
@app.get("/api/health", tags=["System"])
def health_check():
    db_ok = check_db_health()
    payload = {
        "status": "ok" if db_ok else "degraded",
        "database": "connected" if db_ok else "disconnected",
        "engine": "mysql" if is_mysql() else "sqlite",
        "smtp_configured": get_settings().smtp_configured,
        "github_oauth_configured": get_settings().github_configured,
        "timestamp": utc_now_str(),
    }
    if not db_ok:
        return JSONResponse(status_code=503, content=payload)
    return payload


# ---------------------------------------------------------------------------
# Authentication Endpoints
# ---------------------------------------------------------------------------
@app.post("/auth/register", status_code=201, tags=["Auth"])
@app.post("/api/auth/register", status_code=201, tags=["Auth"])
def register(data: RegisterIn, request: Request, response: Response):
    s = get_settings()
    if data.confirm_password is not None and data.password != data.confirm_password:
        raise HTTPException(status_code=400, detail="Password and Confirm Password do not match.")

    ok, msg = validate_password_strength(data.password)
    if not ok:
        raise HTTPException(status_code=400, detail=msg)

    portal = "admin" if data.portal == "admin" else "user"
    role = "user"
    if portal == "admin":
        if not s.ADMIN_REGISTRATION_CODE:
            raise HTTPException(
                status_code=403,
                detail="Admin registration is disabled. Contact system administrator.",
            )
        if not data.admin_registration_code or not constant_time_equals(
            data.admin_registration_code.strip(), s.ADMIN_REGISTRATION_CODE
        ):
            raise HTTPException(status_code=403, detail="Invalid Admin authorization code.")
        role = "admin"

    email_norm = data.email.strip().lower()
    username_norm = data.username.strip().lower()
    now = utc_now_str()

    with get_db() as db:
        if db.fetchone("SELECT id FROM users WHERE LOWER(username)=?", (username_norm,)):
            raise HTTPException(status_code=409, detail="Username is already taken. Please choose another.")
        if db.fetchone("SELECT id FROM users WHERE LOWER(email)=?", (email_norm,)):
            raise HTTPException(status_code=409, detail="Email address is already registered.")

        pw_hash = hash_password(data.password)
        info = db.run_write(
            """
            INSERT INTO users
            (username, full_name, email, password_hash, role, status, phone, address, last_login, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)
            """,
            (
                username_norm,
                data.full_name.strip(),
                email_norm,
                pw_hash,
                role,
                data.phone.strip(),
                data.address.strip(),
                now,
                now,
                now,
            ),
        )
        uid = info["lastrowid"]
        _log_login_attempt(db, email_norm, portal, True, uid, "", _client_ip(request), _user_agent(request))
        _log_activity(db, "REGISTER", f"Registered new {role} account via {portal} portal", uid, uid, _client_ip(request))
        sess = _create_session(db, uid, portal, False, request, response)
        user_row = db.fetchone("SELECT * FROM users WHERE id=?", (uid,))

    return {
        "message": "Account created successfully.",
        "user": public_user(user_row),
        "csrf_token": sess["csrf_token"],
        "expires_at": sess["expires_at"],
    }


@app.post("/auth/login", tags=["Auth"])
@app.post("/api/auth/login", tags=["Auth"])
def login(data: LoginIn, request: Request, response: Response):
    s = get_settings()
    portal = "admin" if data.portal == "admin" else "user"
    identifier = data.identifier.strip().lower()
    ip = _client_ip(request)
    ua = _user_agent(request)
    now_dt = utc_now_dt()
    now_str = to_db_dt(now_dt)

    with get_db() as db:
        row = db.fetchone(
            "SELECT * FROM users WHERE LOWER(email)=? OR LOWER(username)=? LIMIT 1",
            (identifier, identifier),
        )
        if not row:
            _log_login_attempt(db, identifier, portal, False, None, "Account not found", ip, ua)
            err = (401, "Invalid username/email or password.")
        else:
            err = None
            # Check temporary brute-force lockout
            locked_until = parse_dt(row.get("locked_until"))
            if locked_until and locked_until > parse_dt(now_dt):
                mins = max(1, int((locked_until - parse_dt(now_dt)).total_seconds() // 60) + 1)
                _log_login_attempt(db, identifier, portal, False, row["id"], "Temporarily locked", ip, ua)
                err = (429, f"Too many failed attempts. Account temporarily locked for {mins} minute(s).")
            else:
                valid, needs_rehash = verify_password(data.password, row.get("password_hash") or "")
                if not valid:
                    attempts = int(row.get("failed_login_attempts") or 0) + 1
                    lock_str = None
                    if attempts >= s.MAX_FAILED_LOGIN_ATTEMPTS:
                        lock_str = to_db_dt(now_dt + timedelta(minutes=s.ACCOUNT_LOCKOUT_MINUTES))
                    db.run_write(
                        "UPDATE users SET failed_login_attempts=?, locked_until=?, updated_at=? WHERE id=?",
                        (attempts, lock_str, now_str, row["id"]),
                    )
                    _log_login_attempt(db, identifier, portal, False, row["id"], "Invalid password", ip, ua)
                    err = (401, "Invalid username/email or password.")
                elif row.get("status") == "blocked":
                    _log_login_attempt(db, identifier, portal, False, row["id"], "Account blocked", ip, ua)
                    err = (403, BLOCKED_MESSAGE)
                elif portal == "admin" and row["role"] != "admin":
                    _log_login_attempt(db, identifier, portal, False, row["id"], "Non-admin attempted admin login", ip, ua)
                    err = (403, "This account does not have Administrator access. Please use the User Portal.")
                elif portal == "user" and row["role"] != "user":
                    _log_login_attempt(db, identifier, portal, False, row["id"], "Admin attempted user login", ip, ua)
                    err = (403, "Administrator accounts must sign in through the separate Admin Portal.")

        if err is None:
            # Upgrade legacy PBKDF2 hash transparently to Argon2id
            new_hash = hash_password(data.password) if needs_rehash else row["password_hash"]
            db.run_write(
                """
                UPDATE users
                SET password_hash=?, failed_login_attempts=0, locked_until=NULL, last_login=?, updated_at=?
                WHERE id=?
                """,
                (new_hash, now_str, now_str, row["id"]),
            )
            _log_login_attempt(db, identifier, portal, True, row["id"], "", ip, ua)
            _log_activity(db, "LOGIN", f"Signed in to {portal} portal", row["id"], row["id"], ip)
            sess = _create_session(db, row["id"], portal, data.remember_me, request, response)
            updated = db.fetchone("SELECT * FROM users WHERE id=?", (row["id"],))

    if err is not None:
        raise HTTPException(status_code=err[0], detail=err[1])

    return {
        "message": "Login successful.",
        "user": public_user(updated),
        "csrf_token": sess["csrf_token"],
        "expires_at": sess["expires_at"],
    }


@app.post("/auth/token", tags=["Auth"])
def swagger_token_login(data: LoginIn, request: Request, response: Response):
    """Convenience endpoint for Swagger/API clients returning a bearer token."""
    result = login(data, request, response)
    # Re-create is unnecessary: read bearer token returned via header if needed, or issue dedicated bearer session
    s = get_settings()
    portal = "admin" if data.portal == "admin" else "user"
    raw_token = generate_token(48)
    now_dt = utc_now_dt()
    expires_dt = now_dt + (
        timedelta(days=s.REMEMBER_ME_DAYS) if data.remember_me else timedelta(hours=s.SESSION_EXPIRE_HOURS)
    )
    with get_db() as db:
        db.run_write(
            """
            INSERT INTO sessions
            (token_hash, csrf_token_hash, user_id, portal, remember_me, ip_address, user_agent, created_at, expires_at)
            VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                hash_token(raw_token),
                result["user"]["id"],
                portal,
                1 if data.remember_me else 0,
                _client_ip(request),
                _user_agent(request),
                to_db_dt(now_dt),
                to_db_dt(expires_dt),
            ),
        )
    return {
        "access_token": raw_token,
        "token_type": "bearer",
        "expires_at": to_db_dt(expires_dt),
        "user": result["user"],
    }


@app.post("/auth/logout", tags=["Auth"])
@app.post("/api/auth/logout", tags=["Auth"])
def logout(
    request: Request,
    response: Response,
    authorization: Optional[str] = Header(default=None),
):
    raw_token, _, portal = _extract_auth_token(request, authorization)
    now = utc_now_str()
    if raw_token:
        with get_db() as db:
            sess = db.fetchone(
                "SELECT id, user_id, portal FROM sessions WHERE token_hash=?",
                (hash_token(raw_token),),
            )
            if sess:
                db.run_write("UPDATE sessions SET revoked_at=? WHERE id=?", (now, sess["id"]))
                _log_activity(
                    db,
                    "LOGOUT",
                    f"Signed out from {sess.get('portal') or portal} portal",
                    sess["user_id"],
                    sess["user_id"],
                    _client_ip(request),
                )
    _clear_session_cookies(response, portal)
    return {"message": "Logged out successfully."}


@app.get("/auth/me", tags=["Auth"])
@app.get("/api/auth/me", tags=["Auth"])
def get_me(user: Dict[str, Any] = Depends(get_current_user)):
    return {"user": public_user(user)}


@app.put("/auth/me", tags=["Auth"])
@app.put("/api/profile", tags=["Auth"])
def update_me(
    data: ProfileUpdateIn,
    request: Request,
    user: Dict[str, Any] = Depends(get_current_user),
):
    now = utc_now_str()
    with get_db() as db:
        db.run_write(
            "UPDATE users SET full_name=?, phone=?, address=?, updated_at=? WHERE id=?",
            (data.full_name.strip(), data.phone.strip(), data.address.strip(), now, user["id"]),
        )
        _log_activity(db, "PROFILE_UPDATED", "Updated profile information", user["id"], user["id"], _client_ip(request))
        row = db.fetchone("SELECT * FROM users WHERE id=?", (user["id"],))
    return {"message": "Profile updated successfully.", "user": public_user(row), "profile": public_user(row)}


@app.post("/auth/change-password", tags=["Auth"])
@app.post("/api/auth/change-password", tags=["Auth"])
def change_password(
    data: ChangePasswordIn,
    request: Request,
    user: Dict[str, Any] = Depends(get_current_user),
):
    if data.confirm_password is not None and data.new_password != data.confirm_password:
        raise HTTPException(status_code=400, detail="New Password and Confirm Password do not match.")

    ok, msg = validate_password_strength(data.new_password)
    if not ok:
        raise HTTPException(status_code=400, detail=msg)

    if data.new_password == data.current_password:
        raise HTTPException(status_code=400, detail="New password must be different from your current password.")

    valid, _ = verify_password(data.current_password, user.get("password_hash") or "")
    if not valid:
        raise HTTPException(status_code=400, detail="Current password is incorrect.")

    now_str = utc_now_str()
    new_hash = hash_password(data.new_password)
    with get_db() as db:
        db.run_write(
            """
            UPDATE users
            SET password_hash=?, failed_login_attempts=0, locked_until=NULL, updated_at=?
            WHERE id=?
            """,
            (new_hash, now_str, user["id"]),
        )
        _log_activity(
            db,
            "PASSWORD_CHANGED",
            "Password changed from Profile settings",
            user["id"],
            user["id"],
            _client_ip(request),
        )
    return {"message": PASSWORD_UPDATED_MESSAGE}


# ---------------------------------------------------------------------------
# Forgot Password — Email OTP Verification
# ---------------------------------------------------------------------------
@app.post("/auth/forgot-password", tags=["Password Reset"])
@app.post("/api/auth/forgot-password", tags=["Password Reset"])
def forgot_password(data: ForgotPasswordIn, request: Request):
    s = get_settings()
    if not s.smtp_configured:
        raise HTTPException(
            status_code=503,
            detail="Email OTP service is not configured yet. Please set SMTP_* variables in backend/.env.",
        )

    email_norm = data.email.strip().lower()
    now_dt = utc_now_dt()
    now_str = to_db_dt(now_dt)

    with get_db() as db:
        user = db.fetchone("SELECT * FROM users WHERE LOWER(email)=?", (email_norm,))
        if not user or user.get("status") == "blocked":
            # Do NOT reveal whether the email address is registered
            return {
                "message": OTP_SENT_MESSAGE,
                "expires_in_seconds": s.OTP_EXPIRE_MINUTES * 60,
                "cooldown_seconds": s.OTP_RESEND_COOLDOWN_SECONDS,
            }

        # Check resend cooldown
        latest = db.fetchone(
            """
            SELECT * FROM password_reset_otps
            WHERE user_id=? AND used_at IS NULL
            ORDER BY id DESC LIMIT 1
            """,
            (user["id"],),
        )
        if latest:
            last_sent = parse_dt(latest.get("last_sent_at"))
            if last_sent:
                elapsed = (parse_dt(now_dt) - last_sent).total_seconds()
                if elapsed < s.OTP_RESEND_COOLDOWN_SECONDS:
                    wait = int(s.OTP_RESEND_COOLDOWN_SECONDS - elapsed)
                    raise HTTPException(
                        status_code=429,
                        detail=f"Please wait {wait} seconds before requesting a new OTP.",
                    )

        # Invalidate previous unused OTPs for this user
        db.run_write(
            "UPDATE password_reset_otps SET used_at=? WHERE user_id=? AND used_at IS NULL",
            (now_str, user["id"]),
        )

        otp_code = generate_otp()
        otp_hashed = hash_otp(email_norm, otp_code)
        expires_str = to_db_dt(now_dt + timedelta(minutes=s.OTP_EXPIRE_MINUTES))
        resend_count = (int(latest["resend_count"]) + 1) if latest else 1

        db.run_write(
            """
            INSERT INTO password_reset_otps
            (user_id, email, otp_hash, attempts, max_attempts, resend_count, last_sent_at, expires_at, created_at)
            VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)
            """,
            (
                user["id"],
                email_norm,
                otp_hashed,
                s.OTP_MAX_ATTEMPTS,
                resend_count,
                now_str,
                expires_str,
                now_str,
            ),
        )
        _log_activity(db, "PASSWORD_RESET_OTP_SENT", "Requested password reset OTP", user["id"], user["id"], _client_ip(request))

    # Send real SMTP email outside the DB transaction
    sent = send_otp_email(email_norm, user.get("full_name") or user["username"], otp_code, s.OTP_EXPIRE_MINUTES)
    if not sent:
        raise HTTPException(
            status_code=502,
            detail="Unable to send verification email right now. Please verify SMTP settings in backend/.env.",
        )

    return {
        "message": OTP_SENT_MESSAGE,
        "expires_in_seconds": s.OTP_EXPIRE_MINUTES * 60,
        "cooldown_seconds": s.OTP_RESEND_COOLDOWN_SECONDS,
    }


@app.post("/auth/verify-otp", tags=["Password Reset"])
@app.post("/api/auth/verify-otp", tags=["Password Reset"])
def verify_otp(data: VerifyOtpIn, request: Request):
    s = get_settings()
    email_norm = data.email.strip().lower()
    now_dt = utc_now_dt()
    now_str = to_db_dt(now_dt)

    with get_db() as db:
        rec = db.fetchone(
            """
            SELECT * FROM password_reset_otps
            WHERE LOWER(email)=? AND used_at IS NULL
            ORDER BY id DESC LIMIT 1
            """,
            (email_norm,),
        )
        err = None
        if not rec:
            err = (400, "Invalid or expired OTP. Please request a new code.")
        elif int(rec["attempts"]) >= int(rec["max_attempts"]):
            db.run_write("UPDATE password_reset_otps SET used_at=? WHERE id=?", (now_str, rec["id"]))
            err = (429, "Maximum OTP verification attempts exceeded. Please request a new OTP.")
        else:
            exp_dt = parse_dt(rec.get("expires_at"))
            if not exp_dt or exp_dt <= parse_dt(now_dt):
                db.run_write("UPDATE password_reset_otps SET used_at=? WHERE id=?", (now_str, rec["id"]))
                err = (400, "OTP has expired. Please request a new code.")
            else:
                provided_hash = hash_otp(email_norm, data.otp)
                if not constant_time_equals(provided_hash, rec["otp_hash"]):
                    new_attempts = int(rec["attempts"]) + 1
                    db.run_write(
                        "UPDATE password_reset_otps SET attempts=? WHERE id=?",
                        (new_attempts, rec["id"]),
                    )
                    remaining = max(0, int(rec["max_attempts"]) - new_attempts)
                    err = (400, f"Invalid OTP code. {remaining} attempt(s) remaining.")
                else:
                    # Issue single-use short-lived reset token (stored hashed)
                    raw_reset_token = generate_token(36)
                    reset_expires = to_db_dt(now_dt + timedelta(minutes=s.RESET_TOKEN_EXPIRE_MINUTES))
                    db.run_write(
                        """
                        UPDATE password_reset_otps
                        SET verified_at=?, reset_token_hash=?, reset_expires_at=?
                        WHERE id=?
                        """,
                        (now_str, hash_token(raw_reset_token), reset_expires, rec["id"]),
                    )
                    _log_activity(db, "PASSWORD_RESET_OTP_VERIFIED", "Verified password reset OTP", rec["user_id"], rec["user_id"], _client_ip(request))

    if err is not None:
        raise HTTPException(status_code=err[0], detail=err[1])

    return {
        "message": "OTP verified successfully.",
        "reset_token": raw_reset_token,
        "expires_in_seconds": s.RESET_TOKEN_EXPIRE_MINUTES * 60,
    }


@app.post("/auth/reset-password", tags=["Password Reset"])
@app.post("/api/auth/reset-password", tags=["Password Reset"])
def reset_password(data: ResetPasswordIn, request: Request):
    if data.confirm_password is not None and data.new_password != data.confirm_password:
        raise HTTPException(status_code=400, detail="New Password and Confirm Password do not match.")

    ok, msg = validate_password_strength(data.new_password)
    if not ok:
        raise HTTPException(status_code=400, detail=msg)

    now_dt = utc_now_dt()
    now_str = to_db_dt(now_dt)
    tok_hash = hash_token(data.reset_token)

    with get_db() as db:
        rec = db.fetchone(
            """
            SELECT * FROM password_reset_otps
            WHERE reset_token_hash=? AND used_at IS NULL AND verified_at IS NOT NULL
            """,
            (tok_hash,),
        )
        err = None
        if not rec:
            err = (400, "Invalid or already used password reset token.")
        else:
            exp_dt = parse_dt(rec.get("reset_expires_at"))
            if not exp_dt or exp_dt <= parse_dt(now_dt):
                db.run_write("UPDATE password_reset_otps SET used_at=? WHERE id=?", (now_str, rec["id"]))
                err = (400, "Password reset token has expired. Please start over.")
            else:
                new_hash = hash_password(data.new_password)
                db.run_write(
                    """
                    UPDATE users
                    SET password_hash=?, failed_login_attempts=0, locked_until=NULL, updated_at=?
                    WHERE id=?
                    """,
                    (new_hash, now_str, rec["user_id"]),
                )
                # Single-use invalidation + revoke all active sessions for security
                db.run_write("UPDATE password_reset_otps SET used_at=? WHERE id=?", (now_str, rec["id"]))
                db.run_write(
                    "UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL",
                    (now_str, rec["user_id"]),
                )
                _log_activity(db, "PASSWORD_RESET_COMPLETED", "Password updated via Email OTP reset", rec["user_id"], rec["user_id"], _client_ip(request))

    if err is not None:
        raise HTTPException(status_code=err[0], detail=err[1])

    return {"message": PASSWORD_UPDATED_MESSAGE}


# ---------------------------------------------------------------------------
# GitHub OAuth Login
# ---------------------------------------------------------------------------
@app.get("/auth/github/status", tags=["GitHub OAuth"])
def github_oauth_status():
    return {"configured": get_settings().github_configured}


@app.get("/auth/github/login", tags=["GitHub OAuth"])
def github_login():
    s = get_settings()
    if not s.github_configured:
        raise HTTPException(
            status_code=503,
            detail="GitHub OAuth is not configured yet. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in backend/.env.",
        )

    raw_state = generate_token(32)
    now_dt = utc_now_dt()
    expires_str = to_db_dt(now_dt + timedelta(minutes=10))
    with get_db() as db:
        db.run_write(
            "INSERT INTO oauth_states (state_hash, portal, created_at, expires_at) VALUES (?, 'user', ?, ?)",
            (hash_token(raw_state), to_db_dt(now_dt), expires_str),
        )

    params = urlencode(
        {
            "client_id": s.GITHUB_CLIENT_ID,
            "redirect_uri": s.GITHUB_CALLBACK_URL,
            "scope": "read:user user:email",
            "state": raw_state,
        }
    )
    return RedirectResponse(url=f"https://github.com/login/oauth/authorize?{params}", status_code=302)


@app.get("/auth/github/callback", tags=["GitHub OAuth"])
async def github_callback(
    request: Request,
    code: Optional[str] = Query(default=None),
    state: Optional[str] = Query(default=None),
    error: Optional[str] = Query(default=None),
):
    s = get_settings()
    user_url = s.USER_FRONTEND_URL.rstrip("/")

    if error or not code or not state:
        return RedirectResponse(
            url=f"{user_url}/login?oauth_error=GitHub+sign-in+was+cancelled+or+denied",
            status_code=302,
        )

    now_dt = utc_now_dt()
    now_str = to_db_dt(now_dt)
    state_hash = hash_token(state)

    with get_db() as db:
        st_rec = db.fetchone(
            "SELECT * FROM oauth_states WHERE state_hash=? AND used_at IS NULL",
            (state_hash,),
        )
        if not st_rec:
            return RedirectResponse(
                url=f"{user_url}/login?oauth_error=Invalid+OAuth+state.+Please+try+again.",
                status_code=302,
            )
        exp = parse_dt(st_rec.get("expires_at"))
        if not exp or exp <= parse_dt(now_dt):
            return RedirectResponse(
                url=f"{user_url}/login?oauth_error=OAuth+session+expired.+Please+try+again.",
                status_code=302,
            )
        db.run_write("UPDATE oauth_states SET used_at=? WHERE state_hash=?", (now_str, state_hash))

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            tok_resp = await client.post(
                "https://github.com/login/oauth/access_token",
                headers={"Accept": "application/json"},
                data={
                    "client_id": s.GITHUB_CLIENT_ID,
                    "client_secret": s.GITHUB_CLIENT_SECRET,
                    "code": code,
                    "redirect_uri": s.GITHUB_CALLBACK_URL,
                },
            )
            tok_data = tok_resp.json()
            gh_token = tok_data.get("access_token")
            if not gh_token:
                raise ValueError("Missing access token")

            gh_headers = {
                "Authorization": f"Bearer {gh_token}",
                "Accept": "application/vnd.github+json",
            }
            user_resp = await client.get("https://api.github.com/user", headers=gh_headers)
            gh_user = user_resp.json()
            gh_id = str(gh_user.get("id") or "")
            if not gh_id:
                raise ValueError("Missing GitHub user ID")

            gh_email = (gh_user.get("email") or "").strip().lower()
            if not gh_email:
                emails_resp = await client.get("https://api.github.com/user/emails", headers=gh_headers)
                if emails_resp.status_code == 200:
                    emails = emails_resp.json()
                    verified = [e for e in emails if e.get("verified")]
                    primary = next((e for e in verified if e.get("primary")), None)
                    chosen = primary or (verified[0] if verified else None)
                    if chosen:
                        gh_email = chosen["email"].strip().lower()
            if not gh_email:
                return RedirectResponse(
                    url=f"{user_url}/login?oauth_error=Could+not+retrieve+a+verified+email+from+GitHub.",
                    status_code=302,
                )
    except Exception as exc:
        logger.error("GitHub OAuth error: %s", type(exc).__name__)
        return RedirectResponse(
            url=f"{user_url}/login?oauth_error=GitHub+authentication+failed.+Please+try+again.",
            status_code=302,
        )

    avatar_url = (gh_user.get("avatar_url") or "")[:500]
    gh_name = (gh_user.get("name") or gh_user.get("login") or "MediVault User").strip()[:120]
    gh_login = make_username_base(gh_user.get("login") or gh_email.split("@")[0])

    with get_db() as db:
        # 1. Match by github_id first
        user = db.fetchone("SELECT * FROM users WHERE github_id=?", (gh_id,))
        if not user:
            # 2. Safe link to existing user account by verified email
            existing = db.fetchone("SELECT * FROM users WHERE LOWER(email)=?", (gh_email,))
            if existing:
                if existing["role"] != "user":
                    return RedirectResponse(
                        url=f"{user_url}/login?oauth_error=Admin+accounts+must+sign+in+via+the+Admin+Portal.",
                        status_code=302,
                    )
                db.run_write(
                    "UPDATE users SET github_id=?, avatar_url=?, updated_at=? WHERE id=?",
                    (gh_id, avatar_url or existing.get("avatar_url") or "", now_str, existing["id"]),
                )
                user = db.fetchone("SELECT * FROM users WHERE id=?", (existing["id"],))
                _log_activity(db, "GITHUB_LINKED", "Linked GitHub account to existing profile", user["id"], user["id"], _client_ip(request))
            else:
                # 3. Create new user with unusable random Argon2id password
                candidate = gh_login
                idx = 1
                while db.fetchone("SELECT id FROM users WHERE LOWER(username)=?", (candidate.lower(),)):
                    candidate = f"{gh_login}{idx}"
                    idx += 1
                random_pw = hash_password(generate_token(32))
                info = db.run_write(
                    """
                    INSERT INTO users
                    (username, full_name, email, password_hash, role, status, github_id, avatar_url, last_login, created_at, updated_at)
                    VALUES (?, ?, ?, ?, 'user', 'active', ?, ?, ?, ?, ?)
                    """,
                    (candidate, gh_name, gh_email, random_pw, gh_id, avatar_url, now_str, now_str, now_str),
                )
                user = db.fetchone("SELECT * FROM users WHERE id=?", (info["lastrowid"],))
                _log_activity(db, "REGISTER_GITHUB", "Created user account via GitHub OAuth", user["id"], user["id"], _client_ip(request))

        if user.get("status") == "blocked":
            _log_login_attempt(db, gh_email, "user", False, user["id"], "Account blocked (GitHub)", _client_ip(request), _user_agent(request))
            return RedirectResponse(
                url=f"{user_url}/login?oauth_error=Your+Account+Has+Been+Blocked.+Please+Contact+Administrator.",
                status_code=302,
            )

        db.run_write("UPDATE users SET last_login=?, updated_at=? WHERE id=?", (now_str, now_str, user["id"]))
        _log_login_attempt(db, gh_email, "user", True, user["id"], "", _client_ip(request), _user_agent(request))
        _log_activity(db, "LOGIN_GITHUB", "Signed in via GitHub OAuth", user["id"], user["id"], _client_ip(request))

        # Issue short-lived one-time exchange code (never pass session token in URL!)
        exchange_code = generate_token(32)
        db.run_write(
            """
            INSERT INTO oauth_states (state_hash, portal, exchange_code_hash, user_id, created_at, expires_at)
            VALUES (?, 'user', ?, ?, ?, ?)
            """,
            (
                hash_token(generate_token(24)),
                hash_token(exchange_code),
                user["id"],
                now_str,
                to_db_dt(now_dt + timedelta(minutes=2)),
            ),
        )

    return RedirectResponse(url=f"{user_url}/oauth/callback?code={exchange_code}", status_code=302)


@app.post("/auth/github/exchange", tags=["GitHub OAuth"])
def github_exchange(data: GitHubExchangeIn, request: Request, response: Response):
    now_dt = utc_now_dt()
    now_str = to_db_dt(now_dt)
    code_hash = hash_token(data.code)

    with get_db() as db:
        rec = db.fetchone(
            "SELECT * FROM oauth_states WHERE exchange_code_hash=? AND used_at IS NULL",
            (code_hash,),
        )
        if not rec or not rec.get("user_id"):
            raise HTTPException(status_code=400, detail="Invalid or already used OAuth exchange code.")
        exp = parse_dt(rec.get("expires_at"))
        if not exp or exp <= parse_dt(now_dt):
            raise HTTPException(status_code=400, detail="OAuth exchange code expired. Please sign in again.")

        db.run_write("UPDATE oauth_states SET used_at=? WHERE state_hash=?", (now_str, rec["state_hash"]))
        user = db.fetchone("SELECT * FROM users WHERE id=?", (rec["user_id"],))
        if not user:
            raise HTTPException(status_code=404, detail="User account not found.")
        if user.get("status") == "blocked":
            raise HTTPException(status_code=403, detail=BLOCKED_MESSAGE)

        sess = _create_session(db, user["id"], "user", True, request, response)

    return {
        "message": "GitHub login successful.",
        "user": public_user(user),
        "csrf_token": sess["csrf_token"],
        "expires_at": sess["expires_at"],
    }


# ---------------------------------------------------------------------------
# Medicines API
# ---------------------------------------------------------------------------
@app.get("/medicines", tags=["Medicines"])
@app.get("/api/medicines", tags=["Medicines"])
def list_medicines(
    q: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    user: Dict[str, Any] = Depends(get_current_user),
):
    clauses = []
    params: List[Any] = []
    if q:
        clauses.append("(LOWER(name) LIKE ? OR LOWER(description) LIKE ? OR LOWER(uses) LIKE ?)")
        like = f"%{q.strip().lower()}%"
        params.extend([like, like, like])
    if category and category.lower() != "all":
        clauses.append("category = ?")
        params.append(category.strip())
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with get_db() as db:
        rows = db.fetchall(f"SELECT * FROM medicines {where} ORDER BY id DESC", params)
    return {"medicines": [format_medicine(r) for r in rows]}


@app.get("/medicines/{medicine_id}", tags=["Medicines"])
def get_medicine(medicine_id: int, user: Dict[str, Any] = Depends(get_current_user)):
    with get_db() as db:
        row = db.fetchone("SELECT * FROM medicines WHERE id=?", (medicine_id,))
    if not row:
        raise HTTPException(status_code=404, detail="Medicine not found.")
    return {"medicine": format_medicine(row)}


@app.post("/medicines", status_code=201, tags=["Medicines"])
@app.post("/api/medicines", status_code=201, tags=["Medicines"])
def create_medicine(
    data: MedicineIn,
    request: Request,
    admin: Dict[str, Any] = Depends(require_admin),
):
    now = utc_now_str()
    img_path = data.image.strip() or "/images/tablet.svg"
    with get_db() as db:
        info = db.run_write(
            """
            INSERT INTO medicines
            (name, category, stock, price, image, uses, description, dose_info, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                data.name.strip(),
                data.category.strip(),
                data.stock,
                round(data.price, 2),
                img_path,
                data.uses.strip(),
                data.description.strip(),
                data.dose_info.strip(),
                now,
                now,
            ),
        )
        row = db.fetchone("SELECT * FROM medicines WHERE id=?", (info["lastrowid"],))
        _log_activity(
            db,
            "MEDICINE_CREATED",
            f"Added medicine '{data.name.strip()}' (stock={data.stock})",
            admin["id"],
            admin["id"],
            _client_ip(request),
        )
    return {"message": "Medicine added successfully.", "medicine": format_medicine(row)}


@app.put("/medicines/{medicine_id}", tags=["Medicines"])
@app.put("/api/medicines/{medicine_id}", tags=["Medicines"])
def update_medicine(
    medicine_id: int,
    data: MedicineIn,
    request: Request,
    admin: Dict[str, Any] = Depends(require_admin),
):
    now = utc_now_str()
    with get_db() as db:
        info = db.run_write(
            """
            UPDATE medicines
            SET name=?, category=?, stock=?, price=?, image=?, uses=?, description=?, dose_info=?, updated_at=?
            WHERE id=?
            """,
            (
                data.name.strip(),
                data.category.strip(),
                data.stock,
                round(data.price, 2),
                data.image.strip() or "/images/tablet.svg",
                data.uses.strip(),
                data.description.strip(),
                data.dose_info.strip(),
                now,
                medicine_id,
            ),
        )
        if info["rowcount"] == 0:
            raise HTTPException(status_code=404, detail="Medicine not found.")
        row = db.fetchone("SELECT * FROM medicines WHERE id=?", (medicine_id,))
        _log_activity(
            db,
            "MEDICINE_UPDATED",
            f"Updated medicine #{medicine_id} '{data.name.strip()}' (stock={data.stock})",
            admin["id"],
            admin["id"],
            _client_ip(request),
        )
    return {"message": "Medicine updated successfully.", "medicine": format_medicine(row)}


@app.patch("/medicines/{medicine_id}", tags=["Medicines"])
def patch_medicine(
    medicine_id: int,
    data: MedicinePatchIn,
    request: Request,
    admin: Dict[str, Any] = Depends(require_admin),
):
    updates = data.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="Provide at least one field to update.")
    allowed_fields = {"name", "category", "stock", "price", "image", "uses", "description", "dose_info"}
    clean = {k: v for k, v in updates.items() if k in allowed_fields and v is not None}
    if not clean:
        raise HTTPException(status_code=400, detail="No valid fields provided.")
    clean["updated_at"] = utc_now_str()
    set_clause = ", ".join(f"{k}=?" for k in clean)
    params = list(clean.values()) + [medicine_id]
    with get_db() as db:
        info = db.run_write(f"UPDATE medicines SET {set_clause} WHERE id=?", params)
        if info["rowcount"] == 0:
            raise HTTPException(status_code=404, detail="Medicine not found.")
        row = db.fetchone("SELECT * FROM medicines WHERE id=?", (medicine_id,))
        _log_activity(
            db,
            "MEDICINE_PATCHED",
            f"Updated fields {list(clean.keys())} on medicine #{medicine_id}",
            admin["id"],
            admin["id"],
            _client_ip(request),
        )
    return {"message": "Medicine updated successfully.", "medicine": format_medicine(row)}


@app.delete("/medicines/{medicine_id}", tags=["Medicines"])
@app.delete("/api/medicines/{medicine_id}", tags=["Medicines"])
def delete_medicine(
    medicine_id: int,
    request: Request,
    admin: Dict[str, Any] = Depends(require_admin),
):
    with get_db() as db:
        row = db.fetchone("SELECT name FROM medicines WHERE id=?", (medicine_id,))
        if not row:
            raise HTTPException(status_code=404, detail="Medicine not found.")
        db.run_write("DELETE FROM medicines WHERE id=?", (medicine_id,))
        _log_activity(
            db,
            "MEDICINE_DELETED",
            f"Deleted medicine #{medicine_id} '{row['name']}'",
            admin["id"],
            admin["id"],
            _client_ip(request),
        )
    return {"message": "Medicine deleted successfully."}


# ---------------------------------------------------------------------------
# Cart API
# ---------------------------------------------------------------------------
@app.get("/cart", tags=["Cart"])
@app.get("/api/cart", tags=["Cart"])
def get_cart(user: Dict[str, Any] = Depends(get_current_user)):
    with get_db() as db:
        row = db.fetchone("SELECT items_json FROM carts WHERE user_id=?", (user["id"],))
    return {"cart": json.loads(row["items_json"]) if row else []}


@app.put("/cart", tags=["Cart"])
@app.put("/api/cart", tags=["Cart"])
def save_cart(data: CartIn, user: Dict[str, Any] = Depends(get_current_user)):
    now = utc_now_str()
    payload = json.dumps(data.items)
    with get_db() as db:
        existing = db.fetchone("SELECT user_id FROM carts WHERE user_id=?", (user["id"],))
        if existing:
            db.run_write("UPDATE carts SET items_json=?, updated_at=? WHERE user_id=?", (payload, now, user["id"]))
        else:
            db.run_write(
                "INSERT INTO carts (user_id, items_json, updated_at) VALUES (?, ?, ?)",
                (user["id"], payload, now),
            )
    return {"message": "Cart saved.", "cart": data.items}


@app.delete("/cart", tags=["Cart"])
def clear_cart(user: Dict[str, Any] = Depends(get_current_user)):
    with get_db() as db:
        db.run_write("DELETE FROM carts WHERE user_id=?", (user["id"],))
    return {"message": "Cart cleared.", "cart": []}


# ---------------------------------------------------------------------------
# Orders & Tracking API
# ---------------------------------------------------------------------------
@app.get("/user/orders", tags=["Orders"])
def user_orders(user: Dict[str, Any] = Depends(get_current_user)):
    with get_db() as db:
        rows = db.fetchall(
            "SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC",
            (user["id"],),
        )
    return {"orders": [format_order(r) for r in rows]}


@app.get("/orders", tags=["Orders"])
@app.get("/api/orders", tags=["Orders"])
def list_orders(
    status: Optional[str] = Query(default=None),
    user: Dict[str, Any] = Depends(get_current_user),
):
    with get_db() as db:
        if user["role"] == "admin":
            if status and status != "All":
                rows = db.fetchall(
                    "SELECT * FROM orders WHERE status=? ORDER BY created_at DESC",
                    (status,),
                )
            else:
                rows = db.fetchall("SELECT * FROM orders ORDER BY created_at DESC")
        else:
            rows = db.fetchall(
                "SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC",
                (user["id"],),
            )
    return {"orders": [format_order(r) for r in rows]}


@app.post("/orders", status_code=201, tags=["Orders"])
@app.post("/api/orders", status_code=201, tags=["Orders"])
def create_order(
    data: OrderCreateIn,
    request: Request,
    user: Dict[str, Any] = Depends(get_current_user),
):
    now = utc_now_str()
    initial_status = data.status if user["role"] == "admin" and data.status in ALLOWED_ORDER_STATUSES else "Pending"
    order_id = f"MV{int(time.time() * 1000) % 100000000}"

    with get_db() as db:
        resolved_items = []
        total_amount = 0.0

        for item in data.items:
            mid = item.medicine_id or item.id
            if not mid:
                raise HTTPException(status_code=400, detail="Each order item must specify a medicine_id.")
            med = db.fetchone("SELECT * FROM medicines WHERE id=?", (mid,))
            if not med:
                raise HTTPException(status_code=404, detail=f"Medicine #{mid} not found.")
            if int(med["stock"]) < item.qty:
                raise HTTPException(
                    status_code=400,
                    detail=f"Insufficient stock for {med['name']} (available: {med['stock']}).",
                )
            unit_price = float(item.price) if (user["role"] == "admin" and item.price is not None) else float(med["price"])
            line_total = round(unit_price * item.qty, 2)
            total_amount += line_total
            resolved_items.append(
                {
                    "id": med["id"],
                    "medicine_id": med["id"],
                    "medicineId": med["id"],
                    "name": med["name"],
                    "category": med["category"],
                    "qty": item.qty,
                    "quantity": item.qty,
                    "price": unit_price,
                    "unit_price": unit_price,
                    "line_total": line_total,
                    "image": med.get("image") or "/images/tablet.svg",
                }
            )

        # Deduct stock atomically inside the same transaction
        for it in resolved_items:
            db.run_write(
                "UPDATE medicines SET stock = stock - ?, updated_at=? WHERE id=? AND stock >= ?",
                (it["qty"], now, it["medicine_id"], it["qty"]),
            )

        customer_name = (
            data.customer_name.strip()
            if (user["role"] == "admin" and data.customer_name)
            else user.get("full_name") or user["username"]
        )
        history = [
            {
                "status": initial_status,
                "timestamp": now,
                "note": "Order placed successfully." if initial_status == "Pending" else f"Created with status {initial_status}",
                "updated_by": user["username"],
            }
        ]
        total_amount = round(total_amount, 2)
        db.run_write(
            """
            INSERT INTO orders
            (id, user_id, customer_name, items_json, amount, status, status_history_json, shipping_address, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                order_id,
                user["id"] if user["role"] == "user" else None,
                customer_name,
                json.dumps(resolved_items),
                total_amount,
                initial_status,
                json.dumps(history),
                data.shipping_address.strip() or user.get("address") or "",
                now,
                now,
            ),
        )
        for it in resolved_items:
            db.run_write(
                """
                INSERT INTO order_items
                (order_id, medicine_id, medicine_name, category, quantity, unit_price, line_total)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    order_id,
                    it["medicine_id"],
                    it["name"],
                    it["category"],
                    it["qty"],
                    it["unit_price"],
                    it["line_total"],
                ),
            )

        # Clear user's cart after order creation
        if user["role"] == "user":
            db.run_write("DELETE FROM carts WHERE user_id=?", (user["id"],))

        _log_activity(
            db,
            "ORDER_PLACED",
            f"Order #{order_id} placed ({len(resolved_items)} item(s), total ₹{total_amount:.2f})",
            user["id"],
            user["id"],
            _client_ip(request),
        )
        created_row = db.fetchone("SELECT * FROM orders WHERE id=?", (order_id,))

    return {"message": "Order placed successfully.", "order": format_order(created_row)}


@app.get("/orders/{order_id}/track", tags=["Orders"])
def track_order(order_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    with get_db() as db:
        row = db.fetchone("SELECT * FROM orders WHERE id=?", (order_id,))
    if not row:
        raise HTTPException(status_code=404, detail="Order not found.")
    if user["role"] != "admin" and row.get("user_id") != user["id"]:
        raise HTTPException(status_code=403, detail="You do not have permission to view this order.")
    order = format_order(row)
    return {
        "order": order,
        "allowed_statuses": ALLOWED_ORDER_STATUSES,
        "tracking_history": order["status_history"],
    }


@app.put("/orders/{order_id}/status", tags=["Orders"])
@app.patch("/orders/{order_id}/status", tags=["Orders"])
def update_order_status(
    order_id: str,
    data: OrderStatusIn,
    request: Request,
    admin: Dict[str, Any] = Depends(require_admin),
):
    now = utc_now_str()
    with get_db() as db:
        row = db.fetchone("SELECT * FROM orders WHERE id=?", (order_id,))
        if not row:
            raise HTTPException(status_code=404, detail="Order not found.")

        old_status = row["status"]
        new_status = data.status
        try:
            history = json.loads(row.get("status_history_json") or "[]")
        except Exception:
            history = []

        history.append(
            {
                "status": new_status,
                "timestamp": now,
                "note": data.note.strip() or f"Status updated from {old_status} to {new_status}",
                "updated_by": admin["username"],
            }
        )

        # If transitioning to Cancelled from a non-cancelled state, restore stock atomically
        if new_status == "Cancelled" and old_status != "Cancelled":
            items = json.loads(row.get("items_json") or "[]")
            for it in items:
                mid = it.get("medicine_id") or it.get("id") or it.get("medicineId")
                qty = int(it.get("qty") or it.get("quantity") or 0)
                if mid and qty > 0:
                    db.run_write(
                        "UPDATE medicines SET stock = stock + ?, updated_at=? WHERE id=?",
                        (qty, now, mid),
                    )

        db.run_write(
            "UPDATE orders SET status=?, status_history_json=?, updated_at=? WHERE id=?",
            (new_status, json.dumps(history), now, order_id),
        )
        _log_activity(
            db,
            "ORDER_STATUS_UPDATED",
            f"Order #{order_id}: {old_status} -> {new_status}",
            row.get("user_id"),
            admin["id"],
            _client_ip(request),
        )
        updated = db.fetchone("SELECT * FROM orders WHERE id=?", (order_id,))
    return {"message": f"Order status updated to {new_status}.", "order": format_order(updated)}


@app.delete("/orders/{order_id}", tags=["Orders"])
def delete_order(
    order_id: str,
    request: Request,
    admin: Dict[str, Any] = Depends(require_admin),
):
    with get_db() as db:
        row = db.fetchone("SELECT id, user_id FROM orders WHERE id=?", (order_id,))
        if not row:
            raise HTTPException(status_code=404, detail="Order not found.")
        db.run_write("DELETE FROM orders WHERE id=?", (order_id,))
        _log_activity(
            db,
            "ORDER_DELETED",
            f"Deleted order #{order_id}",
            row.get("user_id"),
            admin["id"],
            _client_ip(request),
        )
    return {"message": "Order deleted successfully."}


# ---------------------------------------------------------------------------
# Admin Dashboard & User Management API
# ---------------------------------------------------------------------------
@app.get("/admin/dashboard", tags=["Admin"])
def admin_dashboard(admin: Dict[str, Any] = Depends(require_admin)):
    with get_db() as db:
        meds = db.fetchall("SELECT id, name, category, stock, price, image FROM medicines")
        orders = db.fetchall("SELECT * FROM orders ORDER BY created_at DESC")
        users = db.fetchall("SELECT id, role, status FROM users WHERE role='user'")

    total_medicines = len(meds)
    available_medicines = sum(1 for m in meds if int(m["stock"]) > 0)
    low_stock_medicines = [m for m in meds if 0 < int(m["stock"]) < 20]
    out_of_stock_medicines = [m for m in meds if int(m["stock"]) == 0]
    total_stock_units = sum(int(m["stock"]) for m in meds)

    status_counts = {s: 0 for s in ALLOWED_ORDER_STATUSES}
    total_revenue = 0.0
    for o in orders:
        st = o["status"]
        if st in status_counts:
            status_counts[st] += 1
        elif st == "Placed":
            status_counts["Pending"] += 1
        elif st == "Delivered":
            status_counts["Completed"] += 1
        if st in ("Completed", "Delivered"):
            total_revenue += float(o["amount"] or 0)

    total_users = len(users)
    active_users = sum(1 for u in users if u["status"] == "active")
    blocked_users = sum(1 for u in users if u["status"] == "blocked")

    return {
        "metrics": {
            "total_medicines": total_medicines,
            "available_medicines": available_medicines,
            "low_stock_medicines": len(low_stock_medicines),
            "out_of_stock_medicines": len(out_of_stock_medicines),
            "total_stock_units": total_stock_units,
            "total_orders": len(orders),
            "pending_orders": status_counts["Pending"],
            "confirmed_orders": status_counts["Confirmed"],
            "processing_orders": status_counts["Processing"],
            "shipped_orders": status_counts["Shipped"],
            "out_for_delivery_orders": status_counts["Out for Delivery"],
            "completed_orders": status_counts["Completed"],
            "cancelled_orders": status_counts["Cancelled"],
            "total_revenue": round(total_revenue, 2),
            "total_registered_users": total_users,
            "active_users": active_users,
            "blocked_users": blocked_users,
        },
        "low_stock_list": [
            {
                "id": m["id"],
                "name": m["name"],
                "category": m["category"],
                "stock": int(m["stock"]),
                "price": float(m["price"]),
                "image": m.get("image") or "/images/tablet.svg",
            }
            for m in low_stock_medicines[:8]
        ],
        "recent_orders": [format_order(o) for o in orders[:8]],
        "order_status_breakdown": status_counts,
        "generated_at": utc_now_str(),
    }


@app.get("/admin/users", tags=["Admin"])
@app.get("/api/admin/users", tags=["Admin"])
def admin_list_users(
    q: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    admin: Dict[str, Any] = Depends(require_admin),
):
    with get_db() as db:
        rows = db.fetchall(
            """
            SELECT u.*,
                   (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) AS order_count,
                   (SELECT COUNT(*) FROM login_history lh WHERE lh.user_id = u.id AND lh.success = 1) AS login_count
            FROM users u
            WHERE u.role = 'user'
            ORDER BY u.created_at DESC
            """
        )

    users_out = []
    for r in rows:
        item = public_user(r)
        item["order_count"] = int(r.get("order_count") or 0)
        item["login_count"] = int(r.get("login_count") or 0)
        users_out.append(item)

    summary = {
        "total_users": len(users_out),
        "active_users": sum(1 for u in users_out if u["status"] == "active"),
        "blocked_users": sum(1 for u in users_out if u["status"] == "blocked"),
    }

    if q:
        ql = q.strip().lower()
        users_out = [
            u
            for u in users_out
            if ql in u["username"].lower() or ql in u["full_name"].lower() or ql in u["email"].lower()
        ]
    if status and status in ("active", "blocked"):
        users_out = [u for u in users_out if u["status"] == status]

    return {"summary": summary, "users": users_out}


@app.put("/admin/users/{user_id}/block", tags=["Admin"])
def admin_block_user(
    user_id: int,
    request: Request,
    admin: Dict[str, Any] = Depends(require_admin),
):
    now = utc_now_str()
    with get_db() as db:
        target = db.fetchone("SELECT * FROM users WHERE id=?", (user_id,))
        if not target:
            raise HTTPException(status_code=404, detail="User not found.")
        if target["role"] == "admin":
            raise HTTPException(status_code=400, detail="Administrator accounts cannot be blocked.")

        db.run_write("UPDATE users SET status='blocked', updated_at=? WHERE id=?", (now, user_id))
        # Immediately revoke ALL active sessions for the blocked user
        revoked = db.run_write(
            "UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL",
            (now, user_id),
        )
        _log_activity(
            db,
            "USER_BLOCKED",
            f"Admin '{admin['username']}' blocked user '{target['username']}' and revoked {revoked['rowcount']} active session(s).",
            user_id,
            admin["id"],
            _client_ip(request),
        )
        updated = db.fetchone("SELECT * FROM users WHERE id=?", (user_id,))

    return {
        "message": f"User {updated['username']} has been blocked and active sessions revoked.",
        "revoked_sessions": revoked["rowcount"],
        "user": public_user(updated),
    }


@app.put("/admin/users/{user_id}/unblock", tags=["Admin"])
def admin_unblock_user(
    user_id: int,
    request: Request,
    admin: Dict[str, Any] = Depends(require_admin),
):
    now = utc_now_str()
    with get_db() as db:
        target = db.fetchone("SELECT * FROM users WHERE id=?", (user_id,))
        if not target:
            raise HTTPException(status_code=404, detail="User not found.")

        db.run_write(
            "UPDATE users SET status='active', failed_login_attempts=0, locked_until=NULL, updated_at=? WHERE id=?",
            (now, user_id),
        )
        _log_activity(
            db,
            "USER_UNBLOCKED",
            f"Admin '{admin['username']}' unblocked user '{target['username']}'.",
            user_id,
            admin["id"],
            _client_ip(request),
        )
        updated = db.fetchone("SELECT * FROM users WHERE id=?", (user_id,))

    return {
        "message": f"User {updated['username']} has been unblocked.",
        "user": public_user(updated),
    }


@app.get("/admin/users/{user_id}/activity", tags=["Admin"])
def admin_user_activity(user_id: int, admin: Dict[str, Any] = Depends(require_admin)):
    with get_db() as db:
        user = db.fetchone("SELECT * FROM users WHERE id=?", (user_id,))
        if not user:
            raise HTTPException(status_code=404, detail="User not found.")

        login_rows = db.fetchall(
            "SELECT * FROM login_history WHERE user_id=? ORDER BY login_at DESC LIMIT 50",
            (user_id,),
        )
        activity_rows = db.fetchall(
            "SELECT * FROM user_activity_logs WHERE user_id=? ORDER BY created_at DESC LIMIT 100",
            (user_id,),
        )
        orders_rows = db.fetchall(
            "SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 50",
            (user_id,),
        )
        active_sessions = db.fetchone(
            "SELECT COUNT(*) AS cnt FROM sessions WHERE user_id=? AND revoked_at IS NULL AND expires_at > ?",
            (user_id, utc_now_str()),
        )

    return {
        "user": public_user(user),
        "active_sessions": int(active_sessions["cnt"]) if active_sessions else 0,
        "login_history": [
            {
                "id": r["id"],
                "identifier": r["identifier"],
                "portal": r["portal"],
                "success": bool(r["success"]),
                "failure_reason": r.get("failure_reason") or "",
                "ip_address": r.get("ip_address") or "",
                "user_agent": r.get("user_agent") or "",
                "login_at": to_db_dt(r.get("login_at")),
            }
            for r in login_rows
        ],
        "activity_logs": [
            {
                "id": r["id"],
                "action": r["action"],
                "details": r.get("details") or "",
                "ip_address": r.get("ip_address") or "",
                "created_at": to_db_dt(r.get("created_at")),
            }
            for r in activity_rows
        ],
        "orders": [format_order(o) for o in orders_rows],
    }
