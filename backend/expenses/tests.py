from datetime import date
from decimal import Decimal
import io
import os
import tempfile
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from google.genai import errors as genai_errors
from PIL import Image
from rest_framework import status
from rest_framework.test import APITestCase

from .models import AuditReport, DebtRecord, Expense, ExpenseItem, Income, ReceiptUpload
from .services.ai_auditor import (
    AuditFlag,
    AuditGenerationError,
    AuditResponseSchema,
    generate_monthly_audit,
)
from .services.ai_extractor import (
    ReceiptExtractionError,
    ReceiptExtractionSchema,
    extract_receipt_data,
)
from .services.google_sheets import (
    _get_gspread_client,
    create_user_ledger_sheet,
    sync_expense_to_sheet,
)
from users.models import UserGoogleIntegration

User = get_user_model()


class ExpenseAPITests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='alice', email='alice@example.com', password='password123'
        )
        self.other_user = User.objects.create_user(
            username='bob', email='bob@example.com', password='password123'
        )
        self.list_url = reverse('expense-list')
        self.summary_url = reverse('expense-summary')

    def test_unauthenticated_requests_rejected(self):
        self.assertEqual(self.client.get(self.list_url).status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(self.client.get(self.summary_url).status_code, status.HTTP_401_UNAUTHORIZED)

    def test_cors_header_allows_vite_origin(self):
        self.client.force_authenticate(user=self.user)
        response = self.client.get(self.list_url, HTTP_ORIGIN='http://localhost:5173')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response['Access-Control-Allow-Origin'], 'http://localhost:5173')

    def test_create_and_update_nested_expense_items(self):
        self.client.force_authenticate(user=self.user)
        payload = {
            'merchant': 'Fresh Mart',
            'amount': '550.00',
            'tax': '25.00',
            'currency': 'INR',
            'category': 'Groceries',
            'date': '2026-12-01',
            'is_ai_verified': True,
            'items': [
                {'name': 'Milk', 'quantity': 2, 'unit_price': '60.00'},
                {'name': 'Bread', 'quantity': 1, 'unit_price': '45.00'},
            ],
        }
        create_resp = self.client.post(self.list_url, payload, format='json')
        self.assertEqual(create_resp.status_code, status.HTTP_201_CREATED)
        expense_id = create_resp.data['id']
        self.assertEqual(len(create_resp.data['items']), 2)
        self.assertEqual(ExpenseItem.objects.filter(expense_id=expense_id).count(), 2)

        detail_url = reverse('expense-detail', args=[expense_id])

        # Partial update without items keeps existing items
        patch_resp = self.client.patch(detail_url, {'merchant': 'Fresh Mart Express'}, format='json')
        self.assertEqual(patch_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(patch_resp.data['merchant'], 'Fresh Mart Express')
        self.assertEqual(len(patch_resp.data['items']), 2)

        # Full update replaces nested items
        put_payload = {
            'merchant': 'Fresh Mart Express',
            'amount': '300.00',
            'tax': '15.00',
            'currency': 'INR',
            'category': 'Groceries',
            'date': '2026-12-01',
            'is_ai_verified': True,
            'items': [{'name': 'Coffee Beans', 'quantity': 1, 'unit_price': '300.00'}],
        }
        put_resp = self.client.put(detail_url, put_payload, format='json')
        self.assertEqual(put_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(put_resp.data['items']), 1)
        self.assertEqual(put_resp.data['items'][0]['name'], 'Coffee Beans')
        self.assertEqual(ExpenseItem.objects.filter(expense_id=expense_id).count(), 1)

    def test_user_isolation_and_receipt_ownership(self):
        bob_receipt = ReceiptUpload.objects.create(user=self.other_user, raw_text='Bob receipt')
        bob_expense = Expense.objects.create(
            user=self.other_user,
            merchant='Secret Store',
            amount=Decimal('100.00'),
            category='Shopping',
            date=date(2026, 12, 1),
        )

        self.client.force_authenticate(user=self.user)
        self.assertEqual(self.client.get(self.list_url).data, [])

        detail_url = reverse('expense-detail', args=[bob_expense.id])
        self.assertEqual(self.client.get(detail_url).status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(self.client.delete(detail_url).status_code, status.HTTP_404_NOT_FOUND)

        bad_create = self.client.post(
            self.list_url,
            {
                'receipt': bob_receipt.id,
                'merchant': 'Test',
                'amount': '50.00',
                'category': 'Food',
                'date': '2026-12-01',
            },
            format='json',
        )
        self.assertEqual(bad_create.status_code, status.HTTP_400_BAD_REQUEST)

    def test_filtering_and_summary(self):
        today = timezone.localdate()
        current_month_str = f'{today.year:04d}-{today.month:02d}'

        Expense.objects.create(
            user=self.user,
            merchant='Cafe Mocha',
            amount=Decimal('250.00'),
            category='Food',
            date=today,
        )
        Expense.objects.create(
            user=self.user,
            merchant='City Metro',
            amount=Decimal('100.00'),
            category='Transport',
            date=today,
        )
        Expense.objects.create(
            user=self.user,
            merchant='Old Cafe',
            amount=Decimal('500.00'),
            category='Food',
            date=date(2025, 1, 15),
        )
        Expense.objects.create(
            user=self.other_user,
            merchant='Bob Cafe',
            amount=Decimal('999.00'),
            category='Food',
            date=today,
        )

        self.client.force_authenticate(user=self.user)

        resp_cat = self.client.get(self.list_url, {'category': 'Food'})
        self.assertEqual(len(resp_cat.data), 2)

        resp_month = self.client.get(self.list_url, {'month': '2025-01'})
        self.assertEqual(len(resp_month.data), 1)
        self.assertEqual(resp_month.data[0]['merchant'], 'Old Cafe')

        resp_search = self.client.get(self.list_url, {'search': 'mocha'})
        self.assertEqual(len(resp_search.data), 1)
        self.assertEqual(resp_search.data[0]['merchant'], 'Cafe Mocha')

        resp_bad_month = self.client.get(self.list_url, {'month': '2026-13'})
        self.assertEqual(resp_bad_month.status_code, status.HTTP_400_BAD_REQUEST)

        # Summary default (current month)
        summary_resp = self.client.get(self.summary_url)
        self.assertEqual(summary_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(summary_resp.data['month'], current_month_str)
        self.assertEqual(Decimal(str(summary_resp.data['total_spend'])), Decimal('350.00'))
        self.assertEqual(summary_resp.data['transaction_count'], 2)
        self.assertEqual(len(summary_resp.data['category_breakdown']), 2)

        # Summary explicit month
        old_summary = self.client.get(self.summary_url, {'month': '2025-01'})
        self.assertEqual(old_summary.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(str(old_summary.data['total_spend'])), Decimal('500.00'))
        self.assertEqual(old_summary.data['transaction_count'], 1)

        # All-time list and summary (?month=all)
        all_list = self.client.get(self.list_url, {'month': 'all'})
        self.assertEqual(all_list.status_code, status.HTTP_200_OK)
        self.assertEqual(len(all_list.data), 3)

        all_summary = self.client.get(self.summary_url, {'month': 'all'})
        self.assertEqual(all_summary.status_code, status.HTTP_200_OK)
        self.assertEqual(all_summary.data['month'], 'all')
        self.assertEqual(Decimal(str(all_summary.data['total_spend'])), Decimal('850.00'))
        self.assertEqual(all_summary.data['transaction_count'], 3)


class AIExtractorServiceTests(TestCase):
    def test_requires_image_or_raw_text(self):
        with self.assertRaises(ReceiptExtractionError):
            extract_receipt_data()

    def test_missing_api_key_raises_error(self):
        with patch.dict(os.environ, {'GEMINI_API_KEY': ''}, clear=False):
            with self.assertRaises(ReceiptExtractionError):
                extract_receipt_data(raw_text='Paid Rs 420 to Swiggy')

    @patch('expenses.services.ai_extractor.genai.Client')
    def test_extract_from_raw_text_and_date_fallback(self, mock_client_cls):
        mock_client = MagicMock()
        mock_client_cls.return_value = mock_client
        mock_client.models.generate_content.return_value = SimpleNamespace(
            parsed=None,
            text=(
                '{"merchant": "Swiggy", "date": "not-a-date", "total_amount": 420.5, '
                '"tax_amount": 20.5, "currency": "INR", "category": "Food", '
                '"confidence_score": 0.94, "items": [{"name": "Biryani", "quantity": 1, "unit_price": 400.0}]}'
            ),
        )

        with patch.dict(os.environ, {'GEMINI_API_KEY': 'test-key'}, clear=False):
            result = extract_receipt_data(raw_text='Debited INR 420.50 at Swiggy via UPI')

        self.assertEqual(result['merchant'], 'Swiggy')
        self.assertEqual(result['date'], date.today().isoformat())
        self.assertEqual(result['total_amount'], 420.5)
        self.assertEqual(result['category'], 'Food')
        self.assertEqual(len(result['items']), 1)

        _, kwargs = mock_client.models.generate_content.call_args
        self.assertEqual(kwargs['model'], 'gemini-3.8-flash')
        self.assertEqual(kwargs['config'].response_mime_type, 'application/json')
        self.assertEqual(kwargs['config'].response_schema, ReceiptExtractionSchema)

    @patch('expenses.services.ai_extractor.genai.Client')
    def test_image_resized_to_max_1600px(self, mock_client_cls):
        mock_client = MagicMock()
        mock_client_cls.return_value = mock_client
        mock_client.models.generate_content.return_value = SimpleNamespace(
            parsed=ReceiptExtractionSchema(
                merchant='Big Bazaar',
                date='2026-12-01',
                total_amount=1200.0,
                tax_amount=50.0,
                currency='INR',
                category='Groceries',
                confidence_score=0.98,
                items=[],
            ),
            text='',
        )

        with tempfile.NamedTemporaryFile(suffix='.png', delete=False) as tmp:
            tmp_path = tmp.name
        try:
            Image.new('RGB', (2400, 1200), color='white').save(tmp_path, format='PNG')
            with patch.dict(os.environ, {'GEMINI_API_KEY': 'test-key'}, clear=False):
                result = extract_receipt_data(image_path=tmp_path)

            self.assertEqual(result['merchant'], 'Big Bazaar')
            _, kwargs = mock_client.models.generate_content.call_args
            sent_image = kwargs['contents'][1]
            self.assertIsInstance(sent_image, Image.Image)
            self.assertLessEqual(max(sent_image.size), 1600)
            self.assertEqual(sent_image.size, (1600, 800))
        finally:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)

    @patch('expenses.services.ai_extractor.genai.Client')
    def test_rate_limit_429_falls_back_to_lite_model(self, mock_client_cls):
        mock_client = MagicMock()
        mock_client_cls.return_value = mock_client
        rate_limit_err = genai_errors.ClientError(
            429,
            {'error': {'code': 429, 'message': 'Quota exceeded', 'status': 'RESOURCE_EXHAUSTED'}},
            None,
        )
        fallback_response = SimpleNamespace(
            parsed=ReceiptExtractionSchema(
                merchant='Swiggy',
                date='2026-12-01',
                total_amount=300.0,
                tax_amount=0.0,
                currency='INR',
                category='Food',
                confidence_score=0.95,
                items=[],
            ),
            text='',
        )
        mock_client.models.generate_content.side_effect = [rate_limit_err, fallback_response]

        with patch.dict(os.environ, {'GEMINI_API_KEY': 'test-key'}, clear=False):
            result = extract_receipt_data(raw_text='Paid Rs 300 to Swiggy')

        self.assertEqual(result['merchant'], 'Swiggy')
        self.assertEqual(mock_client.models.generate_content.call_count, 2)
        self.assertEqual(
            mock_client.models.generate_content.call_args_list[1].kwargs['model'],
            'gemini-3.5-flash-lite',
        )

    @patch('expenses.services.ai_extractor.genai.Client')
    def test_all_models_429_raises_user_friendly_message(self, mock_client_cls):
        mock_client = MagicMock()
        mock_client_cls.return_value = mock_client
        rate_limit_err = genai_errors.ClientError(
            429,
            {'error': {'code': 429, 'message': 'Raw internal quota blob', 'status': 'RESOURCE_EXHAUSTED'}},
            None,
        )
        mock_client.models.generate_content.side_effect = rate_limit_err

        with patch.dict(os.environ, {'GEMINI_API_KEY': 'test-key'}, clear=False):
            with self.assertRaises(ReceiptExtractionError) as ctx:
                extract_receipt_data(raw_text='Paid Rs 300 to Swiggy')

        msg = str(ctx.exception)
        self.assertIn('Daily or rate limit reached', msg)
        self.assertNotIn('RESOURCE_EXHAUSTED', msg)
        self.assertNotIn("{'error':", msg)


class ReceiptExtractAPITests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='alice', email='alice@example.com', password='password123'
        )
        self.extract_url = reverse('receipt-extract')

    def test_unauthenticated_rejected(self):
        response = self.client.post(self.extract_url, {'raw_text': 'test'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_missing_payload_returns_400(self):
        self.client.force_authenticate(user=self.user)
        response = self.client.post(self.extract_url, {}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    @patch('expenses.views.extract_receipt_data')
    def test_extract_raw_text_stages_without_creating_expense(self, mock_extract):
        mock_extract.return_value = {
            'merchant': 'Uber',
            'date': '2026-12-01',
            'total_amount': 310.0,
            'tax_amount': 0.0,
            'currency': 'INR',
            'category': 'Transport',
            'confidence_score': 0.91,
            'items': [],
        }
        self.client.force_authenticate(user=self.user)
        response = self.client.post(
            self.extract_url,
            {'raw_text': 'Rs 310.00 paid to Uber India via UPI'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIsNone(response.data['image_url'])
        self.assertEqual(response.data['extracted_data']['merchant'], 'Uber')

        receipt = ReceiptUpload.objects.get(id=response.data['receipt_id'])
        self.assertEqual(receipt.user, self.user)
        self.assertEqual(receipt.raw_ai_json['merchant'], 'Uber')
        self.assertEqual(Expense.objects.count(), 0)

    @patch('expenses.views.extract_receipt_data')
    def test_extract_multipart_image_stages_receipt(self, mock_extract):
        mock_extract.return_value = {
            'merchant': 'Starbucks',
            'date': '2026-12-01',
            'total_amount': 450.0,
            'tax_amount': 22.5,
            'currency': 'INR',
            'category': 'Food',
            'confidence_score': 0.96,
            'items': [{'name': 'Latte', 'quantity': 1, 'unit_price': 427.5}],
        }
        buffer = io.BytesIO()
        Image.new('RGB', (400, 400), color='beige').save(buffer, format='PNG')
        upload = SimpleUploadedFile('receipt.png', buffer.getvalue(), content_type='image/png')

        with tempfile.TemporaryDirectory() as media_dir:
            with override_settings(MEDIA_ROOT=media_dir):
                self.client.force_authenticate(user=self.user)
                response = self.client.post(
                    self.extract_url,
                    {'image': upload},
                    format='multipart',
                )
                self.assertEqual(response.status_code, status.HTTP_200_OK)
                self.assertIsNotNone(response.data['image_url'])
                self.assertIn('/media/receipts/', response.data['image_url'])
                self.assertEqual(response.data['extracted_data']['merchant'], 'Starbucks')
                self.assertEqual(Expense.objects.count(), 0)
                mock_extract.assert_called_once()
                called_kwargs = mock_extract.call_args.kwargs
                self.assertTrue(called_kwargs['image_path'].endswith('.png'))

    @patch('expenses.views.extract_receipt_data', side_effect=ReceiptExtractionError('Gemini failure'))
    def test_extraction_error_returns_clean_422(self, _mock_extract):
        self.client.force_authenticate(user=self.user)
        response = self.client.post(
            self.extract_url,
            {'raw_text': 'Some ambiguous sms'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_422_UNPROCESSABLE_ENTITY)
        self.assertIn('Gemini failure', response.data['detail'])


class AIAuditorServiceTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='alice', email='alice@example.com', password='password123'
        )
        self.other_user = User.objects.create_user(
            username='bob', email='bob@example.com', password='password123'
        )

    @patch('expenses.services.ai_auditor.genai.Client')
    def test_empty_month_skips_gemini_call(self, mock_client_cls):
        result = generate_monthly_audit(self.user, date(2026, 12, 1))
        self.assertEqual(result['flags'], [])
        self.assertIn('December 2026', result['executive_summary'])
        mock_client_cls.assert_not_called()

    @patch('expenses.services.ai_auditor.genai.Client')
    def test_audit_aggregates_context_and_detects_duplicates(self, mock_client_cls):
        # Prior 3 months baseline
        Expense.objects.create(
            user=self.user,
            merchant='Local Diner',
            amount=Decimal('300.00'),
            category='Food',
            date=date(2026, 9, 10),
        )
        Expense.objects.create(
            user=self.user,
            merchant='Local Diner',
            amount=Decimal('600.00'),
            category='Food',
            date=date(2026, 10, 10),
        )
        # Target month (2026-12) including duplicate charge within 48h
        Expense.objects.create(
            user=self.user,
            merchant='Cafe Mocha',
            amount=Decimal('450.00'),
            category='Food',
            date=date(2026, 12, 1),
        )
        Expense.objects.create(
            user=self.user,
            merchant='Cafe Mocha',
            amount=Decimal('450.00'),
            category='Food',
            date=date(2026, 12, 2),
        )
        # Other user's data should be excluded
        Expense.objects.create(
            user=self.other_user,
            merchant='Bob Luxury',
            amount=Decimal('9999.00'),
            category='Shopping',
            date=date(2026, 12, 1),
        )

        mock_client = MagicMock()
        mock_client_cls.return_value = mock_client
        mock_client.models.generate_content.return_value = SimpleNamespace(
            parsed=AuditResponseSchema(
                executive_summary='Your December 2026 spending totaled 900.00 INR in Food. Watch for a duplicate charge at Cafe Mocha.',
                flags=[
                    AuditFlag(
                        severity='high',
                        flag_type='duplicate_charge',
                        title='Potential duplicate Cafe Mocha charge',
                        description='Two identical 450.00 INR charges within 24 hours.',
                        related_merchant='Cafe Mocha',
                        amount_involved=450.0,
                    )
                ],
            ),
            text='',
        )

        with patch.dict(os.environ, {'GEMINI_API_KEY': 'test-key'}, clear=False):
            result = generate_monthly_audit(self.user, date(2026, 12, 15))

        self.assertEqual(len(result['flags']), 1)
        self.assertEqual(result['flags'][0]['flag_type'], 'duplicate_charge')

        _, kwargs = mock_client.models.generate_content.call_args
        self.assertEqual(kwargs['config'].response_mime_type, 'application/json')
        self.assertEqual(kwargs['config'].response_schema, AuditResponseSchema)
        prompt_text = kwargs['contents'][0]
        self.assertIn('"total_spend": 900.0', prompt_text)
        self.assertIn('"three_month_monthly_avg": 300.0', prompt_text)
        self.assertIn('"potential_duplicate_charges_within_48h"', prompt_text)
        self.assertIn('Cafe Mocha', prompt_text)
        self.assertNotIn('Bob Luxury', prompt_text)

    @patch('expenses.services.ai_auditor.genai.Client')
    def test_audit_includes_income_debts_and_inr_currency_rule(self, mock_client_cls):
        Income.objects.create(
            user=self.user,
            source='Acme Corp Salary',
            amount=Decimal('50000.00'),
            category='Salary',
            date=date(2026, 12, 1),
        )
        Expense.objects.create(
            user=self.user,
            merchant='Rent Landlord',
            amount=Decimal('60000.00'),
            category='Utilities',
            date=date(2026, 12, 2),
        )
        DebtRecord.objects.create(
            user=self.user,
            direction=DebtRecord.Direction.LENT,
            counterparty='Rahul',
            amount=Decimal('5000.00'),
            date=date(2026, 10, 1),
            due_date=date(2026, 11, 15),
        )
        DebtRecord.objects.create(
            user=self.user,
            direction=DebtRecord.Direction.BORROWED,
            counterparty='Priya',
            amount=Decimal('8000.00'),
            date=date(2026, 11, 20),
            due_date=date(2026, 12, 5),
        )

        mock_client = MagicMock()
        mock_client_cls.return_value = mock_client
        mock_client.models.generate_content.return_value = SimpleNamespace(
            parsed=AuditResponseSchema(
                executive_summary='December 2026 expenses of ₹60,000.00 exceeded income of ₹50,000.00.',
                flags=[
                    AuditFlag(
                        severity='high',
                        flag_type='cashflow_deficit',
                        title='Monthly cashflow deficit',
                        description='Spending exceeded income by ₹10,000.00.',
                        related_merchant='Rent Landlord',
                        amount_involved=10000.0,
                    ),
                    AuditFlag(
                        severity='medium',
                        flag_type='overdue_debt',
                        title='Overdue receivable from Rahul',
                        description='₹5,000.00 lent to Rahul is past due.',
                        related_merchant='Rahul',
                        amount_involved=5000.0,
                    ),
                ],
            ),
            text='',
        )

        with patch.dict(os.environ, {'GEMINI_API_KEY': 'test-key'}, clear=False):
            result = generate_monthly_audit(self.user, date(2026, 12, 1))

        self.assertEqual(len(result['flags']), 2)
        prompt_text = mock_client.models.generate_content.call_args.kwargs['contents'][0]
        self.assertIn('₹ (INR)', prompt_text)
        self.assertIn('"is_deficit": true', prompt_text)
        self.assertIn('"total_lent_open": 5000.0', prompt_text)
        self.assertIn('"total_borrowed_open": 8000.0', prompt_text)
        self.assertIn('Rahul', prompt_text)
        self.assertIn('Priya', prompt_text)


class AuditAPITests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='alice', email='alice@example.com', password='password123'
        )
        self.other_user = User.objects.create_user(
            username='bob', email='bob@example.com', password='password123'
        )
        self.generate_url = reverse('audit-generate')
        self.latest_url = reverse('audit-latest')

    def test_unauthenticated_rejected(self):
        self.assertEqual(self.client.post(self.generate_url, {}, format='json').status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(self.client.get(self.latest_url).status_code, status.HTTP_401_UNAUTHORIZED)

    def test_latest_returns_404_when_empty(self):
        self.client.force_authenticate(user=self.user)
        response = self.client.get(self.latest_url)
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    @patch('expenses.views.generate_monthly_audit')
    def test_generate_and_fetch_latest_audit(self, mock_audit):
        mock_audit.return_value = {
            'executive_summary': 'Spending remained stable with one subscription to review.',
            'flags': [
                {
                    'severity': 'low',
                    'flag_type': 'subscription_creep',
                    'title': 'Recurring streaming charge',
                    'description': 'Monthly subscription detected.',
                    'related_merchant': 'StreamFlix',
                    'amount_involved': 499.0,
                }
            ],
        }
        AuditReport.objects.create(
            user=self.other_user,
            month=date(2026, 12, 1),
            summary_text='Other user report',
            flags_json=[],
        )

        self.client.force_authenticate(user=self.user)
        bad_resp = self.client.post(self.generate_url, {'month': '2026-13'}, format='json')
        self.assertEqual(bad_resp.status_code, status.HTTP_400_BAD_REQUEST)

        gen_resp = self.client.post(self.generate_url, {'month': '2026-11'}, format='json')
        self.assertEqual(gen_resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(gen_resp.data['month'], '2026-11-01')
        self.assertEqual(gen_resp.data['summary_text'], mock_audit.return_value['executive_summary'])
        self.assertEqual(len(gen_resp.data['flags_json']), 1)
        self.assertIn('generated_at', gen_resp.data)

        # Default current month when body omits month
        default_resp = self.client.post(self.generate_url, {}, format='json')
        self.assertEqual(default_resp.status_code, status.HTTP_201_CREATED)
        today = timezone.localdate()
        self.assertEqual(default_resp.data['month'], f'{today.year:04d}-{today.month:02d}-01')

        latest_resp = self.client.get(self.latest_url)
        self.assertEqual(latest_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(latest_resp.data['id'], default_resp.data['id'])

    @patch('expenses.views.generate_monthly_audit', side_effect=AuditGenerationError('Audit failed'))
    def test_audit_generation_error_returns_422(self, _mock_audit):
        self.client.force_authenticate(user=self.user)
        response = self.client.post(self.generate_url, {'month': '2026-12'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_422_UNPROCESSABLE_ENTITY)
        self.assertIn('Audit failed', response.data['detail'])


class IncomeAndDebtAPITests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='alice', email='alice@example.com', password='password123'
        )
        self.other_user = User.objects.create_user(
            username='bob', email='bob@example.com', password='password123'
        )
        self.income_url = reverse('income-list')
        self.debt_url = reverse('debt-list')
        self.cashflow_summary_url = reverse('cashflow-summary')
        self.expense_summary_url = reverse('expense-summary')

    def test_income_crud_filtering_and_isolation(self):
        self.assertEqual(self.client.get(self.income_url).status_code, status.HTTP_401_UNAUTHORIZED)

        Income.objects.create(
            user=self.other_user,
            source='Bob Bonus',
            amount=Decimal('9000.00'),
            category='Salary',
            date=date(2026, 12, 1),
        )

        self.client.force_authenticate(user=self.user)
        create_resp = self.client.post(
            self.income_url,
            {
                'source': 'December Salary',
                'amount': '75000.00',
                'category': 'Salary',
                'date': '2026-12-01',
                'notes': 'Monthly payroll',
            },
            format='json',
        )
        self.assertEqual(create_resp.status_code, status.HTTP_201_CREATED)

        self.client.post(
            self.income_url,
            {
                'source': 'Design Retainer',
                'amount': '15000.00',
                'category': 'Freelance',
                'date': '2026-11-15',
            },
            format='json',
        )

        all_resp = self.client.get(self.income_url, {'month': 'all'})
        self.assertEqual(len(all_resp.data), 2)

        dec_resp = self.client.get(self.income_url, {'month': '2026-12', 'category': 'Salary'})
        self.assertEqual(len(dec_resp.data), 1)
        self.assertEqual(dec_resp.data[0]['source'], 'December Salary')

    def test_debt_create_settle_and_cashflow_summary(self):
        self.client.force_authenticate(user=self.user)

        lent_resp = self.client.post(
            self.debt_url,
            {
                'direction': 'LENT',
                'counterparty': 'Rohan',
                'amount': '4000.00',
                'date': '2026-11-20',
                'due_date': '2026-12-10',
                'notes': 'Dinner split',
            },
            format='json',
        )
        self.assertEqual(lent_resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(lent_resp.data['status'], 'OPEN')
        self.assertEqual(Decimal(str(lent_resp.data['remaining_amount'])), Decimal('4000.00'))

        borrowed_resp = self.client.post(
            self.debt_url,
            {
                'direction': 'BORROWED',
                'counterparty': 'Vikram',
                'amount': '2500.00',
                'date': '2026-11-25',
            },
            format='json',
        )
        self.assertEqual(borrowed_resp.status_code, status.HTTP_201_CREATED)

        # Partial settlement on LENT
        settle_url = reverse('debt-settle', args=[lent_resp.data['id']])
        partial_resp = self.client.post(settle_url, {'amount': '1500.00'}, format='json')
        self.assertEqual(partial_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(partial_resp.data['status'], 'PARTIAL')
        self.assertEqual(Decimal(str(partial_resp.data['remaining_amount'])), Decimal('2500.00'))

        # Over-settlement rejected
        over_resp = self.client.post(settle_url, {'amount': '3000.00'}, format='json')
        self.assertEqual(over_resp.status_code, status.HTTP_400_BAD_REQUEST)

        # Income + Expense in Dec 2026 for cashflow summary
        Income.objects.create(
            user=self.user,
            source='Salary',
            amount=Decimal('20000.00'),
            category='Salary',
            date=date(2026, 12, 1),
        )
        Expense.objects.create(
            user=self.user,
            merchant='Rent',
            amount=Decimal('12000.00'),
            category='Utilities',
            date=date(2026, 12, 1),
        )

        summary_resp = self.client.get(self.cashflow_summary_url, {'month': '2026-12'})
        self.assertEqual(summary_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(str(summary_resp.data['total_income'])), Decimal('20000.00'))
        self.assertEqual(Decimal(str(summary_resp.data['total_expense'])), Decimal('12000.00'))
        self.assertEqual(Decimal(str(summary_resp.data['net_cashflow'])), Decimal('8000.00'))
        self.assertEqual(summary_resp.data['savings_rate'], 40.0)
        self.assertEqual(Decimal(str(summary_resp.data['total_lent_open'])), Decimal('2500.00'))
        self.assertEqual(Decimal(str(summary_resp.data['total_borrowed_open'])), Decimal('2500.00'))

        # Full settlement without payload settles remaining balance
        full_resp = self.client.post(settle_url, {}, format='json')
        self.assertEqual(full_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(full_resp.data['status'], 'SETTLED')
        self.assertEqual(Decimal(str(full_resp.data['remaining_amount'])), Decimal('0.00'))

        # Already settled rejected
        repeat_resp = self.client.post(settle_url, {}, format='json')
        self.assertEqual(repeat_resp.status_code, status.HTTP_400_BAD_REQUEST)

        # Expense summary endpoint returns matching cashflow fields
        exp_summary = self.client.get(self.expense_summary_url, {'month': '2026-12'})
        self.assertEqual(Decimal(str(exp_summary.data['total_lent_open'])), Decimal('0.00'))


class GoogleSheetsSyncTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='alice', email='alice@example.com', password='password123'
        )
        self.integration = UserGoogleIntegration.objects.create(
            user=self.user,
            google_email='alice@gmail.com',
            access_token='token-1',
            refresh_token='refresh-1',
            spreadsheet_id='sheet-123',
            spreadsheet_url='https://docs.google.com/spreadsheets/d/sheet-123',
            sync_enabled=True,
        )

    @patch('expenses.services.google_sheets.gspread.authorize')
    def test_create_user_ledger_sheet_configures_three_tabs(self, mock_authorize):
        mock_client = MagicMock()
        mock_authorize.return_value = mock_client

        expenses_ws = MagicMock()
        income_ws = MagicMock()
        debts_ws = MagicMock()
        spreadsheet = MagicMock()
        spreadsheet.id = 'new-sheet-id'
        spreadsheet.url = 'https://docs.google.com/spreadsheets/d/new-sheet-id'
        spreadsheet.sheet1 = expenses_ws
        spreadsheet.add_worksheet.side_effect = [income_ws, debts_ws]
        mock_client.create.return_value = spreadsheet

        url = create_user_ledger_sheet(self.integration)
        self.assertEqual(url, spreadsheet.url)
        expenses_ws.update_title.assert_called_once_with('Expenses')
        expenses_ws.format.assert_called_once_with('A1:I1', {'textFormat': {'bold': True}})
        income_ws.format.assert_called_once_with('A1:G1', {'textFormat': {'bold': True}})
        debts_ws.format.assert_called_once_with('A1:K1', {'textFormat': {'bold': True}})

    @patch('expenses.services.google_sheets.gspread.authorize')
    @patch('expenses.services.google_sheets.Credentials')
    def test_expired_credentials_refresh_and_persist(self, mock_creds_cls, mock_authorize):
        mock_creds = MagicMock()
        mock_creds.expired = True
        mock_creds.refresh_token = 'refresh-1'
        mock_creds.token = 'refreshed-access-token'
        mock_creds.expiry = None
        mock_creds_cls.return_value = mock_creds

        _get_gspread_client(self.integration)
        mock_creds.refresh.assert_called_once()
        self.integration.refresh_from_db()
        self.assertEqual(self.integration.access_token, 'refreshed-access-token')
        mock_authorize.assert_called_once_with(mock_creds)

    @patch('expenses.services.google_sheets.gspread.authorize')
    def test_non_blocking_sync_on_google_failure(self, mock_authorize):
        mock_authorize.side_effect = RuntimeError('Google Sheets outage')
        self.client.force_authenticate(user=self.user)

        exp_resp = self.client.post(
            reverse('expense-list'),
            {
                'merchant': 'Fresh Mart',
                'amount': '120.00',
                'category': 'Groceries',
                'date': '2026-12-01',
                'items': [{'name': 'Milk', 'quantity': 2, 'unit_price': '60.00'}],
            },
            format='json',
        )
        self.assertEqual(exp_resp.status_code, status.HTTP_201_CREATED)

        inc_resp = self.client.post(
            reverse('income-list'),
            {
                'source': 'Bonus',
                'amount': '5000.00',
                'category': 'Salary',
                'date': '2026-12-01',
            },
            format='json',
        )
        self.assertEqual(inc_resp.status_code, status.HTTP_201_CREATED)

        debt_resp = self.client.post(
            reverse('debt-list'),
            {
                'direction': 'LENT',
                'counterparty': 'Aman',
                'amount': '1000.00',
                'date': '2026-12-01',
            },
            format='json',
        )
        self.assertEqual(debt_resp.status_code, status.HTTP_201_CREATED)

        settle_resp = self.client.post(
            reverse('debt-settle', args=[debt_resp.data['id']]),
            {},
            format='json',
        )
        self.assertEqual(settle_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(settle_resp.data['status'], 'SETTLED')

    @patch('expenses.services.google_sheets.gspread.authorize')
    def test_sync_skipped_when_disabled_and_runs_when_enabled(self, mock_authorize):
        mock_client = MagicMock()
        mock_ws = MagicMock()
        mock_client.open_by_key.return_value.worksheet.return_value = mock_ws
        mock_authorize.return_value = mock_client

        expense = Expense.objects.create(
            user=self.user,
            merchant='Cafe',
            amount=Decimal('250.00'),
            category='Food',
            date=date(2026, 12, 1),
        )

        self.integration.sync_enabled = False
        self.integration.save(update_fields=['sync_enabled'])
        sync_expense_to_sheet(expense)
        mock_ws.append_row.assert_not_called()

        self.integration.sync_enabled = True
        self.integration.save(update_fields=['sync_enabled'])
        sync_expense_to_sheet(expense)
        mock_ws.append_row.assert_called_once()
        self.integration.refresh_from_db()
        self.assertIsNotNone(self.integration.last_synced_at)
