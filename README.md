# VeriLedger AI — Receipt & Expense Auditor

> **Audit-grade expense intelligence** powered by Django REST Framework, React (Vite), and Gemini structured outputs.

VeriLedger AI combines multimodal receipt & UPI SMS extraction, human-in-the-loop line-item verification, income & debt (lent/borrowed) cashflow tracking, and an AI spending auditor that detects duplicate charges, category spikes, cashflow deficits, and overdue debts.

---

## Key Features

- **Multimodal Receipt & SMS Extraction:** Upload receipt photos (`JPEG`, `PNG`, `WEBP`, automatically resized to max `1600px` via Pillow) or paste bank/UPI SMS alerts. Gemini (`gemini-3.8-flash` with automatic `Flash Lite` fallback) extracts structured fields constrained by Pydantic schemas.
- **Side-by-Side Verification Staging:** Review and edit merchant, date, category, currency, tax, total, and individual line items alongside the receipt preview and AI confidence meter before committing to the ledger.
- **Expense Ledger & Cashflow Analytics:** View all-time or monthly expenses, filter by category and merchant search, inspect itemized breakdowns, or add expenses manually.
- **Income & Debt Manager:** Track income inflows (`Salary`, `Freelance`, `Business`, `Investment`, `Refund`, `Gift`, `Other`) and money lent/borrowed with due dates, overdue alerts, and partial or full settlements.
- **AI Financial Auditor:** Computes SQL aggregations (current month vs. prior 3-month rolling baseline, 48-hour duplicate charge detection, net cashflow, and open debt risk) and generates an executive health brief with categorized `AuditFlag` cards formatted in `₹` (`INR`).

---

## Project Structure

```text
├── backend/
│   ├── config/                 # Django settings, root URLs, CORS & JWT config
│   ├── users/                  # Registration & SimpleJWT token endpoints
│   ├── expenses/
│   │   ├── models.py           # ReceiptUpload, Expense, ExpenseItem, Income, DebtRecord, AuditReport
│   │   ├── serializers.py      # Nested expense items, income, debt & audit serializers
│   │   ├── views.py            # ViewSets, staging extract, settle & cashflow summary APIs
│   │   ├── urls.py
│   │   └── services/
│   │       ├── gemini_client.py# Shared Gemini structured output client & error mapping
│   │       ├── ai_extractor.py # Pillow optimization + Pydantic ReceiptExtractionSchema
│   │       └── ai_auditor.py   # SQL aggregations + cashflow/debt/anomaly AuditResponseSchema
│   ├── .env.example
│   └── requirements.txt
└── frontend/
    ├── public/favicon.svg
    └── src/
        ├── api/axios.js        # Axios client with JWT attach & single-flight refresh
        ├── context/            # AuthProvider & useAuth hook
        ├── components/         # BrandLogo, Layout, ExpenseTable, ManualExpenseForm, ReceiptStagingForm
        └── pages/              # Login, Register, Dashboard, UploadReceipt, CashflowManager, AuditInsights
```

---

## Local Setup

### 1. Backend (`backend/`)

```bash
cd backend
python -m venv .venv

# Windows (PowerShell)
.\.venv\Scripts\Activate.ps1
# Windows (cmd)
# .venv\Scripts\activate.bat

pip install -r requirements.txt
cp .env.example .env
# Add your GEMINI_API_KEY and a secure 32+ char DJANGO_SECRET_KEY in backend/.env

python manage.py migrate
python manage.py runserver
```

Run backend tests:
```bash
python manage.py test -v 2
```

### 2. Frontend (`frontend/`)

```bash
cd frontend
npm install
cp .env.example .env   # Optional: defaults to http://localhost:8000/api/
npm run dev
```

Build & lint:
```bash
npm run lint
npm run build
```

---

## Core API Endpoints

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `POST` | `/api/auth/register/` | Register a new user |
| `POST` | `/api/auth/token/` | Obtain JWT access & refresh pair |
| `POST` | `/api/auth/token/refresh/` | Refresh access token |
| `POST` | `/api/receipts/extract/` | Stage receipt image / SMS & extract structured JSON |
| `GET` / `POST` | `/api/expenses/` | List (filter `?month=YYYY-MM\|all`, `?category=`, `?search=`) or create expense + nested items |
| `DELETE` | `/api/expenses/<id>/` | Delete user-owned expense |
| `GET` | `/api/cashflow/summary/` | Combined income, expense, net cashflow, savings rate & open debt totals |
| `GET` / `POST` | `/api/income/` | List or record income entries |
| `GET` / `POST` | `/api/debts/` | List or create lent/borrowed debt records |
| `POST` | `/api/debts/<id>/settle/` | Record partial or full debt settlement |
| `POST` | `/api/audit/generate/` | Run monthly AI spending, cashflow & debt audit |
| `GET` | `/api/audit/latest/` | Fetch most recent persisted `AuditReport` |
