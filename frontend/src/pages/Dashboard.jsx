import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  CheckCircle2,
  PenLine,
  Plus,
  Receipt,
  Search,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import api from '../api/axios';
import ExpenseTable from '../components/ExpenseTable';
import ManualExpenseForm from '../components/ManualExpenseForm';
import {
  CATEGORIES,
  extractApiError,
  formatCurrency,
  formatMonthLabel,
  getCurrentMonthParam,
} from '../utils/formatters';

export default function Dashboard() {
  const location = useLocation();
  const initialMonth = location.state?.month || getCurrentMonthParam();

  const [periodMode, setPeriodMode] = useState(() => (location.state?.month ? 'month' : 'all'));
  const [month, setMonth] = useState(initialMonth);
  const [bannerMessage, setBannerMessage] = useState(() => location.state?.savedMessage || '');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);

  const [expenses, setExpenses] = useState([]);
  const [summary, setSummary] = useState({
    month: 'all',
    total_spend: 0,
    total_expense: 0,
    total_income: 0,
    net_cashflow: 0,
    savings_rate: 0,
    total_lent_open: 0,
    total_borrowed_open: 0,
    transaction_count: 0,
    category_breakdown: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deletingId, setDeletingId] = useState(null);

  const activeMonthParam = periodMode === 'all' ? 'all' : month;

  const fetchDashboardData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const expenseParams = { month: activeMonthParam };
      if (selectedCategory !== 'All') {
        expenseParams.category = selectedCategory;
      }
      if (searchQuery.trim()) {
        expenseParams.search = searchQuery.trim();
      }

      const [expensesRes, summaryRes] = await Promise.all([
        api.get('expenses/', { params: expenseParams }),
        api.get('cashflow/summary/', { params: { month: activeMonthParam } }),
      ]);

      setExpenses(Array.isArray(expensesRes.data) ? expensesRes.data : []);
      setSummary(summaryRes.data);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load expenses right now.'));
    } finally {
      setLoading(false);
    }
  }, [activeMonthParam, selectedCategory, searchQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchDashboardData();
    }, 180);
    return () => clearTimeout(timer);
  }, [fetchDashboardData]);

  const handleDeleteExpense = async (expenseId) => {
    setDeletingId(expenseId);
    setError('');
    try {
      await api.delete(`expenses/${expenseId}/`);
      await fetchDashboardData();
    } catch (err) {
      setError(extractApiError(err, 'Could not delete the expense. Please try again.'));
    } finally {
      setDeletingId(null);
    }
  };

  const handleManualSaved = (savedExpense) => {
    setShowAddModal(false);
    setBannerMessage(
      savedExpense?.merchant
        ? `Saved "${savedExpense.merchant}" to your ledger.`
        : 'Expense saved to your ledger.',
    );
    const savedMonth = savedExpense?.date?.slice(0, 7);
    if (periodMode === 'month' && savedMonth && savedMonth !== month) {
      setMonth(savedMonth);
      return;
    }
    fetchDashboardData();
  };

  const displayCurrency = useMemo(() => {
    return expenses[0]?.currency || 'INR';
  }, [expenses]);

  const netCashflowValue = Number(summary?.net_cashflow ?? 0);
  const netCashflowPositive = netCashflowValue >= 0;

  const hasActiveFilters = selectedCategory !== 'All' || Boolean(searchQuery.trim());
  const periodLabel = periodMode === 'all' ? 'all time' : formatMonthLabel(month);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Expense Ledger</h1>
          <p className="page-subtitle">
            {periodMode === 'all'
              ? 'All-time overview of your verified receipts and manual transactions.'
              : `${formatMonthLabel(month)} overview of verified receipts and transactions.`}
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setShowAddModal(true)}
          >
            <PenLine size={15} />
            <span>Add Expense</span>
          </button>

          <Link to="/scan" className="btn btn-primary">
            <Plus size={16} />
            <span>Scan Receipt</span>
          </Link>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <section className="metrics-grid" aria-label="Financial summary metrics">
        <div className="card metric-card">
          <div className="metric-label">
            <span>Total Income</span>
            <ArrowDownLeft size={16} color="#059669" />
          </div>
          <div className="metric-value mono-num" style={{ color: '#059669' }}>
            {formatCurrency(summary.total_income, displayCurrency)}
          </div>
          <div className="metric-hint">
            Recorded inflow ({periodLabel})
          </div>
        </div>

        <div className="card metric-card">
          <div className="metric-label">
            <span>Total Spend</span>
            <Wallet size={16} color="#4F46E5" />
          </div>
          <div className="metric-value mono-num">
            {formatCurrency(summary.total_expense ?? summary.total_spend, displayCurrency)}
          </div>
          <div className="metric-hint">
            Across {summary.transaction_count}{' '}
            {summary.transaction_count === 1 ? 'transaction' : 'transactions'} ({periodLabel})
          </div>
        </div>

        <div className="card metric-card">
          <div className="metric-label">
            <span>Net Cash Flow</span>
            <TrendingUp size={16} color={netCashflowPositive ? '#059669' : '#DC2626'} />
          </div>
          <div
            className="metric-value mono-num"
            style={{ color: netCashflowPositive ? '#059669' : '#DC2626' }}
          >
            {netCashflowPositive ? '+' : '-'}
            {formatCurrency(Math.abs(netCashflowValue), displayCurrency)}
          </div>
          <div className="metric-hint mono-num">
            {Number(summary.total_income || 0) > 0
              ? `${summary.savings_rate}% savings rate`
              : 'Log income to calculate savings rate'}
          </div>
        </div>

        <Link
          to="/cashflow"
          state={{ tab: 'debts' }}
          className="card metric-card"
          style={{ textDecoration: 'none' }}
        >
          <div className="metric-label">
            <span>Net Debt Position</span>
            <ArrowLeftRight size={16} color="#475569" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: '13.5px' }}>
              <span style={{ color: '#475569' }}>To Receive</span>
              <span className="mono-num" style={{ fontWeight: 600, color: '#059669' }}>
                {formatCurrency(summary.total_lent_open, displayCurrency)}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: '13.5px' }}>
              <span style={{ color: '#475569' }}>To Repay</span>
              <span className="mono-num" style={{ fontWeight: 600, color: '#DC2626' }}>
                {formatCurrency(summary.total_borrowed_open, displayCurrency)}
              </span>
            </div>
          </div>
          <div className="metric-hint" style={{ color: '#4F46E5', fontWeight: 500 }}>
            Manage lent &amp; borrowed &rarr;
          </div>
        </Link>
      </section>

      {/* Filter Bar */}
      <section className="card filter-bar" aria-label="Filter expenses">
        <div className="filter-top-row">
          <div className="filter-controls-left">
            <div className="segmented-tabs" role="group" aria-label="Time period">
              <button
                type="button"
                className={`segmented-tab${periodMode === 'all' ? ' active' : ''}`}
                style={{ minHeight: 32, padding: '0 12px', fontSize: '12.5px' }}
                onClick={() => setPeriodMode('all')}
              >
                All Expenses
              </button>
              <button
                type="button"
                className={`segmented-tab${periodMode === 'month' ? ' active' : ''}`}
                style={{ minHeight: 32, padding: '0 12px', fontSize: '12.5px' }}
                onClick={() => setPeriodMode('month')}
              >
                By Month
              </button>
            </div>

            {periodMode === 'month' && (
              <input
                type="month"
                className="input month-input mono-num"
                aria-label="Filter by month"
                value={month}
                onChange={(e) => {
                  if (e.target.value) setMonth(e.target.value);
                }}
              />
            )}

            <div className="input-with-icon search-input-wrap">
              <span className="input-icon-left">
                <Search size={15} />
              </span>
              <input
                type="text"
                className="input has-left-icon has-right-icon"
                placeholder="Search by merchant name..."
                aria-label="Search merchant"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="input-action-right"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setSelectedCategory('All');
                setSearchQuery('');
              }}
            >
              Reset filters
            </button>
          )}
        </div>

        <div className="pill-row" role="group" aria-label="Category filter">
          {['All', ...CATEGORIES].map((cat) => (
            <button
              key={cat}
              type="button"
              className={`filter-pill${selectedCategory === cat ? ' active' : ''}`}
              onClick={() => setSelectedCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
      </section>

      {bannerMessage && (
        <div
          className="alert alert-success"
          role="status"
          style={{ marginBottom: 16, alignItems: 'center', justifyContent: 'space-between' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
            <span>{bannerMessage}</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setBannerMessage('')}
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {error && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
          <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="card card-padded" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="skeleton-line" style={{ width: '40%' }} />
          <div className="skeleton-line" style={{ width: '100%' }} />
          <div className="skeleton-line" style={{ width: '92%' }} />
          <div className="skeleton-line" style={{ width: '85%' }} />
        </div>
      ) : expenses.length === 0 ? (
        <div className="card empty-state">
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 10,
              backgroundColor: '#F1F5F9',
              color: '#475569',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Receipt size={22} />
          </div>
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>
            {hasActiveFilters
              ? 'No matching expenses found'
              : periodMode === 'all'
                ? 'No expenses recorded yet'
                : `No expenses recorded for ${formatMonthLabel(month)} yet`}
          </h2>
          <p style={{ margin: 0, fontSize: '13.5px', color: '#475569', maxWidth: 420 }}>
            {hasActiveFilters
              ? 'Try clearing the merchant search or switching back to all categories.'
              : 'Upload a receipt photo, paste a bank UPI alert, or add an expense manually.'}
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setSelectedCategory('All');
                setSearchQuery('');
              }}
            >
              Clear filters
            </button>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowAddModal(true)}
              >
                <PenLine size={15} />
                <span>Add Expense Manually</span>
              </button>
              <Link to="/scan" className="btn btn-primary">
                <Plus size={16} />
                <span>Scan Receipt or Paste SMS</span>
              </Link>
            </div>
          )}
        </div>
      ) : (
        <ExpenseTable
          expenses={expenses}
          onDelete={handleDeleteExpense}
          deletingId={deletingId}
        />
      )}

      {/* Manual Expense Entry Modal */}
      {showAddModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="manual-expense-title"
          onClick={() => setShowAddModal(false)}
        >
          <div
            className="modal-panel"
            style={{ maxWidth: 600 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h2 id="manual-expense-title" style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>
                  Add Expense Manually
                </h2>
                <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#64748B' }}>
                  Record a transaction directly without uploading a receipt or SMS.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowAddModal(false)}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              <ManualExpenseForm
                onSaved={handleManualSaved}
                onCancel={() => setShowAddModal(false)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
