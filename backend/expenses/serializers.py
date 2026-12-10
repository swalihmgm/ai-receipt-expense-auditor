from decimal import Decimal

from django.db import transaction
from rest_framework import serializers

from .models import AuditReport, DebtRecord, Expense, ExpenseItem, Income
from .services.google_sheets import (
    sync_debt_to_sheet,
    sync_expense_to_sheet,
    sync_income_to_sheet,
)


def _should_sync_to_google(user) -> bool:
    return bool(user and hasattr(user, 'google_integration') and user.google_integration.sync_enabled)


class ExpenseItemSerializer(serializers.ModelSerializer):
    """Serializer for individual expense line items."""

    quantity = serializers.IntegerField(default=1, min_value=1)
    unit_price = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        min_value=Decimal('0.00'),
    )

    class Meta:
        model = ExpenseItem
        fields = ('id', 'name', 'quantity', 'unit_price')
        read_only_fields = ('id',)


class ExpenseSerializer(serializers.ModelSerializer):
    """Serializer for Expense with writable nested line items."""

    items = ExpenseItemSerializer(many=True, required=False)
    amount = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        min_value=Decimal('0.00'),
    )
    tax = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        min_value=Decimal('0.00'),
        required=False,
        default=Decimal('0.00'),
    )

    class Meta:
        model = Expense
        fields = (
            'id',
            'receipt',
            'merchant',
            'amount',
            'tax',
            'currency',
            'category',
            'date',
            'is_ai_verified',
            'created_at',
            'items',
        )
        read_only_fields = ('id', 'created_at')

    def validate_receipt(self, receipt):
        request = self.context.get('request')
        if receipt and request and receipt.user_id != request.user.id:
            raise serializers.ValidationError('You do not own this receipt upload.')
        return receipt

    def create(self, validated_data):
        items_data = validated_data.pop('items', [])
        with transaction.atomic():
            expense = Expense.objects.create(**validated_data)
            if items_data:
                ExpenseItem.objects.bulk_create(
                    [ExpenseItem(expense=expense, **item) for item in items_data]
                )
        if _should_sync_to_google(expense.user):
            sync_expense_to_sheet(expense)
        return expense

    @transaction.atomic
    def update(self, instance, validated_data):
        items_data = validated_data.pop('items', None)
        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        instance.save()

        if items_data is not None:
            instance.items.all().delete()
            if items_data:
                ExpenseItem.objects.bulk_create(
                    [ExpenseItem(expense=instance, **item) for item in items_data]
                )
        return instance


class AuditReportSerializer(serializers.ModelSerializer):
    """Serializer for persisted monthly AI spending audit reports."""

    class Meta:
        model = AuditReport
        fields = ('id', 'month', 'summary_text', 'flags_json', 'generated_at')
        read_only_fields = fields


class IncomeSerializer(serializers.ModelSerializer):
    """Serializer for user income records."""

    amount = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        min_value=Decimal('0.01'),
    )

    class Meta:
        model = Income
        fields = (
            'id',
            'source',
            'amount',
            'currency',
            'category',
            'date',
            'notes',
            'created_at',
        )
        read_only_fields = ('id', 'created_at')

    def create(self, validated_data):
        income = super().create(validated_data)
        if _should_sync_to_google(income.user):
            sync_income_to_sheet(income)
        return income


class DebtRecordSerializer(serializers.ModelSerializer):
    """Serializer for money lent/borrowed records with computed remaining balance."""

    amount = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        min_value=Decimal('0.01'),
    )
    settled_amount = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        min_value=Decimal('0.00'),
        required=False,
        default=Decimal('0.00'),
    )
    remaining_amount = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        read_only=True,
    )

    class Meta:
        model = DebtRecord
        fields = (
            'id',
            'direction',
            'counterparty',
            'amount',
            'settled_amount',
            'remaining_amount',
            'currency',
            'date',
            'due_date',
            'status',
            'notes',
            'created_at',
        )
        read_only_fields = ('id', 'remaining_amount', 'created_at')

    def validate(self, attrs):
        amount = attrs.get('amount', getattr(self.instance, 'amount', None))
        settled = attrs.get('settled_amount', getattr(self.instance, 'settled_amount', Decimal('0.00')))
        if amount is not None and settled is not None and settled > amount:
            raise serializers.ValidationError(
                {'settled_amount': 'Settled amount cannot exceed the total debt amount.'}
            )
        return attrs

    def _sync_status(self, attrs, instance=None):
        amount = attrs.get('amount', getattr(instance, 'amount', Decimal('0.00')))
        settled = attrs.get('settled_amount', getattr(instance, 'settled_amount', Decimal('0.00')))
        if settled >= amount:
            attrs['status'] = DebtRecord.Status.SETTLED
        elif settled > Decimal('0.00'):
            attrs['status'] = DebtRecord.Status.PARTIAL
        else:
            attrs['status'] = DebtRecord.Status.OPEN

    def create(self, validated_data):
        self._sync_status(validated_data)
        debt = super().create(validated_data)
        if _should_sync_to_google(debt.user):
            sync_debt_to_sheet(debt)
        return debt

    def update(self, instance, validated_data):
        self._sync_status(validated_data, instance=instance)
        return super().update(instance, validated_data)
