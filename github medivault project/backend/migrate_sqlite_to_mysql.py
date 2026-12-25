"""Safe, non-destructive migration script: SQLite (medivault.db) -> MySQL.

Usage:
  1. Configure MYSQL_* variables in backend/.env and set DB_ENGINE=mysql.
  2. Run: python migrate_sqlite_to_mysql.py path/to/medivault.db

Existing MySQL records are NEVER deleted. Legacy PBKDF2 passwords are
preserved and transparently re-hashed to Argon2id on each user's next login.
"""
import json
import sqlite3
import sys
from pathlib import Path

from config import get_settings
from database import get_db, _init_mysql, to_db_dt, utc_now_str
from security import make_username_base


def migrate(sqlite_file: Path):
    if not sqlite_file.exists():
        print(f"ERROR: SQLite file not found: {sqlite_file}")
        sys.exit(1)

    settings = get_settings()
    if settings.DB_ENGINE.lower() != "mysql":
        print("ERROR: Set DB_ENGINE=mysql in .env before running migration.")
        sys.exit(1)

    print(f"Ensuring MySQL schema exists in database '{settings.MYSQL_DATABASE}'...")
    _init_mysql()

    src = sqlite3.connect(str(sqlite_file))
    src.row_factory = sqlite3.Row
    tables = {
        r[0]
        for r in src.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    }
    now = utc_now_str()

    with get_db() as dst:
        # 1. Users
        user_id_map = {}
        if "users" in tables:
            rows = src.execute("SELECT * FROM users ORDER BY id ASC").fetchall()
            for r in rows:
                rd = dict(r)
                email = (rd.get("email") or "").strip().lower()
                if not email:
                    continue
                existing = dst.fetchone("SELECT id FROM users WHERE email=?", (email,))
                if existing:
                    user_id_map[rd["id"]] = existing["id"]
                    continue
                uname = rd.get("username") or make_username_base(email.split("@")[0])
                if dst.fetchone("SELECT id FROM users WHERE username=?", (uname,)):
                    uname = f"{uname}_{rd['id']}"
                full_name = rd.get("full_name") or rd.get("name") or uname
                pw_hash = rd.get("password_hash") or rd.get("password") or ""
                info = dst.run_write(
                    """
                    INSERT INTO users
                    (username, full_name, email, password_hash, role, status, phone, address, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        uname,
                        full_name,
                        email,
                        pw_hash,
                        rd.get("role") if rd.get("role") in ("admin", "user") else "user",
                        rd.get("status") if rd.get("status") in ("active", "blocked") else "active",
                        rd.get("phone") or "",
                        rd.get("address") or "",
                        to_db_dt(rd.get("created_at")) or now,
                        to_db_dt(rd.get("updated_at")) or now,
                    ),
                )
                user_id_map[rd["id"]] = info["lastrowid"]
            print(f"Users processed: {len(rows)} (mapped: {len(user_id_map)})")

        # 2. Medicines
        med_id_map = {}
        if "medicines" in tables:
            rows = src.execute("SELECT * FROM medicines ORDER BY id ASC").fetchall()
            for r in rows:
                rd = dict(r)
                existing = dst.fetchone(
                    "SELECT id FROM medicines WHERE name=? AND category=?",
                    (rd["name"], rd.get("category") or "Tablet"),
                )
                if existing:
                    med_id_map[rd["id"]] = existing["id"]
                    continue
                info = dst.run_write(
                    """
                    INSERT INTO medicines
                    (name, category, stock, price, image, uses, description, dose_info, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        rd["name"],
                        rd.get("category") or "Tablet",
                        int(rd.get("stock") or 0),
                        float(rd.get("price") or 0),
                        rd.get("image") or "",
                        rd.get("uses") or "",
                        rd.get("description") or "",
                        rd.get("dose_info") or rd.get("doseInfo") or "",
                        to_db_dt(rd.get("created_at")) or now,
                        to_db_dt(rd.get("updated_at")) or now,
                    ),
                )
                med_id_map[rd["id"]] = info["lastrowid"]
            print(f"Medicines processed: {len(rows)} (mapped: {len(med_id_map)})")

        # 3. Orders & order_items
        if "orders" in tables:
            rows = src.execute("SELECT * FROM orders").fetchall()
            for r in rows:
                rd = dict(r)
                if dst.fetchone("SELECT id FROM orders WHERE id=?", (rd["id"],)):
                    continue
                new_uid = user_id_map.get(rd.get("user_id"))
                created = to_db_dt(rd.get("created_at") or rd.get("date")) or now
                status = rd.get("status") or "Pending"
                items_json = rd.get("items_json") or "[]"
                hist_json = rd.get("status_history_json") or json.dumps(
                    [{"status": status, "timestamp": created, "note": "Migrated from SQLite"}]
                )
                dst.run_write(
                    """
                    INSERT INTO orders
                    (id, user_id, customer_name, items_json, amount, status, status_history_json, shipping_address, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        rd["id"],
                        new_uid,
                        rd.get("customer_name") or rd.get("customer") or "Customer",
                        items_json,
                        float(rd.get("amount") or 0),
                        status,
                        hist_json,
                        rd.get("shipping_address") or "",
                        created,
                        now,
                    ),
                )
                try:
                    items = json.loads(items_json)
                except Exception:
                    items = []
                for it in items:
                    qty = int(it.get("qty") or it.get("quantity") or 1)
                    uprice = float(it.get("price") or it.get("unit_price") or 0)
                    raw_mid = it.get("id") or it.get("medicineId") or it.get("medicine_id")
                    dst.run_write(
                        """
                        INSERT INTO order_items
                        (order_id, medicine_id, medicine_name, category, quantity, unit_price, line_total)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            rd["id"],
                            med_id_map.get(raw_mid),
                            it.get("name") or it.get("medicine_name") or "Medicine",
                            it.get("category") or "Tablet",
                            qty,
                            uprice,
                            round(qty * uprice, 2),
                        ),
                    )
            print(f"Orders processed: {len(rows)}")

        # 4. Carts
        if "carts" in tables:
            rows = src.execute("SELECT * FROM carts").fetchall()
            for r in rows:
                rd = dict(r)
                new_uid = user_id_map.get(rd.get("user_id"))
                if not new_uid:
                    continue
                if dst.fetchone("SELECT user_id FROM carts WHERE user_id=?", (new_uid,)):
                    continue
                dst.run_write(
                    "INSERT INTO carts (user_id, items_json, updated_at) VALUES (?, ?, ?)",
                    (new_uid, rd.get("items_json") or "[]", to_db_dt(rd.get("updated_at")) or now),
                )
            print(f"Carts processed: {len(rows)}")

    src.close()
    print("Migration completed safely without deleting any existing records.")


if __name__ == "__main__":
    default_db = Path(__file__).resolve().parent / "medivault.db"
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else default_db
    migrate(target)
