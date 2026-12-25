"""Database abstraction supporting MySQL (primary) and SQLite (zero-config fallback).

Uses parameterized queries exclusively to prevent SQL injection, manages
transactions safely, and performs non-destructive schema creation/migration
so existing MediVault data is never deleted.
"""
from contextlib import contextmanager
from datetime import datetime, timezone
import json
import logging
import sqlite3
from typing import Any, Dict, Iterable, List, Optional

from config import get_settings
from security import hash_password, make_username_base
from seed_data import DEFAULT_MEDICINES

logger = logging.getLogger("medivault.db")

_mysql_pool = None


def utc_now_dt() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def utc_now_str() -> str:
    return utc_now_dt().strftime("%Y-%m-%d %H:%M:%S")


def to_db_dt(value: Any) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, datetime):
        if value.tzinfo is not None:
            value = value.astimezone(timezone.utc).replace(tzinfo=None)
        return value.strftime("%Y-%m-%d %H:%M:%S")
    s = str(value).strip()
    if not s:
        return None
    return s.replace("T", " ").split(".")[0].rstrip("Z")


def parse_dt(value: Any) -> Optional[datetime]:
    if value is None:
        return None
    if isinstance(value, datetime):
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)
    s = str(value).strip()
    if not s:
        return None
    try:
        iso = s.replace(" ", "T")
        if iso.endswith("Z"):
            iso = iso[:-1] + "+00:00"
        dt = datetime.fromisoformat(iso)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        return None


def is_mysql() -> bool:
    return get_settings().DB_ENGINE.strip().lower() == "mysql"


def _get_mysql_pool():
    global _mysql_pool
    if _mysql_pool is None:
        import mysql.connector.pooling

        s = get_settings()
        _mysql_pool = mysql.connector.pooling.MySQLConnectionPool(
            pool_name="medivault_pool",
            pool_size=8,
            pool_reset_session=True,
            host=s.MYSQL_HOST,
            port=s.MYSQL_PORT,
            user=s.MYSQL_USER,
            password=s.MYSQL_PASSWORD,
            database=s.MYSQL_DATABASE,
            charset="utf8mb4",
            collation="utf8mb4_unicode_ci",
            autocommit=False,
        )
    return _mysql_pool


class DBWrapper:
    """Thin unified wrapper around MySQL or SQLite connection using '?' placeholders."""

    def __init__(self, conn: Any, mysql_mode: bool):
        self.conn = conn
        self.mysql_mode = mysql_mode

    def _sql(self, query: str) -> str:
        if self.mysql_mode:
            return query.replace("?", "%s")
        return query

    def execute(self, query: str, params: Iterable[Any] = ()):
        sql = self._sql(query)
        params_tuple = tuple(params)
        if self.mysql_mode:
            cur = self.conn.cursor(dictionary=True)
            cur.execute(sql, params_tuple)
            return cur
        return self.conn.execute(sql, params_tuple)

    def fetchone(self, query: str, params: Iterable[Any] = ()) -> Optional[Dict[str, Any]]:
        cur = self.execute(query, params)
        row = cur.fetchone()
        if self.mysql_mode:
            cur.close()
        if row is None:
            return None
        return dict(row)

    def fetchall(self, query: str, params: Iterable[Any] = ()) -> List[Dict[str, Any]]:
        cur = self.execute(query, params)
        rows = cur.fetchall()
        if self.mysql_mode:
            cur.close()
        return [dict(r) for r in rows]

    def run_write(self, query: str, params: Iterable[Any] = ()) -> Dict[str, int]:
        cur = self.execute(query, params)
        info = {
            "rowcount": cur.rowcount if cur.rowcount is not None else 0,
            "lastrowid": getattr(cur, "lastrowid", None) or 0,
        }
        if self.mysql_mode:
            cur.close()
        return info


@contextmanager
def get_db():
    """Yield a transactional database wrapper (commits on exit, rolls back on error)."""
    if is_mysql():
        conn = _get_mysql_pool().get_connection()
        wrapper = DBWrapper(conn, mysql_mode=True)
        try:
            yield wrapper
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
    else:
        path = str(get_settings().sqlite_path)
        conn = sqlite3.connect(path, timeout=20.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA journal_mode = WAL")
        wrapper = DBWrapper(conn, mysql_mode=False)
        try:
            yield wrapper
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


def check_db_health() -> bool:
    try:
        with get_db() as db:
            row = db.fetchone("SELECT 1 AS ok")
            return bool(row and row.get("ok") == 1)
    except Exception as exc:
        logger.error("Database health check failed: %s", type(exc).__name__)
        return False


def _ensure_sqlite_column(conn: sqlite3.Connection, table: str, column: str, definition: str):
    existing = {r["name"] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in existing:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def _init_sqlite():
    path = str(get_settings().sqlite_path)
    conn = sqlite3.connect(path, timeout=20.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        # Check whether legacy tables exist and upgrade non-destructively
        tables = {
            r[0]
            for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }

        if "users" not in tables:
            conn.execute(
                """
                CREATE TABLE users (
                  id INTEGER PRIMARY KEY AUTOINCREMENT,
                  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                  full_name TEXT NOT NULL,
                  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                  password_hash TEXT NOT NULL,
                  role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('admin','user')),
                  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','blocked')),
                  phone TEXT NOT NULL DEFAULT '',
                  address TEXT NOT NULL DEFAULT '',
                  github_id TEXT UNIQUE,
                  avatar_url TEXT NOT NULL DEFAULT '',
                  last_login TEXT,
                  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
                  locked_until TEXT,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                )
                """
            )
        else:
            # Additive migration preserving every existing user record!
            cols = {r["name"] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
            _ensure_sqlite_column(conn, "users", "username", "TEXT")
            _ensure_sqlite_column(conn, "users", "full_name", "TEXT NOT NULL DEFAULT ''")
            _ensure_sqlite_column(conn, "users", "password_hash", "TEXT NOT NULL DEFAULT ''")
            _ensure_sqlite_column(conn, "users", "status", "TEXT NOT NULL DEFAULT 'active'")
            _ensure_sqlite_column(conn, "users", "github_id", "TEXT")
            _ensure_sqlite_column(conn, "users", "avatar_url", "TEXT NOT NULL DEFAULT ''")
            _ensure_sqlite_column(conn, "users", "last_login", "TEXT")
            _ensure_sqlite_column(conn, "users", "failed_login_attempts", "INTEGER NOT NULL DEFAULT 0")
            _ensure_sqlite_column(conn, "users", "locked_until", "TEXT")
            _ensure_sqlite_column(conn, "users", "updated_at", "TEXT NOT NULL DEFAULT ''")
            # Backfill legacy columns safely
            now = utc_now_str()
            rows = conn.execute("SELECT * FROM users").fetchall()
            used_usernames = set()
            for row in rows:
                rd = dict(row)
                fname = rd.get("full_name") or rd.get("name") or "MediVault User"
                phash = rd.get("password_hash") or rd.get("password") or ""
                uname = rd.get("username")
                if not uname:
                    base = make_username_base((rd.get("email") or "user").split("@")[0])
                    candidate = base
                    suffix = 1
                    while candidate.lower() in used_usernames:
                        candidate = f"{base}{suffix}"
                        suffix += 1
                    uname = candidate
                used_usernames.add(uname.lower())
                conn.execute(
                    "UPDATE users SET username=?, full_name=?, password_hash=?, updated_at=? WHERE id=?",
                    (uname, fname, phash, rd.get("updated_at") or now, rd["id"]),
                )
            conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username COLLATE NOCASE)")
            conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_github ON users(github_id)")

        # Sessions table: if legacy table lacks token_hash column, recreate cleanly under new schema
        if "sessions" in tables:
            scols = {r["name"] for r in conn.execute("PRAGMA table_info(sessions)").fetchall()}
            if "token_hash" not in scols:
                conn.execute("ALTER TABLE sessions RENAME TO sessions_legacy_backup")
                tables.discard("sessions")

        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS sessions (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              token_hash TEXT NOT NULL UNIQUE,
              csrf_token_hash TEXT,
              user_id INTEGER NOT NULL,
              portal TEXT NOT NULL DEFAULT 'user',
              remember_me INTEGER NOT NULL DEFAULT 0,
              ip_address TEXT NOT NULL DEFAULT '',
              user_agent TEXT NOT NULL DEFAULT '',
              created_at TEXT NOT NULL,
              expires_at TEXT NOT NULL,
              revoked_at TEXT,
              FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS password_reset_otps (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER NOT NULL,
              email TEXT NOT NULL COLLATE NOCASE,
              otp_hash TEXT NOT NULL,
              reset_token_hash TEXT UNIQUE,
              attempts INTEGER NOT NULL DEFAULT 0,
              max_attempts INTEGER NOT NULL DEFAULT 5,
              resend_count INTEGER NOT NULL DEFAULT 1,
              last_sent_at TEXT NOT NULL,
              expires_at TEXT NOT NULL,
              reset_expires_at TEXT,
              verified_at TEXT,
              used_at TEXT,
              created_at TEXT NOT NULL,
              FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS login_history (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER,
              identifier TEXT NOT NULL,
              portal TEXT NOT NULL DEFAULT 'user',
              success INTEGER NOT NULL DEFAULT 0,
              failure_reason TEXT NOT NULL DEFAULT '',
              ip_address TEXT NOT NULL DEFAULT '',
              user_agent TEXT NOT NULL DEFAULT '',
              login_at TEXT NOT NULL,
              FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS medicines (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              name TEXT NOT NULL,
              category TEXT NOT NULL DEFAULT 'Tablet',
              stock INTEGER NOT NULL DEFAULT 0,
              price REAL NOT NULL DEFAULT 0,
              image TEXT NOT NULL DEFAULT '',
              uses TEXT NOT NULL DEFAULT '',
              description TEXT NOT NULL DEFAULT '',
              dose_info TEXT NOT NULL DEFAULT '',
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS carts (
              user_id INTEGER PRIMARY KEY,
              items_json TEXT NOT NULL DEFAULT '[]',
              updated_at TEXT NOT NULL,
              FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS orders (
              id TEXT PRIMARY KEY,
              user_id INTEGER,
              customer_name TEXT NOT NULL,
              items_json TEXT NOT NULL,
              amount REAL NOT NULL DEFAULT 0,
              status TEXT NOT NULL DEFAULT 'Pending',
              status_history_json TEXT NOT NULL DEFAULT '[]',
              shipping_address TEXT NOT NULL DEFAULT '',
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL,
              FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS order_items (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              order_id TEXT NOT NULL,
              medicine_id INTEGER,
              medicine_name TEXT NOT NULL,
              category TEXT NOT NULL DEFAULT 'Tablet',
              quantity INTEGER NOT NULL,
              unit_price REAL NOT NULL,
              line_total REAL NOT NULL,
              FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE,
              FOREIGN KEY(medicine_id) REFERENCES medicines(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS user_activity_logs (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER,
              actor_id INTEGER,
              action TEXT NOT NULL,
              details TEXT NOT NULL DEFAULT '',
              ip_address TEXT NOT NULL DEFAULT '',
              created_at TEXT NOT NULL,
              FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL,
              FOREIGN KEY(actor_id) REFERENCES users(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS oauth_states (
              state_hash TEXT PRIMARY KEY,
              portal TEXT NOT NULL DEFAULT 'user',
              exchange_code_hash TEXT UNIQUE,
              user_id INTEGER,
              created_at TEXT NOT NULL,
              expires_at TEXT NOT NULL,
              used_at TEXT
            );
            """
        )

        # Additive columns on existing medicines & orders tables if upgraded from legacy DB
        _ensure_sqlite_column(conn, "medicines", "dose_info", "TEXT NOT NULL DEFAULT ''")
        _ensure_sqlite_column(conn, "medicines", "updated_at", "TEXT NOT NULL DEFAULT ''")
        mcols = {r["name"] for r in conn.execute("PRAGMA table_info(medicines)").fetchall()}
        if "doseInfo" in mcols:
            conn.execute("UPDATE medicines SET dose_info=doseInfo WHERE dose_info='' AND doseInfo!=''")

        _ensure_sqlite_column(conn, "orders", "customer_name", "TEXT NOT NULL DEFAULT ''")
        _ensure_sqlite_column(conn, "orders", "status_history_json", "TEXT NOT NULL DEFAULT '[]'")
        _ensure_sqlite_column(conn, "orders", "shipping_address", "TEXT NOT NULL DEFAULT ''")
        _ensure_sqlite_column(conn, "orders", "created_at", "TEXT NOT NULL DEFAULT ''")
        _ensure_sqlite_column(conn, "orders", "updated_at", "TEXT NOT NULL DEFAULT ''")
        ocols = {r["name"] for r in conn.execute("PRAGMA table_info(orders)").fetchall()}
        now = utc_now_str()
        if "customer" in ocols:
            conn.execute("UPDATE orders SET customer_name=customer WHERE customer_name=''")
        if "date" in ocols:
            conn.execute("UPDATE orders SET created_at=date, updated_at=date WHERE created_at=''")
        # Ensure every order has a status_history_json
        for orow in conn.execute("SELECT id, status, created_at, status_history_json FROM orders").fetchall():
            if not orow["status_history_json"] or orow["status_history_json"] == "[]":
                hist = json.dumps([
                    {
                        "status": orow["status"] or "Pending",
                        "timestamp": orow["created_at"] or now,
                        "note": "Migrated order status",
                    }
                ])
                conn.execute("UPDATE orders SET status_history_json=? WHERE id=?", (hist, orow["id"]))

        # Indexes
        conn.executescript(
            """
            CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
            CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
            CREATE INDEX IF NOT EXISTS idx_otp_email ON password_reset_otps(email);
            CREATE INDEX IF NOT EXISTS idx_login_user ON login_history(user_id);
            CREATE INDEX IF NOT EXISTS idx_login_time ON login_history(login_at);
            CREATE INDEX IF NOT EXISTS idx_meds_category ON medicines(category);
            CREATE INDEX IF NOT EXISTS idx_meds_stock ON medicines(stock);
            CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
            CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
            CREATE INDEX IF NOT EXISTS idx_oi_order ON order_items(order_id);
            CREATE INDEX IF NOT EXISTS idx_activity_user ON user_activity_logs(user_id);
            """
        )

        conn.commit()
    finally:
        conn.close()


def _init_mysql():
    import mysql.connector
    from pathlib import Path

    s = get_settings()
    # Ensure database exists first
    root_conn = mysql.connector.connect(
        host=s.MYSQL_HOST,
        port=s.MYSQL_PORT,
        user=s.MYSQL_USER,
        password=s.MYSQL_PASSWORD,
        charset="utf8mb4",
    )
    try:
        cur = root_conn.cursor()
        cur.execute(
            f"CREATE DATABASE IF NOT EXISTS `{s.MYSQL_DATABASE}` "
            "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
        )
        root_conn.commit()
        cur.close()
    finally:
        root_conn.close()

    schema_path = Path(__file__).resolve().parent / "schema_mysql.sql"
    schema_sql = schema_path.read_text(encoding="utf-8")
    # Strip CREATE DATABASE / USE statements so custom MYSQL_DATABASE names work seamlessly
    statements = []
    for raw in schema_sql.split(";"):
        stmt = "\n".join(
            line for line in raw.splitlines() if not line.strip().startswith("--")
        ).strip()
        if not stmt:
            continue
        upper = stmt.upper()
        if upper.startswith("CREATE DATABASE") or upper.startswith("USE "):
            continue
        statements.append(stmt)

    with get_db() as db:
        cur = db.conn.cursor()
        for stmt in statements:
            cur.execute(stmt)
        cur.close()


def _seed_initial_records():
    s = get_settings()
    now = utc_now_str()
    with get_db() as db:
        if s.SEED_DEFAULT_ADMIN:
            existing_admin = db.fetchone("SELECT id FROM users WHERE role='admin' LIMIT 1")
            if not existing_admin:
                db.run_write(
                    """
                    INSERT INTO users
                    (username, full_name, email, password_hash, role, status, phone, address, created_at, updated_at)
                    VALUES (?, ?, ?, ?, 'admin', 'active', '', 'MediVault HQ', ?, ?)
                    """,
                    (
                        s.DEFAULT_ADMIN_USERNAME.lower(),
                        s.DEFAULT_ADMIN_NAME,
                        s.DEFAULT_ADMIN_EMAIL.lower(),
                        hash_password(s.DEFAULT_ADMIN_PASSWORD),
                        now,
                        now,
                    ),
                )
                logger.info("Seeded default admin account (%s)", s.DEFAULT_ADMIN_EMAIL)

        med_count = db.fetchone("SELECT COUNT(*) AS cnt FROM medicines")
        if med_count and int(med_count["cnt"]) == 0:
            for (name, category, stock, price, image, uses, desc, dose_info) in DEFAULT_MEDICINES:
                db.run_write(
                    """
                    INSERT INTO medicines
                    (name, category, stock, price, image, uses, description, dose_info, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (name, category, stock, price, image, uses, desc, dose_info, now, now),
                )
            logger.info("Seeded %d default medicines", len(DEFAULT_MEDICINES))


def init_db():
    if is_mysql():
        logger.info("Initializing MySQL database schema...")
        _init_mysql()
    else:
        logger.info("Initializing SQLite database schema at %s...", get_settings().sqlite_path)
        _init_sqlite()
    _seed_initial_records()
