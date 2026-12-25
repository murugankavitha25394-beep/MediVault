# MediVault v2.0 — Advanced Medical Pharmacy Management System

Industry-grade full-stack pharmacy management platform with **completely separate User and Admin frontend applications** backed by a secure **FastAPI** REST API and **MySQL** (with zero-config SQLite fallback for local testing).

## Folder Structure
```text
MediVault_Upgraded/
├── backend/
│   ├── main.py                    # FastAPI app with all REST APIs & security middleware
│   ├── config.py                  # Pydantic environment configuration
│   ├── database.py                # Dual MySQL / SQLite transactional adapter + safe migration
│   ├── security.py                # Argon2id hashing, token/OTP HMAC hashing, password policy
│   ├── email_service.py           # Real SMTP HTML+text OTP delivery
│   ├── schemas.py                 # Pydantic v2 validation models
│   ├── seed_data.py               # Default medicines preserved from original MediVault
│   ├── schema_mysql.sql           # Complete MySQL 8+ schema (9 core tables + oauth_states)
│   ├── migrate_sqlite_to_mysql.py # Non-destructive SQLite -> MySQL migration script
│   ├── requirements.txt
│   └── .env.example
├── user/                          # Separate Patient / Customer Portal (Port 5173)
│   ├── src/
│   │   ├── api.js                 # Cookie + CSRF fetch client & /health probe
│   │   ├── main.jsx               # Dashboard, Store, Details, Cart, Orders, Nearby, Profile
│   │   ├── style.css              # Modern purple & white medical SaaS theme
│   │   └── components/
│   │       ├── AuthPages.jsx      # Login, Register, 3-Step Email OTP Reset, GitHub Callback
│   │       ├── BackendStatus.jsx  # Real-time Green/Yellow/Red header status badge
│   │       ├── Navbar.jsx
│   │       ├── Sidebar.jsx
│   │       ├── PasswordInput.jsx  # Eye toggle + live strength indicator
│   │       ├── OrderTrackerModal.jsx
│   │       └── Toast.jsx
│   ├── package.json
│   ├── vite.config.js
│   └── .env.example
└── admin/                         # Separate Administrator Command Portal (Port 5174)
    ├── src/
    │   ├── api.js
    │   ├── main.jsx               # Live Dashboard, Inventory CRUD, Orders Status, Nearby, Profile
    │   ├── style.css
    │   └── components/
    │       ├── auth/AdminAuthPages.jsx
    │       ├── nav/SidebarPanel.jsx
    │       ├── nav/TopNavbar.jsx
    │       ├── pages/UserManagementPage.jsx
    │       ├── BackendStatus.jsx
    │       ├── PasswordInput.jsx
    │       └── Toast.jsx
    ├── package.json
    ├── vite.config.js
    └── .env.example
```

## Security Features Implemented
- **Argon2id** password hashing (`time_cost=3`, `memory_cost=64 MiB`, `parallelism=2`) with transparent auto-upgrade for legacy PBKDF2 hashes.
- **Session tokens** generated with `secrets.token_urlsafe(48)` and stored **only as HMAC-SHA256 hashes**.
- **HTTP-only SameSite cookies** + double-submit **CSRF protection** + Bearer token support for Swagger (`/auth/token`).
- **Forgot Password Email OTP**: cryptographically random 6-digit OTP stored hashed, 5-minute expiry, 5-attempt lockout, 60s resend cooldown, single-use reset token, zero email-enumeration leaks, real SMTP delivery.
- **GitHub OAuth**: server-side code exchange, validated single-use `state`, safe account linking by verified email, short-lived exchange code (session token never exposed in URL), `GITHUB_CLIENT_SECRET` strictly backend-only.
- **RBAC & Instant Revocation**: separate `user` and `admin` portals; blocking a user immediately revokes all active sessions and returns `"Your Account Has Been Blocked. Please Contact Administrator."`.
- **Rate limiting**, temporary brute-force lockout, security response headers (`nosniff`, `DENY`, `Referrer-Policy`), and audit logging in `user_activity_logs` & `login_history`.

## Quick Start (Windows PowerShell)

### 1. Backend (Port 8000)
```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Edit .env with your MySQL, SMTP, and GitHub OAuth credentials
# (Or set DB_ENGINE=sqlite in .env for instant local testing)
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```
- Swagger API Docs: http://127.0.0.1:8000/docs
- Health Check: http://127.0.0.1:8000/health

### 2. Migrate Existing SQLite Data to MySQL (Optional, Preserves All Data)
```powershell
# With DB_ENGINE=mysql and MYSQL_* set in backend/.env:
python migrate_sqlite_to_mysql.py "D:\priya20005\MediVault\backend\medivault.db"
```

### 3. User Frontend (Port 5173 — New Terminal)
```powershell
cd user
Copy-Item .env.example .env
npm install
npm run dev
```
Open: http://localhost:5173

### 4. Admin Frontend (Port 5174 — New Terminal)
```powershell
cd admin
Copy-Item .env.example .env
npm install
npm run dev
```
Open: http://localhost:5174

## Default Seeded Admin (When DB Is Empty)
- **Username**: `admin`
- **Email**: `admin@medivault.com`
- **Password**: `ChangeMe@123!` (from `DEFAULT_ADMIN_PASSWORD` in `backend/.env`; fallback default in `config.py` is `Admin@123`)
Change this immediately before production deployment!

## Setting Up GitHub OAuth
1. Go to GitHub → Settings → Developer settings → OAuth Apps → New OAuth App.
2. Homepage URL: `http://localhost:5173`
3. Authorization callback URL: `http://127.0.0.1:8000/auth/github/callback`
4. Copy Client ID & Client Secret into `backend/.env` as `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.

## Setting Up Gmail SMTP for OTP
1. Enable 2-Step Verification on your Google Account and generate an **App Password**.
2. Set in `backend/.env`:
   - `SMTP_HOST=smtp.gmail.com`
   - `SMTP_PORT=587`
   - `SMTP_USE_TLS=true`
   - `SMTP_USER=your_email@gmail.com`
   - `SMTP_PASSWORD=your_16_char_app_password`
   - `SMTP_FROM_EMAIL=your_email@gmail.com`
