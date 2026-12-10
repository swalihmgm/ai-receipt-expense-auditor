from django.conf import settings
from django.db import models


class UserGoogleIntegration(models.Model):
    """Stores Google OAuth credentials and target Google Sheet metadata for a user."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='google_integration',
    )
    google_email = models.EmailField()
    access_token = models.TextField()
    refresh_token = models.TextField(blank=True)
    token_expiry = models.DateTimeField(null=True, blank=True)
    spreadsheet_id = models.CharField(max_length=255, blank=True)
    spreadsheet_url = models.URLField(blank=True)
    sync_enabled = models.BooleanField(default=True)
    last_synced_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f'{self.user} ({self.google_email})'
