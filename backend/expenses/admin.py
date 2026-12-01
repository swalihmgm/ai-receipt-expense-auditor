from django.contrib import admin

from .models import AuditReport, DebtRecord, Expense, ExpenseItem, Income, ReceiptUpload


class ExpenseItemInline(admin.TabularInline):
    model = ExpenseItem
    extra = 0


@admin.register(ReceiptUpload)
class ReceiptUploadAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'uploaded_at')
    list_filter = ('uploaded_at',)
    search_fields = ('user__username', 'raw_text')


@admin.register(Expense)
class ExpenseAdmin(admin.ModelAdmin):
    list_display = ('id', 'merchant', 'amount', 'currency', 'category', 'date', 'user', 'is_ai_verified')
    list_filter = ('category', 'currency', 'is_ai_verified', 'date')
    search_fields = ('merchant', 'user__username')
    inlines = [ExpenseItemInline]


@admin.register(ExpenseItem)
class ExpenseItemAdmin(admin.ModelAdmin):
    list_display = ('id', 'expense', 'name', 'quantity', 'unit_price')
    search_fields = ('name', 'expense__merchant')


@admin.register(AuditReport)
class AuditReportAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'month', 'generated_at')
    list_filter = ('month', 'generated_at')
    search_fields = ('user__username', 'summary_text')


@admin.register(Income)
class IncomeAdmin(admin.ModelAdmin):
    list_display = ('id', 'source', 'amount', 'currency', 'category', 'date', 'user')
    list_filter = ('category', 'currency', 'date')
    search_fields = ('source', 'user__username')


@admin.register(DebtRecord)
class DebtRecordAdmin(admin.ModelAdmin):
    list_display = (
        'id',
        'direction',
        'counterparty',
        'amount',
        'settled_amount',
        'status',
        'date',
        'due_date',
        'user',
    )
    list_filter = ('direction', 'status', 'currency', 'date')
    search_fields = ('counterparty', 'user__username')
