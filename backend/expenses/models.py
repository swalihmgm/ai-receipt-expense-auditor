from decimal import Decimal

from django.conf import settings
from django.db import models


class ReceiptUpload(models.Model):
    """Stores raw receipt images or text and the initial AI extraction payload."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='receipt_uploads',
    )
    image = models.ImageField(upload_to='receipts/', null=True, blank=True)
    raw_text = models.TextField(null=True, blank=True)
    raw_ai_json = models.JSONField(default=dict, blank=True)
    uploaded_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f'ReceiptUpload #{self.pk} ({self.user})'


class Expense(models.Model):
    """Verified user expense transaction."""

    class Category(models.TextChoices):
        FOOD = 'Food', 'Food'
        GROCERIES = 'Groceries', 'Groceries'
        TRANSPORT = 'Transport', 'Transport'
        UTILITIES = 'Utilities', 'Utilities'
        SHOPPING = 'Shopping', 'Shopping'
        SUBSCRIPTIONS = 'Subscriptions', 'Subscriptions'
        OTHER = 'Other', 'Other'

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='expenses',
    )
    receipt = models.OneToOneField(
        ReceiptUpload,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='expense',
    )
    merchant = models.CharField(max_length=255)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    tax = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal('0.00'),
    )
    currency = models.CharField(max_length=10, default='INR')
    category = models.CharField(max_length=50, choices=Category.choices)
    date = models.DateField()
    is_ai_verified = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-date', '-created_at']

    def __str__(self):
        return f'{self.merchant} - {self.amount} {self.currency} ({self.date})'


class ExpenseItem(models.Model):
    """Granular line item belonging to an Expense."""

    expense = models.ForeignKey(
        Expense,
        on_delete=models.CASCADE,
        related_name='items',
    )
    name = models.CharField(max_length=255)
    quantity = models.PositiveIntegerField(default=1)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)

    def __str__(self):
        return f'{self.name} x{self.quantity}'


class AuditReport(models.Model):
    """Monthly AI spending audit report snapshot."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='audit_reports',
    )
    month = models.DateField()
    summary_text = models.TextField()
    flags_json = models.JSONField(default=list)
    generated_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-month', '-generated_at']

    def __str__(self):
        return f'AuditReport ({self.user}) - {self.month:%Y-%m}'


class Income(models.Model):
    """User income transaction."""

    class Category(models.TextChoices):
        SALARY = 'Salary', 'Salary'
        FREELANCE = 'Freelance', 'Freelance'
        BUSINESS = 'Business', 'Business'
        INVESTMENT = 'Investment', 'Investment'
        REFUND = 'Refund', 'Refund'
        GIFT = 'Gift', 'Gift'
        OTHER = 'Other', 'Other'

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='incomes',
    )
    source = models.CharField(max_length=255)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=10, default='INR')
    category = models.CharField(max_length=50, choices=Category.choices)
    date = models.DateField()
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-date', '-created_at']

    def __str__(self):
        return f'{self.source} + {self.amount} {self.currency} ({self.date})'


class DebtRecord(models.Model):
    """Tracks money lent (receivable) or borrowed (payable)."""

    class Direction(models.TextChoices):
        LENT = 'LENT', 'Money Lent / Receivable'
        BORROWED = 'BORROWED', 'Money Borrowed / Payable'

    class Status(models.TextChoices):
        OPEN = 'OPEN', 'Open'
        PARTIAL = 'PARTIAL', 'Partial'
        SETTLED = 'SETTLED', 'Settled'

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='debt_records',
    )
    direction = models.CharField(max_length=10, choices=Direction.choices)
    counterparty = models.CharField(max_length=255)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    settled_amount = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal('0.00'),
    )
    currency = models.CharField(max_length=10, default='INR')
    date = models.DateField()
    due_date = models.DateField(null=True, blank=True)
    status = models.CharField(
        max_length=15,
        choices=Status.choices,
        default=Status.OPEN,
    )
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['status', 'due_date', '-date']

    @property
    def remaining_amount(self) -> Decimal:
        return max(self.amount - self.settled_amount, Decimal('0.00'))

    def __str__(self):
        return f'{self.direction}: {self.counterparty} ({self.remaining_amount} {self.currency})'
