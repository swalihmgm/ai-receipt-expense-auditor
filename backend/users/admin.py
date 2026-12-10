from django.contrib import admin

from .models import UserGoogleIntegration


@admin.register(UserGoogleIntegration)
class UserGoogleIntegrationAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'google_email', 'sync_enabled', 'last_synced_at')
    list_filter = ('sync_enabled', 'last_synced_at')
    search_fields = ('user__username', 'google_email', 'spreadsheet_id')
