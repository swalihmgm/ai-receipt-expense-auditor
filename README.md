# VeriLedger AI

**Audit-grade personal finance intelligence — multimodal receipt & UPI SMS extraction, human-in-the-loop verification, cashflow & debt ledger, AI anomaly auditing, and real-time Google Sheets sync.**

[![Live Demo](https://img.shields.io/badge/Live_Demo-VeriLedger_AI-059669?style=for-the-badge&logo=vercel&logoColor=white)](https://ai-receipt-expense-auditor.vercel.app/)

> **Live Application:** [https://ai-receipt-expense-auditor.vercel.app](https://ai-receipt-expense-auditor.vercel.app/)

![Python](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)
![Django DRF](https://img.shields.io/badge/Django_DRF-6.1-092E20?logo=django&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Neon-4169E1?logo=postgresql&logoColor=white)
![Gemini API](https://img.shields.io/badge/Gemini-Structured_Outputs-4F46E5)
![Google Sheets](https://img.shields.io/badge/Google_Sheets-OAuth_2.0_Sync-059669)

---

## Overview

Manual expense logging causes high user drop-off, while naive LLM integrations fail in production when unstructured model responses corrupt relational schemas or introduce hallucinated numbers.

**VeriLedger AI** solves both problems through a three-stage engineering pipeline:

1. **Multimodal Ingestion:** Upload receipt photos (`JPEG`, `PNG`, `WEBP`) or paste raw bank/UPI SMS alerts. Images are EXIF-normalized and downscaled via Pillow (`<= 1600px`), and Gemini extracts structured fields enforced by strict **Pydantic `response_schema`** contracts.
2. **Human-in-the-Loop Verification:** Extracted data is staged in `ReceiptUpload` and presented in a side-by-side split workspace with an AI confidence meter, zoomable receipt preview, and an interactive line-item editor with subtotal validation before committing atomically to SQL.
3. **Hybrid SQL + Google Sheets Sync & AI Auditing:** Relational queries and monthly SQL aggregations (`Sum`, `Avg`, `Count`) run locally in PostgreSQL for fast analytics and AI anomaly detection, while confirmed transactions asynchronously append to the user's personal Google Sheet via scoped OAuth 2.0.

---

## System Architecture

```mermaid
flowchart LR
    U["React 19 SPA (Vite)"] -->|"JWT + REST API (/api/*)"| API["Django REST Framework"]
    API -->|"Atomic CRUD & SQL Aggregations"| DB[("PostgreSQL (Neon) / SQLite")]
    API -->|"Pillow Resize + Pydantic Schema"| AI["Gemini API (Flash + Fallback)"]
    API -->|"Scoped drive.file OAuth 2.0 (Non-Blocking)"| GS["Google Sheets ('VeriLedger AI — Personal Ledger')"]
```

### Key Architectural Decisions

- **Why Hybrid SQL + Google Sheets instead of Sheets-as-Database?**
  Google Sheets API introduces 500–1500ms latency per read, lacks relational foreign keys (`Expense` → `ExpenseItem`), and enforces strict write quotas. PostgreSQL serves as the primary operational store, while Google Sheets acts as a user-owned export sink wrapped in non-blocking error handling so external API outages never roll back local writes.
- **Deterministic AI Schemas & Resilience:**
  All LLM calls live inside an isolated service layer (`expenses/services/`) using Pydantic schemas (`ReceiptExtractionSchema`, `AuditResponseSchema`) with automatic model fallback (`gemini-3.8-flash` → `gemini-3.5-flash-lite` / `gemini-3.1-flash-lite`) on `429` or `503` responses and sanitized user-facing error mapping.
- **Single-Flight JWT Refresh & Scoped OAuth:**
  The Axios client queues concurrent `401` responses behind a single refresh request (`POST /api/auth/token/refresh/`). Google integration uses the narrow `drive.file` scope so VeriLedger AI can only access spreadsheets it creates, with automatic expired-token refresh persisted to `UserGoogleIntegration`.

---

## Core Features

- **Expense Ledger & Receipt Staging:**
  - All-time (`?month=all`) and monthly (`?month=YYYY-MM`) ledger views, category filter pills, live merchant search, itemized breakdown modal, and two-step delete confirmation.
  - Manual entry form (`Add Expense`) alongside AI receipt photo & UPI SMS extraction.
- **Income & Debt Management (`/cashflow`):**
  - Track income inflows (`Salary`, `Freelance`, `Business`, `Investment`, `Refund`, `Gift`, `Other`).
  - Track money **Lent (Receivable)** and **Borrowed (Payable)** with due dates, overdue badges, and partial/full settlements (`POST /api/debts/<id>/settle/`).
  - Live KPI cards on Overview: **Total Income**, **Total Spend**, **Net Cash Flow** (with savings rate %), and **Net Debt Position**.
- **AI Financial Auditor (`/audit`):**
  - Pre-computes current month category totals, prior 3-month rolling baselines, 48-hour exact-amount duplicate candidates, cashflow deficit checks, and overdue debt risks using Django ORM aggregations.
  - Generates an **Executive Health Brief** and severity-tagged **Exception & Anomaly Feed** (`cashflow_deficit`, `debt_repayment_risk`, `overdue_debt`, `duplicate_charge`, `category_spike`, `subscription_creep`, `savings_tip`) formatted in `₹` (`INR`).
- **Google OAuth 2.0 & 3-Tab Sheet Sync:**
  - Provisions **"VeriLedger AI — Personal Ledger"** in the user's Google Drive with bold headers across **`Expenses`**, **`Income`**, and **`Debts`** tabs, plus a **Pause / Resume** sync toggle in the sidebar.
- **Responsive Editorial Fintech UI:**
  - Custom CSS design system with tabular numerals (`JetBrains Mono`), adaptive desktop sidebar (`>= 768px`) / mobile bottom bar (`< 768px`), and responsive table-to-card layouts (`< 640px`).

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Backend** | Python 3.13, Django 6.1, Django REST Framework, SimpleJWT, `dj-database-url`, `psycopg`, WhiteNoise |
| **AI & Media** | `google-genai`, Pydantic v2, Pillow |
| **Google Integration** | `google-auth`, `google-auth-oauthlib`, `gspread` |
| **Frontend** | React 19, Vite 8, React Router 7, Axios, `lucide-react`, Custom CSS Design System |
| **Database & Hosting** | PostgreSQL (Neon) in production, SQLite in local dev, Vercel Services |

---

## Project Structure

```text
├── vercel.json                        # Vercel Services routing (frontend + backend)
├── backend/
│   ├── config/
│   │   ├── settings.py                # Modular config (Postgres/SQLite, JWT, CORS, WhiteNoise)
│   │   └── urls.py
│   ├── users/
│   │   ├── models.py                  # UserGoogleIntegration
│   │   ├── serializers.py             # User registration serializer
│   │   ├── views.py                   # Register, JWT, Google OAuth URL/Callback/Status/Toggle
│   │   └── tests.py
│   ├── expenses/
│   │   ├── models.py                  # ReceiptUpload, Expense, ExpenseItem, Income, DebtRecord, AuditReport
│   │   ├── serializers.py             # Writable nested ExpenseItems + non-blocking Sheets hooks
│   │   ├── views.py                   # ViewSets, /receipts/extract/, /debts/<id>/settle/, /cashflow/summary/
│   │   ├── services/
│   │   │   ├── gemini_client.py       # Shared Gemini structured output client + fallback & error mapping
│   │   │   ├── ai_extractor.py        # Pillow preprocessing + Pydantic ReceiptExtractionSchema
│   │   │   ├── ai_auditor.py          # SQL aggregations + cashflow/debt/anomaly AuditResponseSchema
│   │   │   └── google_sheets.py       # 3-tab Sheet provisioning + non-blocking row append sync
│   │   └── tests.py
│   ├── .env.example
│   └── requirements.txt
└── frontend/
    ├── public/favicon.svg
    └── src/
        ├── api/axios.js               # Axios instance with single-flight JWT refresh interceptor
        ├── context/                   # AuthProvider & useAuth hook
        ├── components/                # BrandLogo, Layout, ExpenseTable, ManualExpenseForm, ReceiptStagingForm, GoogleSyncBadge
        ├── pages/                     # Login, Register, GoogleCallback, Dashboard, UploadReceipt, CashflowManager, AuditInsights
        └── utils/formatters.js
```

---

## API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/auth/register/` | Register a new user account |
| `POST` | `/api/auth/token/` | Obtain JWT access & refresh tokens |
| `POST` | `/api/auth/token/refresh/` | Refresh JWT access token |
| `GET` | `/api/auth/google/url/` | Generate Google OAuth 2.0 consent URL (`drive.file` + profile) |
| `POST` | `/api/auth/google/callback/` | Exchange auth code, provision Google Sheet, issue JWT pair |
| `GET` / `PATCH` | `/api/auth/google/status/` · `/toggle/` | Inspect or pause/resume Google Sheet sync |
| `POST` | `/api/receipts/extract/` | Upload image or SMS text → returns `receipt_id` & staged JSON |
| `GET` / `POST` | `/api/expenses/` | Filter (`?month=YYYY-MM\|all`, `?category=`, `?search=`) or save verified expense + nested items |
| `GET` / `PUT` / `DELETE` | `/api/expenses/<id>/` | Retrieve, update, or delete user-owned expense |
| `GET` | `/api/cashflow/summary/` | Combined income, expense, net cashflow, savings rate, and open debt totals |
| `GET` / `POST` / `DELETE` | `/api/income/` | Manage income entries |
| `GET` / `POST` / `DELETE` | `/api/debts/` | Manage lent/borrowed debt records |
| `POST` | `/api/debts/<id>/settle/` | Record partial or full debt settlement |
| `POST` | `/api/audit/generate/` | Run monthly SQL + AI spending/cashflow/debt audit and persist `AuditReport` |
| `GET` | `/api/audit/latest/` | Fetch most recently generated `AuditReport` |

---

## Local Development Setup

### 1. Backend

```bash
cd backend
python -m venv .venv

# Windows (PowerShell)
.\.venv\Scripts\Activate.ps1
# macOS / Linux
# source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env
# Set DJANGO_SECRET_KEY, GEMINI_API_KEY, and optional GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in backend/.env

python manage.py migrate
python manage.py runserver
```

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

---

## Verification & Testing

- **Backend Unit & Integration Tests (`34` tests):**
  ```bash
  cd backend
  python manage.py test -v 2
  ```
  Covers JWT auth, user isolation, nested `ExpenseItem` transactions, `?month=all` & summary aggregations, debt partial/full settlements, Pillow image downscaling, Gemini `429` fallback & error sanitization, SQL audit context generation, and non-blocking Google OAuth / Sheets sync.

- **Frontend Lint & Production Build:**
  ```bash
  cd frontend
  npm run lint
  npm run build
  ```

---

## Author

Built by **Swalih** — [github.com/swalihmgm](https://github.com/swalihmgm)
