from datetime import datetime, timezone as dt_timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from .models import UserGoogleIntegration

User = get_user_model()


class AuthTests(APITestCase):
    def test_register_and_jwt_flow(self):
        register_url = reverse('auth-register')
        response = self.client.post(
            register_url,
            {
                'username': 'alice',
                'email': 'alice@example.com',
                'password': 'strong-password-123',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['username'], 'alice')
        self.assertEqual(response.data['email'], 'alice@example.com')
        self.assertNotIn('password', response.data)

        user = User.objects.get(username='alice')
        self.assertTrue(user.check_password('strong-password-123'))
        self.assertNotEqual(user.password, 'strong-password-123')

        token_url = reverse('token-obtain-pair')
        token_resp = self.client.post(
            token_url,
            {'username': 'alice', 'password': 'strong-password-123'},
            format='json',
        )
        self.assertEqual(token_resp.status_code, status.HTTP_200_OK)
        self.assertIn('access', token_resp.data)
        self.assertIn('refresh', token_resp.data)

        refresh_url = reverse('token-refresh')
        refresh_resp = self.client.post(
            refresh_url,
            {'refresh': token_resp.data['refresh']},
            format='json',
        )
        self.assertEqual(refresh_resp.status_code, status.HTTP_200_OK)
        self.assertIn('access', refresh_resp.data)


class GoogleOAuthTests(APITestCase):
    def setUp(self):
        self.auth_url_endpoint = reverse('google-auth-url')
        self.callback_endpoint = reverse('google-auth-callback')
        self.status_endpoint = reverse('google-status')
        self.toggle_endpoint = reverse('google-toggle')

    @override_settings(GOOGLE_CLIENT_ID='', GOOGLE_CLIENT_SECRET='')
    def test_google_url_returns_503_when_unconfigured(self):
        response = self.client.get(self.auth_url_endpoint)
        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)

    @override_settings(
        GOOGLE_CLIENT_ID='client-id',
        GOOGLE_CLIENT_SECRET='client-secret',
        GOOGLE_REDIRECT_URI='http://localhost:5173/auth/google/callback',
    )
    def test_google_url_contains_offline_and_consent(self):
        response = self.client.get(self.auth_url_endpoint)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        auth_url = response.data['auth_url']
        self.assertIn('access_type=offline', auth_url)
        self.assertIn('prompt=consent', auth_url)
        self.assertIn('drive.file', auth_url)
        self.assertNotIn('code_challenge=', auth_url)

    @override_settings(
        GOOGLE_CLIENT_ID='client-id',
        GOOGLE_CLIENT_SECRET='client-secret',
        GOOGLE_REDIRECT_URI='http://localhost:5173/auth/google/callback',
    )
    @patch('users.views.create_user_ledger_sheet')
    @patch('users.views.http_requests.get')
    @patch('users.views.Flow.from_client_config')
    def test_google_callback_creates_user_sheet_and_jwt(
        self, mock_flow_cls, mock_profile_get, mock_create_sheet
    ):
        mock_flow = MagicMock()
        mock_flow.credentials = SimpleNamespace(
            token='access-123',
            refresh_token='refresh-456',
            expiry=datetime(2026, 12, 1, 20, 0, tzinfo=dt_timezone.utc),
        )
        mock_flow_cls.return_value = mock_flow

        mock_profile_resp = MagicMock()
        mock_profile_resp.json.return_value = {
            'email': 'swalih@gmail.com',
            'name': 'Swalih Test',
        }
        mock_profile_get.return_value = mock_profile_resp

        def fake_create_sheet(integration):
            integration.spreadsheet_id = 'sheet-id-1'
            integration.spreadsheet_url = 'https://docs.google.com/spreadsheets/d/sheet-id-1'
            integration.save(update_fields=['spreadsheet_id', 'spreadsheet_url'])
            return integration.spreadsheet_url

        mock_create_sheet.side_effect = fake_create_sheet

        resp = self.client.post(self.callback_endpoint, {'code': 'auth-code-xyz'}, format='json')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertIn('access', resp.data)
        self.assertIn('refresh', resp.data)
        self.assertEqual(resp.data['user']['email'], 'swalih@gmail.com')
        self.assertEqual(
            resp.data['spreadsheet_url'],
            'https://docs.google.com/spreadsheets/d/sheet-id-1',
        )

        user = User.objects.get(email='swalih@gmail.com')
        integration = UserGoogleIntegration.objects.get(user=user)
        self.assertEqual(integration.refresh_token, 'refresh-456')
        self.assertTrue(integration.sync_enabled)

        # Authenticated status & toggle endpoints
        self.client.force_authenticate(user=user)
        status_resp = self.client.get(self.status_endpoint)
        self.assertEqual(status_resp.status_code, status.HTTP_200_OK)
        self.assertTrue(status_resp.data['connected'])
        self.assertTrue(status_resp.data['sync_enabled'])

        toggle_resp = self.client.patch(self.toggle_endpoint, {}, format='json')
        self.assertEqual(toggle_resp.status_code, status.HTTP_200_OK)
        self.assertFalse(toggle_resp.data['sync_enabled'])

    def test_status_disconnected_and_toggle_404(self):
        user = User.objects.create_user(username='plain', email='p@example.com', password='pw123456')
        self.client.force_authenticate(user=user)
        status_resp = self.client.get(self.status_endpoint)
        self.assertEqual(status_resp.status_code, status.HTTP_200_OK)
        self.assertFalse(status_resp.data['connected'])

        toggle_resp = self.client.patch(self.toggle_endpoint, {}, format='json')
        self.assertEqual(toggle_resp.status_code, status.HTTP_404_NOT_FOUND)
