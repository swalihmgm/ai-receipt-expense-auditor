from datetime import timezone as dt_timezone
import logging
import os
import re

from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils import timezone
from google_auth_oauthlib.flow import Flow
import requests as http_requests
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from expenses.services.google_sheets import GOOGLE_SCOPES, create_user_ledger_sheet

from .models import UserGoogleIntegration
from .serializers import RegisterSerializer

logger = logging.getLogger(__name__)
User = get_user_model()


def _build_google_oauth_flow() -> Flow:
    """Create a configured Google OAuth 2.0 Flow from Django settings."""
    client_id = settings.GOOGLE_CLIENT_ID
    client_secret = settings.GOOGLE_CLIENT_SECRET
    if not client_id or not client_secret:
        raise ValueError(
            'Google Sign-In is not configured yet. Add GOOGLE_CLIENT_ID and '
            'GOOGLE_CLIENT_SECRET to backend/.env.'
        )

    client_config = {
        'web': {
            'client_id': client_id,
            'client_secret': client_secret,
            'auth_uri': 'https://accounts.google.com/o/oauth2/auth',
            'token_uri': 'https://oauth2.googleapis.com/token',
        }
    }
    return Flow.from_client_config(
        client_config,
        scopes=GOOGLE_SCOPES,
        redirect_uri=settings.GOOGLE_REDIRECT_URI,
        autogenerate_code_verifier=False,
    )


def _generate_unique_username(email: str, full_name: str = '') -> str:
    """Generate a unique Django username from a Google profile."""
    raw_base = (email.split('@')[0] or full_name or 'user').lower()
    base = re.sub(r'[^a-z0-9._-]', '', raw_base)[:24] or 'user'
    candidate = base
    suffix = 1
    while User.objects.filter(username=candidate).exists():
        suffix += 1
        candidate = f'{base[:20]}_{suffix}'
    return candidate


def _serialize_google_status(integration: UserGoogleIntegration | None) -> dict:
    if not integration:
        return {
            'connected': False,
            'sheet_ready': False,
            'google_email': None,
            'spreadsheet_url': None,
            'sync_enabled': False,
            'last_synced_at': None,
        }
    return {
        'connected': True,
        'sheet_ready': bool(integration.spreadsheet_url),
        'google_email': integration.google_email,
        'spreadsheet_url': integration.spreadsheet_url or None,
        'sync_enabled': integration.sync_enabled,
        'last_synced_at': (
            integration.last_synced_at.isoformat() if integration.last_synced_at else None
        ),
    }


class RegisterView(generics.CreateAPIView):
    """Register a new user account."""

    serializer_class = RegisterSerializer
    permission_classes = [permissions.AllowAny]


class GoogleAuthURLView(APIView):
    """Generate a Google OAuth 2.0 consent URL with offline Drive access."""

    permission_classes = [permissions.AllowAny]

    def get(self, request):
        try:
            flow = _build_google_oauth_flow()
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

        auth_url, _ = flow.authorization_url(
            access_type='offline',
            prompt='consent',
            include_granted_scopes='true',
        )
        return Response({'auth_url': auth_url}, status=status.HTTP_200_OK)


class GoogleAuthCallbackView(APIView):
    """Exchange a Google OAuth code for tokens, provision ledger Sheet, and issue JWT."""

    permission_classes = [permissions.AllowAny]

    def post(self, request):
        code = request.data.get('code') if isinstance(request.data, dict) else None
        if not code or not isinstance(code, str) or not code.strip():
            return Response(
                {'detail': 'Authorization code is required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            flow = _build_google_oauth_flow()
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

        os.environ.setdefault('OAUTHLIB_RELAX_TOKEN_SCOPE', '1')
        try:
            flow.fetch_token(code=code.strip())
            creds = flow.credentials
            profile_resp = http_requests.get(
                'https://www.googleapis.com/oauth2/v2/userinfo',
                headers={'Authorization': f'Bearer {creds.token}'},
                timeout=10,
            )
            profile_resp.raise_for_status()
            profile = profile_resp.json()
        except Exception:
            logger.exception('Google OAuth token exchange or profile fetch failed')
            return Response(
                {'detail': 'Google sign-in could not be completed. Please try again.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        google_email = (profile.get('email') or '').strip().lower()
        if not google_email:
            return Response(
                {'detail': 'Google account did not provide an email address.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if request.user and request.user.is_authenticated:
            user = request.user
        else:
            user = User.objects.filter(email__iexact=google_email).first()
            if not user:
                full_name = (profile.get('name') or '').strip()
                first_name = full_name.split(' ')[0][:30] if full_name else ''
                user = User(
                    username=_generate_unique_username(google_email, full_name),
                    email=google_email,
                    first_name=first_name,
                )
                user.set_unusable_password()
                user.save()

        expiry = creds.expiry
        if expiry and timezone.is_naive(expiry):
            expiry = expiry.replace(tzinfo=dt_timezone.utc)

        existing = UserGoogleIntegration.objects.filter(user=user).first()
        refresh_token = creds.refresh_token or (existing.refresh_token if existing else '')

        integration, _ = UserGoogleIntegration.objects.update_or_create(
            user=user,
            defaults={
                'google_email': google_email,
                'access_token': creds.token,
                'refresh_token': refresh_token,
                'token_expiry': expiry,
            },
        )

        if not integration.spreadsheet_id:
            try:
                create_user_ledger_sheet(integration)
            except Exception:
                logger.exception('Failed to provision initial Google Sheet for user=%s', user.pk)

        jwt_refresh = RefreshToken.for_user(user)
        return Response(
            {
                'access': str(jwt_refresh.access_token),
                'refresh': str(jwt_refresh),
                'user': {
                    'id': user.id,
                    'username': user.username,
                    'email': user.email,
                },
                'spreadsheet_url': integration.spreadsheet_url or None,
            },
            status=status.HTTP_200_OK,
        )


class GoogleIntegrationStatusView(APIView):
    """Return the authenticated user's Google Sheet sync status."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        integration = UserGoogleIntegration.objects.filter(user=request.user).first()
        return Response(_serialize_google_status(integration), status=status.HTTP_200_OK)


class GoogleIntegrationToggleView(APIView):
    """Toggle sync_enabled on the authenticated user's Google integration."""

    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request):
        integration = UserGoogleIntegration.objects.filter(user=request.user).first()
        if not integration:
            return Response(
                {'detail': 'No Google account is connected yet.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        explicit_value = (
            request.data.get('sync_enabled') if isinstance(request.data, dict) else None
        )
        if isinstance(explicit_value, bool):
            integration.sync_enabled = explicit_value
        else:
            integration.sync_enabled = not integration.sync_enabled

        integration.save(update_fields=['sync_enabled'])
        return Response(_serialize_google_status(integration), status=status.HTTP_200_OK)


class GoogleProvisionSheetView(APIView):
    """Create the user's Google Sheet if Google Drive permission was granted."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        integration = UserGoogleIntegration.objects.filter(user=request.user).first()
        if not integration:
            return Response(
                {'detail': 'No Google account is connected yet.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        if integration.spreadsheet_id and integration.spreadsheet_url:
            return Response(_serialize_google_status(integration), status=status.HTTP_200_OK)

        try:
            create_user_ledger_sheet(integration)
        except Exception as exc:
            logger.exception('Sheet provisioning failed for user=%s', request.user.pk)
            msg = str(exc).lower()
            if 'insufficient authentication scopes' in msg or '403' in msg:
                return Response(
                    {
                        'detail': (
                            'Google Drive permission was not granted. Click Reconnect Google Drive '
                            'and check the Google Drive permission box on the consent screen.'
                        )
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )
            return Response(
                {'detail': 'Unable to create your Google Sheet right now. Please try again.'},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        return Response(_serialize_google_status(integration), status=status.HTTP_200_OK)
