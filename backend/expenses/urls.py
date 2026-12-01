from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    CashflowSummaryView,
    DebtRecordViewSet,
    ExpenseViewSet,
    ExtractReceiptView,
    GenerateAuditView,
    IncomeViewSet,
    LatestAuditView,
)

router = DefaultRouter()
router.register(r'expenses', ExpenseViewSet, basename='expense')
router.register(r'income', IncomeViewSet, basename='income')
router.register(r'debts', DebtRecordViewSet, basename='debt')

urlpatterns = [
    path('receipts/extract/', ExtractReceiptView.as_view(), name='receipt-extract'),
    path('cashflow/summary/', CashflowSummaryView.as_view(), name='cashflow-summary'),
    path('audit/generate/', GenerateAuditView.as_view(), name='audit-generate'),
    path('audit/latest/', LatestAuditView.as_view(), name='audit-latest'),
    path('', include(router.urls)),
]
