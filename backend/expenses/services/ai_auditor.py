from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
import json
from typing import Literal

from django.db.models import Avg, Count, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone
from google import genai
from pydantic import BaseModel, Field

from ..models import DebtRecord, Expense, Income
from .gemini_client import GeminiServiceError, generate_structured_output


class AuditGenerationError(Exception):
    """Raised when monthly AI spending audit generation fails."""


class AuditFlag(BaseModel):
    severity: Literal['high', 'medium', 'low']
    flag_type: Literal[
        'duplicate_charge',
        'category_spike',
        'subscription_creep',
        'savings_tip',
        'cashflow_deficit',
        'overdue_debt',
        'debt_repayment_risk',
    ]
    title: str
    description: str
    related_merchant: str | None = None
    amount_involved: float = Field(ge=0.0)


class AuditResponseSchema(BaseModel):
    executive_summary: str
    flags: list[AuditFlag] = Field(default_factory=list)


def _shift_month(month_start: date, offset_months: int) -> date:
    """Return the first day of the month shifted by offset_months."""
    total_months = (month_start.year * 12 + (month_start.month - 1)) + offset_months
    year, month_zero = divmod(total_months, 12)
    return date(year, month_zero + 1, 1)


def _detect_duplicate_candidates(expenses_qs) -> list[dict]:
    """Find pairs with identical normalized merchant and exact amount within 48 hours."""
    ordered = list(
        expenses_qs.order_by('date', 'created_at').values(
            'id', 'date', 'merchant', 'amount', 'category'
        )
    )
    grouped: dict[tuple[str, Decimal], list[dict]] = defaultdict(list)
    for row in ordered:
        key = (row['merchant'].strip().lower(), row['amount'])
        grouped[key].append(row)

    duplicates = []
    for rows in grouped.values():
        if len(rows) < 2:
            continue
        for idx in range(len(rows)):
            for nxt in range(idx + 1, len(rows)):
                delta_days = (rows[nxt]['date'] - rows[idx]['date']).days
                if 0 <= delta_days <= 2:
                    duplicates.append(
                        {
                            'merchant': rows[idx]['merchant'],
                            'amount': float(rows[idx]['amount']),
                            'category': rows[idx]['category'],
                            'dates': [
                                rows[idx]['date'].isoformat(),
                                rows[nxt]['date'].isoformat(),
                            ],
                            'expense_ids': [rows[idx]['id'], rows[nxt]['id']],
                        }
                    )
    return duplicates


def _build_debt_context(user, reference_date: date) -> dict:
    """Serialize open LENT and BORROWED records with overdue/due-soon context."""
    open_debts = list(
        DebtRecord.objects.filter(user=user)
        .exclude(status=DebtRecord.Status.SETTLED)
        .order_by('due_date', '-date')
    )

    lent_list = []
    borrowed_list = []
    total_lent_open = Decimal('0.00')
    total_borrowed_open = Decimal('0.00')

    for debt in open_debts:
        remaining = debt.remaining_amount
        days_since_created = (reference_date - debt.date).days
        days_until_due = (debt.due_date - reference_date).days if debt.due_date else None
        is_overdue = bool(debt.due_date and debt.due_date < reference_date)

        entry = {
            'counterparty': debt.counterparty,
            'amount': float(debt.amount),
            'settled_amount': float(debt.settled_amount),
            'remaining_amount': float(remaining),
            'status': debt.status,
            'date': debt.date.isoformat(),
            'due_date': debt.due_date.isoformat() if debt.due_date else None,
            'days_open': days_since_created,
            'days_until_due': days_until_due,
            'is_overdue': is_overdue,
        }

        if debt.direction == DebtRecord.Direction.LENT:
            total_lent_open += remaining
            lent_list.append(entry)
        else:
            total_borrowed_open += remaining
            borrowed_list.append(entry)

    return {
        'total_lent_open': float(total_lent_open),
        'total_borrowed_open': float(total_borrowed_open),
        'lent_receivables': lent_list,
        'borrowed_payables': borrowed_list,
    }


def _build_audit_context(user, month_start: date) -> dict | None:
    """Compute SQL aggregations across expenses, income, cashflow, and open debts."""
    next_month_start = _shift_month(month_start, 1)
    prev_window_start = _shift_month(month_start, -3)
    today = timezone.localdate()

    current_expenses_qs = Expense.objects.filter(
        user=user,
        date__gte=month_start,
        date__lt=next_month_start,
    )
    current_income_qs = Income.objects.filter(
        user=user,
        date__gte=month_start,
        date__lt=next_month_start,
    )

    expense_summary = current_expenses_qs.aggregate(
        total_spend=Coalesce(Sum('amount'), Decimal('0.00')),
        transaction_count=Count('id'),
        avg_transaction=Coalesce(Avg('amount'), Decimal('0.00')),
    )
    income_summary = current_income_qs.aggregate(
        total_income=Coalesce(Sum('amount'), Decimal('0.00')),
        income_count=Count('id'),
    )
    debt_context = _build_debt_context(user, today)

    has_any_activity = (
        expense_summary['transaction_count'] > 0
        or income_summary['income_count'] > 0
        or len(debt_context['lent_receivables']) > 0
        or len(debt_context['borrowed_payables']) > 0
    )
    if not has_any_activity:
        return None

    total_expense = expense_summary['total_spend']
    total_income = income_summary['total_income']
    net_cashflow = total_income - total_expense
    savings_rate = (
        round(float((net_cashflow / total_income) * Decimal('100')), 1)
        if total_income > Decimal('0.00')
        else 0.0
    )

    current_categories = [
        {
            'category': row['category'],
            'total_spend': float(row['total']),
            'transaction_count': row['count'],
            'avg_transaction': round(float(row['avg_amount']), 2),
        }
        for row in current_expenses_qs.values('category')
        .annotate(
            total=Coalesce(Sum('amount'), Decimal('0.00')),
            count=Count('id'),
            avg_amount=Coalesce(Avg('amount'), Decimal('0.00')),
        )
        .order_by('-total', 'category')
    ]

    income_by_category = [
        {
            'category': row['category'],
            'total_income': float(row['total']),
            'count': row['count'],
        }
        for row in current_income_qs.values('category')
        .annotate(
            total=Coalesce(Sum('amount'), Decimal('0.00')),
            count=Count('id'),
        )
        .order_by('-total', 'category')
    ]

    prev_qs = Expense.objects.filter(
        user=user,
        date__gte=prev_window_start,
        date__lt=month_start,
    )
    previous_3m_categories = [
        {
            'category': row['category'],
            'three_month_total': float(row['total']),
            'three_month_monthly_avg': round(float(row['total']) / 3.0, 2),
            'transaction_count': row['count'],
            'avg_transaction': round(float(row['avg_amount']), 2),
        }
        for row in prev_qs.values('category')
        .annotate(
            total=Coalesce(Sum('amount'), Decimal('0.00')),
            count=Count('id'),
            avg_amount=Coalesce(Avg('amount'), Decimal('0.00')),
        )
        .order_by('-total', 'category')
    ]

    dup_window_qs = Expense.objects.filter(
        user=user,
        date__gte=month_start - timedelta(days=2),
        date__lt=next_month_start,
    )
    duplicate_candidates = [
        dup
        for dup in _detect_duplicate_candidates(dup_window_qs)
        if any(d >= month_start.isoformat() for d in dup['dates'])
    ]

    transactions = [
        [tx_date.isoformat(), merchant, float(amount), category]
        for tx_date, merchant, amount, category in current_expenses_qs.order_by(
            'date', 'created_at'
        ).values_list('date', 'merchant', 'amount', 'category')
    ]

    income_entries = [
        [inc_date.isoformat(), source, float(amount), category]
        for inc_date, source, amount, category in current_income_qs.order_by(
            'date', 'created_at'
        ).values_list('date', 'source', 'amount', 'category')
    ]

    primary_currency = (
        current_expenses_qs.values_list('currency', flat=True).first()
        or current_income_qs.values_list('currency', flat=True).first()
        or 'INR'
    )

    return {
        'target_month': month_start.strftime('%Y-%m'),
        'currency': primary_currency,
        'cashflow_summary': {
            'total_income': float(total_income),
            'total_expense': float(total_expense),
            'net_cashflow': float(net_cashflow),
            'savings_rate_percent': savings_rate,
            'is_deficit': bool(total_expense > total_income),
        },
        'current_month_totals': {
            'total_spend': float(total_expense),
            'transaction_count': expense_summary['transaction_count'],
            'avg_transaction': round(float(expense_summary['avg_transaction']), 2),
        },
        'current_month_by_category': current_categories,
        'previous_3_months_category_baseline': previous_3m_categories,
        'income_by_category': income_by_category,
        'income_entries': income_entries,
        'open_debts': debt_context,
        'potential_duplicate_charges_within_48h': duplicate_candidates,
        'transactions': transactions,
    }


def _build_audit_prompt(context: dict) -> str:
    """Format aggregated financial context into an audit prompt."""
    currency = context.get('currency', 'INR')
    symbol = '₹' if currency == 'INR' else currency
    return (
        'You are a personal finance, cashflow, and debt auditor. Analyze the user financial '
        'summary below and produce a concise, actionable audit.\n'
        'CRITICAL CURRENCY RULE:\n'
        f'- Format ALL monetary amounts in executive_summary and description using {symbol} ({currency}), '
        'never use "$" unless the currency is USD.\n\n'
        'Requirements:\n'
        '- executive_summary: 2-3 clear sentences summarizing monthly spending vs. income, '
        'savings rate, open debt obligations, and key risks.\n'
        '- flags: Identify concrete findings using ONLY the allowed flag_type values:\n'
        '  * cashflow_deficit: Warn if total_expense exceeds total_income or savings_rate_percent is negative/critically low.\n'
        '  * debt_repayment_risk: Flag overdue or upcoming BORROWED payables (especially due within 14 days or past due_date).\n'
        '  * overdue_debt: Flag overdue or long-pending LENT receivables (e.g., past due_date or open > 30 days) needing follow-up.\n'
        '  * duplicate_charge: Flag exact-amount charges at the same merchant within 48 hours.\n'
        '  * category_spike: Flag categories significantly above their 3-month monthly average.\n'
        '  * subscription_creep: Flag recurring or multiple subscription charges worth reviewing.\n'
        '  * savings_tip: Provide grounded savings opportunities tied to actual merchants/amounts.\n'
        '- Set related_merchant to the merchant, income source, or debt counterparty name when applicable.\n'
        '- Ground every flag and amount_involved strictly in the provided JSON.\n\n'
        f'Financial Context JSON:\n{json.dumps(context)}'
    )


def generate_monthly_audit(user, target_month: date) -> dict:
    """Generate a structured monthly AI spending, cashflow, and debt audit."""
    month_start = target_month.replace(day=1)
    context = _build_audit_context(user, month_start)

    if context is None:
        return {
            'executive_summary': (
                f'No expenses, income, or open debt records were found for {month_start:%B %Y}. '
                'Add transactions to generate personalized financial insights.'
            ),
            'flags': [],
        }

    prompt = _build_audit_prompt(context)
    try:
        validated = generate_structured_output(
            contents=[prompt],
            schema=AuditResponseSchema,
            temperature=0.2,
            client_cls=genai.Client,
        )
    except GeminiServiceError as exc:
        raise AuditGenerationError(str(exc)) from exc

    return validated.model_dump()
