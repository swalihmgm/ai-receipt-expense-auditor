from datetime import timezone as dt_timezone
import logging

from django.conf import settings
from django.utils import timezone
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.oauth2.credentials import Credentials
import gspread

from users.models import UserGoogleIntegration

logger = logging.getLogger(__name__)

GOOGLE_SCOPES = [
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/userinfo.email',
    'https://www.googleapis.com/auth/userinfo.profile',
    'openid',
]

EXPENSES_HEADERS = [
    'ID',
    'Date',
    'Merchant',
    'Category',
    'Tax',
    'Total Amount',
    'Currency',
    'Line Items',
    'AI Verified',
]
INCOME_HEADERS = ['ID', 'Date', 'Source', 'Category', 'Amount', 'Currency', 'Notes']
DEBTS_HEADERS = [
    'ID',
    'Date',
    'Direction',
    'Counterparty',
    'Total Amount',
    'Settled Amount',
    'Remaining',
    'Currency',
    'Due Date',
    'Status',
    'Notes',
]


def _get_gspread_client(integration: UserGoogleIntegration) -> gspread.Client:
    """Build an authorized gspread client, refreshing expired OAuth tokens when needed."""
    expiry = integration.token_expiry
    if expiry and timezone.is_aware(expiry):
        expiry = expiry.astimezone(dt_timezone.utc).replace(tzinfo=None)

    creds = Credentials(
        token=integration.access_token,
        refresh_token=integration.refresh_token or None,
        token_uri='https://oauth2.googleapis.com/token',
        client_id=settings.GOOGLE_CLIENT_ID,
        client_secret=settings.GOOGLE_CLIENT_SECRET,
        scopes=GOOGLE_SCOPES,
        expiry=expiry,
    )

    if creds.expired and creds.refresh_token:
        creds.refresh(GoogleAuthRequest())
        integration.access_token = creds.token
        integration.token_expiry = (
            creds.expiry.replace(tzinfo=dt_timezone.utc) if creds.expiry else None
        )
        integration.save(update_fields=['access_token', 'token_expiry'])

    return gspread.authorize(creds)


def create_user_ledger_sheet(integration: UserGoogleIntegration) -> str:
    """Provision a formatted 'VeriLedger AI — Personal Ledger' Google Sheet."""
    client = _get_gspread_client(integration)
    spreadsheet = client.create('VeriLedger AI — Personal Ledger')

    expenses_ws = spreadsheet.sheet1
    expenses_ws.update_title('Expenses')
    expenses_ws.append_row(EXPENSES_HEADERS, value_input_option='USER_ENTERED')
    expenses_ws.format('A1:I1', {'textFormat': {'bold': True}})

    income_ws = spreadsheet.add_worksheet(title='Income', rows=1000, cols=10)
    income_ws.append_row(INCOME_HEADERS, value_input_option='USER_ENTERED')
    income_ws.format('A1:G1', {'textFormat': {'bold': True}})

    debts_ws = spreadsheet.add_worksheet(title='Debts', rows=1000, cols=12)
    debts_ws.append_row(DEBTS_HEADERS, value_input_option='USER_ENTERED')
    debts_ws.format('A1:K1', {'textFormat': {'bold': True}})

    integration.spreadsheet_id = spreadsheet.id
    integration.spreadsheet_url = spreadsheet.url
    integration.save(update_fields=['spreadsheet_id', 'spreadsheet_url'])
    return spreadsheet.url


def _get_active_integration(user) -> UserGoogleIntegration | None:
    """Return user's active Google integration if connected and sync is enabled."""
    try:
        integration = user.google_integration
    except UserGoogleIntegration.DoesNotExist:
        return None
    if not integration.sync_enabled:
        return None
    return integration


def _sync_row_to_tab(user, tab_name: str, row: list) -> None:
    """Append a row to the given worksheet tab without raising on Google API failures."""
    integration = _get_active_integration(user)
    if not integration:
        return

    try:
        if not integration.spreadsheet_id:
            create_user_ledger_sheet(integration)

        client = _get_gspread_client(integration)
        spreadsheet = client.open_by_key(integration.spreadsheet_id)
        worksheet = spreadsheet.worksheet(tab_name)
        worksheet.append_row(row, value_input_option='USER_ENTERED')

        integration.last_synced_at = timezone.now()
        integration.save(update_fields=['last_synced_at'])
    except Exception:
        logger.exception(
            'Non-blocking Google Sheets sync failed for user=%s tab=%s',
            user.pk,
            tab_name,
        )


def _iso_date(value) -> str:
    if not value:
        return ''
    return value.isoformat() if hasattr(value, 'isoformat') else str(value)


def sync_expense_to_sheet(expense) -> None:
    """Append an Expense record to the user's Google Sheet Expenses tab."""
    line_items = list(expense.items.all())
    items_summary = (
        ', '.join(f'{item.name} (x{item.quantity} @ {item.unit_price})' for item in line_items)
        if line_items
        else '—'
    )
    row = [
        expense.id,
        _iso_date(expense.date),
        expense.merchant,
        expense.category,
        float(expense.tax),
        float(expense.amount),
        expense.currency,
        items_summary,
        'Yes' if expense.is_ai_verified else 'No',
    ]
    _sync_row_to_tab(expense.user, 'Expenses', row)


def sync_income_to_sheet(income) -> None:
    """Append an Income record to the user's Google Sheet Income tab."""
    row = [
        income.id,
        _iso_date(income.date),
        income.source,
        income.category,
        float(income.amount),
        income.currency,
        income.notes or '',
    ]
    _sync_row_to_tab(income.user, 'Income', row)


def sync_debt_to_sheet(debt) -> None:
    """Append a DebtRecord snapshot to the user's Google Sheet Debts tab."""
    row = [
        debt.id,
        _iso_date(debt.date),
        debt.direction,
        debt.counterparty,
        float(debt.amount),
        float(debt.settled_amount),
        float(debt.remaining_amount),
        debt.currency,
        _iso_date(debt.due_date),
        debt.status,
        debt.notes or '',
    ]
    _sync_row_to_tab(debt.user, 'Debts', row)
