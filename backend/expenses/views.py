from datetime import date
from decimal import Decimal, InvalidOperation
import re

from django.db import transaction
from django.db.models import Count, F, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone
from PIL import Image, UnidentifiedImageError
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import AuditReport, DebtRecord, Expense, Income, ReceiptUpload
from .serializers import (
    AuditReportSerializer,
    DebtRecordSerializer,
    ExpenseSerializer,
    IncomeSerializer,
)
from .services.ai_auditor import AuditGenerationError, generate_monthly_audit
from .services.ai_extractor import ReceiptExtractionError, extract_receipt_data
from .services.google_sheets import sync_debt_to_sheet

MONTH_PATTERN = re.compile(r'^(\d{4})-(0[1-9]|1[0-2])$')
MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024
ALLOWED_IMAGE_FORMATS = {'JPEG', 'PNG', 'WEBP'}


def _parse_month_param(month_str: str) -> tuple[int, int]:
    """Parse a YYYY-MM string into (year, month) or raise ValidationError."""
    match = MONTH_PATTERN.fullmatch(month_str)
    if not match:
        raise ValidationError({'month': 'Invalid month format. Expected YYYY-MM.'})
    return int(match.group(1)), int(match.group(2))


def _validate_uploaded_image(image_file) -> None:
    """Ensure uploaded receipt image is within size limits and a valid image format."""
    if image_file.size > MAX_UPLOAD_SIZE_BYTES:
        raise ValidationError({'image': 'Image file size must not exceed 5 MB.'})
    try:
        with Image.open(image_file) as img:
            img_format = img.format
            img.verify()
    except (UnidentifiedImageError, OSError):
        raise ValidationError({'image': 'Uploaded file is not a valid image.'})
    finally:
        image_file.seek(0)

    if img_format not in ALLOWED_IMAGE_FORMATS:
        raise ValidationError({'image': 'Unsupported image format. Allowed: JPEG, PNG, WEBP.'})


class ExtractReceiptView(APIView):
    """Stage a receipt image or raw SMS text and extract structured fields via AI."""

    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, JSONParser]

    def post(self, request):
        image = request.FILES.get('image')
        raw_text_input = request.data.get('raw_text')
        raw_text = raw_text_input.strip() if isinstance(raw_text_input, str) else ''

        if not image and not raw_text:
            return Response(
                {'detail': 'At least one of image or raw_text must be provided.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if image:
            _validate_uploaded_image(image)

        receipt = ReceiptUpload.objects.create(
            user=request.user,
            image=image,
            raw_text=raw_text or None,
        )

        try:
            extracted_data = extract_receipt_data(
                image_path=receipt.image.path if receipt.image else None,
                raw_text=receipt.raw_text,
            )
        except ReceiptExtractionError as exc:
            return Response(
                {'detail': str(exc)},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        receipt.raw_ai_json = extracted_data
        receipt.save(update_fields=['raw_ai_json'])

        image_url = request.build_absolute_uri(receipt.image.url) if receipt.image else None
        return Response(
            {
                'receipt_id': receipt.id,
                'image_url': image_url,
                'extracted_data': extracted_data,
            },
            status=status.HTTP_200_OK,
        )


def _build_cashflow_summary(user, month_param: str | None) -> dict:
    """Compute income, expense, net cashflow, savings rate, and open debt balances."""
    cleaned_month = month_param.strip() if month_param else ''

    if cleaned_month.lower() == 'all':
        expenses = Expense.objects.filter(user=user)
        incomes = Income.objects.filter(user=user)
        month_label = 'all'
    else:
        if cleaned_month:
            year, month_num = _parse_month_param(cleaned_month)
        else:
            today = timezone.localdate()
            year, month_num = today.year, today.month
        expenses = Expense.objects.filter(user=user, date__year=year, date__month=month_num)
        incomes = Income.objects.filter(user=user, date__year=year, date__month=month_num)
        month_label = f'{year:04d}-{month_num:02d}'

    expense_totals = expenses.aggregate(
        total_spend=Coalesce(Sum('amount'), Decimal('0.00')),
        transaction_count=Count('id'),
    )
    income_totals = incomes.aggregate(
        total_income=Coalesce(Sum('amount'), Decimal('0.00')),
    )

    total_expense = expense_totals['total_spend']
    total_income = income_totals['total_income']
    net_cashflow = total_income - total_expense
    savings_rate = (
        round(float((net_cashflow / total_income) * Decimal('100')), 1)
        if total_income > Decimal('0.00')
        else 0.0
    )

    open_debts = DebtRecord.objects.filter(user=user).exclude(status=DebtRecord.Status.SETTLED)
    total_lent_open = open_debts.filter(direction=DebtRecord.Direction.LENT).aggregate(
        total=Coalesce(Sum(F('amount') - F('settled_amount')), Decimal('0.00'))
    )['total']
    total_borrowed_open = open_debts.filter(direction=DebtRecord.Direction.BORROWED).aggregate(
        total=Coalesce(Sum(F('amount') - F('settled_amount')), Decimal('0.00'))
    )['total']

    category_breakdown = list(
        expenses.values('category')
        .annotate(
            total=Coalesce(Sum('amount'), Decimal('0.00')),
            count=Count('id'),
        )
        .order_by('-total', 'category')
    )

    return {
        'month': month_label,
        'total_spend': total_expense,
        'total_expense': total_expense,
        'total_income': total_income,
        'net_cashflow': net_cashflow,
        'savings_rate': savings_rate,
        'total_lent_open': total_lent_open,
        'total_borrowed_open': total_borrowed_open,
        'transaction_count': expense_totals['transaction_count'],
        'category_breakdown': category_breakdown,
    }


class ExpenseViewSet(viewsets.ModelViewSet):
    """CRUD and monthly summary endpoints for authenticated user's expenses."""

    serializer_class = ExpenseSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        queryset = Expense.objects.filter(user=self.request.user).prefetch_related('items')
        if self.action != 'list':
            return queryset

        category = self.request.query_params.get('category')
        month = self.request.query_params.get('month')
        search = self.request.query_params.get('search')

        if category:
            queryset = queryset.filter(category__iexact=category.strip())
        if month and month.strip().lower() != 'all':
            year, month_num = _parse_month_param(month.strip())
            queryset = queryset.filter(date__year=year, date__month=month_num)
        if search:
            queryset = queryset.filter(merchant__icontains=search.strip())

        return queryset

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    @action(detail=False, methods=['get'], url_path='summary')
    def summary(self, request):
        return Response(_build_cashflow_summary(request.user, request.query_params.get('month')))


class CashflowSummaryView(APIView):
    """Combined monthly/all-time summary of income, expenses, and open debt balances."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response(_build_cashflow_summary(request.user, request.query_params.get('month')))


class IncomeViewSet(viewsets.ModelViewSet):
    """CRUD endpoints for authenticated user's income records."""

    serializer_class = IncomeSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        queryset = Income.objects.filter(user=self.request.user)
        if self.action != 'list':
            return queryset

        month = self.request.query_params.get('month')
        category = self.request.query_params.get('category')
        search = self.request.query_params.get('search')

        if month and month.strip().lower() != 'all':
            year, month_num = _parse_month_param(month.strip())
            queryset = queryset.filter(date__year=year, date__month=month_num)
        if category:
            queryset = queryset.filter(category__iexact=category.strip())
        if search:
            queryset = queryset.filter(source__icontains=search.strip())

        return queryset

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class DebtRecordViewSet(viewsets.ModelViewSet):
    """CRUD and settlement endpoints for money lent and borrowed."""

    serializer_class = DebtRecordSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        queryset = DebtRecord.objects.filter(user=self.request.user)
        if self.action != 'list':
            return queryset

        direction = self.request.query_params.get('direction')
        debt_status = self.request.query_params.get('status')
        search = self.request.query_params.get('search')

        if direction:
            queryset = queryset.filter(direction__iexact=direction.strip())
        if debt_status:
            queryset = queryset.filter(status__iexact=debt_status.strip())
        if search:
            queryset = queryset.filter(counterparty__icontains=search.strip())

        return queryset

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    @action(detail=True, methods=['post'], url_path='settle')
    def settle(self, request, pk=None):
        with transaction.atomic():
            debt = DebtRecord.objects.select_for_update().filter(
                pk=pk, user=request.user
            ).first()
            if not debt:
                return Response({'detail': 'Debt record not found.'}, status=status.HTTP_404_NOT_FOUND)

            remaining = debt.remaining_amount
            if debt.status == DebtRecord.Status.SETTLED or remaining <= Decimal('0.00'):
                return Response(
                    {'detail': 'This debt record is already settled.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            raw_amount = request.data.get('amount') if isinstance(request.data, dict) else None
            if raw_amount is None or raw_amount == '':
                settle_amount = remaining
            else:
                try:
                    settle_amount = Decimal(str(raw_amount))
                except (InvalidOperation, ValueError, TypeError):
                    raise ValidationError({'amount': 'Please enter a valid settlement amount.'})

                if settle_amount <= Decimal('0.00'):
                    raise ValidationError({'amount': 'Settlement amount must be greater than zero.'})
                if settle_amount > remaining:
                    raise ValidationError(
                        {'amount': 'Settlement amount cannot exceed the remaining balance.'}
                    )

            debt.settled_amount = (debt.settled_amount + settle_amount).quantize(Decimal('0.01'))
            if debt.settled_amount >= debt.amount:
                debt.settled_amount = debt.amount
                debt.status = DebtRecord.Status.SETTLED
            else:
                debt.status = DebtRecord.Status.PARTIAL
            debt.save(update_fields=['settled_amount', 'status'])

        if hasattr(request.user, 'google_integration') and request.user.google_integration.sync_enabled:
            sync_debt_to_sheet(debt)

        return Response(DebtRecordSerializer(debt).data, status=status.HTTP_200_OK)


class GenerateAuditView(APIView):
    """Run monthly SQL aggregations + AI spending audit and persist AuditReport."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        month_param = request.data.get('month') if isinstance(request.data, dict) else None
        if month_param is not None and not isinstance(month_param, str):
            raise ValidationError({'month': 'Invalid month format. Expected YYYY-MM.'})

        if month_param and month_param.strip():
            year, month_num = _parse_month_param(month_param.strip())
        else:
            today = timezone.localdate()
            year, month_num = today.year, today.month

        target_month = date(year, month_num, 1)

        try:
            audit_result = generate_monthly_audit(request.user, target_month)
        except AuditGenerationError as exc:
            return Response(
                {'detail': str(exc)},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        report = AuditReport.objects.create(
            user=request.user,
            month=target_month,
            summary_text=audit_result['executive_summary'],
            flags_json=audit_result['flags'],
        )
        return Response(
            AuditReportSerializer(report).data,
            status=status.HTTP_201_CREATED,
        )


class LatestAuditView(APIView):
    """Retrieve the authenticated user's most recently generated AuditReport."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        report = (
            AuditReport.objects.filter(user=request.user)
            .order_by('-generated_at', '-id')
            .first()
        )
        if not report:
            return Response(
                {'detail': 'No audit reports found.'},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(AuditReportSerializer(report).data, status=status.HTTP_200_OK)
