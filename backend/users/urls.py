from django.urls import path
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from .views import (
    GoogleAuthCallbackView,
    GoogleAuthURLView,
    GoogleIntegrationStatusView,
    GoogleIntegrationToggleView,
    GoogleProvisionSheetView,
    RegisterView,
)

urlpatterns = [
    path('register/', RegisterView.as_view(), name='auth-register'),
    path('token/', TokenObtainPairView.as_view(), name='token-obtain-pair'),
    path('token/refresh/', TokenRefreshView.as_view(), name='token-refresh'),
    path('google/url/', GoogleAuthURLView.as_view(), name='google-auth-url'),
    path('google/callback/', GoogleAuthCallbackView.as_view(), name='google-auth-callback'),
    path('google/status/', GoogleIntegrationStatusView.as_view(), name='google-status'),
    path('google/toggle/', GoogleIntegrationToggleView.as_view(), name='google-toggle'),
    path('google/provision/', GoogleProvisionSheetView.as_view(), name='google-provision'),
]
