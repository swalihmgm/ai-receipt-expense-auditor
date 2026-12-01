import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  HandCoins,
  Loader2,
  Plus,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../api/axios';
import {
  INCOME_CATEGORIES,
  extractApiError,
  formatCurrency,
  getCurrentMonthParam,
  getTodayIsoDate,
} from '../utils/formatters';

const DEBT_STATUS_STYLES = {
  OPEN: { bg: '#FEF2F2', border: '#FECACA', color: '#DC2626', label: 'Open' },
  PARTIAL: { bg: '#FFFBEB', border: '#FDE68A', color: '#D97706', label: 'Partial' },
  SETTLED: { bg: '#ECFDF5', border: '#A7F3D0', color: '#059669', label: 'Settled' },
};

export default function CashflowManager() {
  const location = useLocation();
  const [activeTab, setActiveTab] = useState(() =>
    location.state?.tab === 'debts' ? 'debts' : 'income',
  );

  const [bannerMessage, setBannerMessage] = useState('');
  const [error, setError] = useState('');

  // Income State
  const [incomes, setIncomes] = useState([]);
  const [incomeLoading, setIncomeLoading] = useState(true);
  const [incomePeriod, setIncomePeriod] = useState('all'); // 'all' | 'month'
  const [incomeMonth, setIncomeMonth] = useState(getCurrentMonthParam);
  const [incomeCategory, setIncomeCategory] = useState('All');
  const [incomeSearch, setIncomeSearch] = useState('');
  const [showIncomeForm, setShowIncomeForm] = useState(false);
  const [incomeSubmitting, setIncomeSubmitting] = useState(false);
  const [deletingIncomeId, setDeletingIncomeId] = useState(null);
  const [confirmDeleteIncomeId, setConfirmDeleteIncomeId] = useState(null);

  const [incSource, setIncSource] = useState('');
  const [incAmount, setIncAmount] = useState('');
  const [incCategory, setIncCategory] = useState('Salary');
  const [incDate, setIncDate] = useState(getTodayIsoDate);
  const [incNotes, setIncNotes] = useState('');
  const [incErrors, setIncErrors] = useState({});

  // Debt State
  const [debts, setDebts] = useState([]);
  const [debtLoading, setDebtLoading] = useState(true);
  const [debtDirectionFilter, setDebtDirectionFilter] = useState('ALL');
  const [debtStatusFilter, setDebtStatusFilter] = useState('ALL');
  const [showDebtForm, setShowDebtForm] = useState(false);
  const [debtSubmitting, setDebtSubmitting] = useState(false);
  const [deletingDebtId, setDeletingDebtId] = useState(null);
  const [confirmDeleteDebtId, setConfirmDeleteDebtId] = useState(null);

  const [debtDirection, setDebtDirection] = useState('LENT');
  const [debtCounterparty, setDebtCounterparty] = useState('');
  const [debtAmount, setDebtAmount] = useState('');
  const [debtDate, setDebtDate] = useState(getTodayIsoDate);
  const [debtDueDate, setDebtDueDate] = useState('');
  const [debtNotes, setDebtNotes] = useState('');
  const [debtErrors, setDebtErrors] = useState({});

  // Settlement Modal State
  const [settlingDebt, setSettlingDebt] = useState(null);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleSubmitting, setSettleSubmitting] = useState(false);
  const [settleError, setSettleError] = useState('');

  const fetchIncomes = useCallback(async () => {
    setIncomeLoading(true);
    try {
      const params = { month: incomePeriod === 'all' ? 'all' : incomeMonth };
      if (incomeCategory !== 'All') params.category = incomeCategory;
      if (incomeSearch.trim()) params.search = incomeSearch.trim();
      const { data } = await api.get('income/', { params });
      setIncomes(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load income records.'));
    } finally {
      setIncomeLoading(false);
    }
  }, [incomePeriod, incomeMonth, incomeCategory, incomeSearch]);

  const fetchDebts = useCallback(async () => {
    try {
      const params = {};
      if (debtDirectionFilter !== 'ALL') params.direction = debtDirectionFilter;
      if (debtStatusFilter !== 'ALL') params.status = debtStatusFilter;
      const { data } = await api.get('debts/', { params });
      setDebts(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load debt records.'));
    } finally {
      setDebtLoading(false);
    }
  }, [debtDirectionFilter, debtStatusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchIncomes();
    }, 150);
    return () => clearTimeout(timer);
  }, [fetchIncomes]);

  useEffect(() => {
    let cancelled = false;
    const params = {};
    if (debtDirectionFilter !== 'ALL') params.direction = debtDirectionFilter;
    if (debtStatusFilter !== 'ALL') params.status = debtStatusFilter;

    api
      .get('debts/', { params })
      .then(({ data }) => {
        if (!cancelled) setDebts(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (!cancelled) setError(extractApiError(err, 'Unable to load debt records.'));
      })
      .finally(() => {
        if (!cancelled) setDebtLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [debtDirectionFilter, debtStatusFilter]);

  const totalIncomeShown = useMemo(
    () => incomes.reduce((sum, item) => sum + Number(item.amount || 0), 0),
    [incomes],
  );

  const debtTotals = useMemo(() => {
    let lentOpen = 0;
    let borrowedOpen = 0;
    for (const d of debts) {
      if (d.status === 'SETTLED') continue;
      const rem = Number(d.remaining_amount ?? 0);
      if (d.direction === 'LENT') lentOpen += rem;
      else borrowedOpen += rem;
    }
    return { lentOpen, borrowedOpen };
  }, [debts]);

  const todayIso = getTodayIsoDate();

  const handleCreateIncome = async (e) => {
    e.preventDefault();
    setError('');
    const errs = {};
    if (!incSource.trim()) errs.source = 'Please enter an income source.';
    const amt = Number(incAmount);
    if (!incAmount || Number.isNaN(amt) || amt <= 0) errs.amount = 'Enter an amount greater than 0.';
    if (!incDate) errs.date = 'Select a date.';
    setIncErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setIncomeSubmitting(true);
    try {
      const { data } = await api.post('income/', {
        source: incSource.trim(),
        amount: amt.toFixed(2),
        currency: 'INR',
        category: incCategory,
        date: incDate,
        notes: incNotes.trim(),
      });
      setIncSource('');
      setIncAmount('');
      setIncNotes('');
      setShowIncomeForm(false);
      setBannerMessage(`Logged income from "${data.source}".`);
      await fetchIncomes();
    } catch (err) {
      setError(extractApiError(err, 'Unable to save income record.'));
    } finally {
      setIncomeSubmitting(false);
    }
  };

  const handleDeleteIncome = async (id) => {
    setDeletingIncomeId(id);
    setError('');
    try {
      await api.delete(`income/${id}/`);
      setConfirmDeleteIncomeId(null);
      await fetchIncomes();
    } catch (err) {
      setError(extractApiError(err, 'Could not delete income record.'));
    } finally {
      setDeletingIncomeId(null);
    }
  };

  const handleCreateDebt = async (e) => {
    e.preventDefault();
    setError('');
    const errs = {};
    if (!debtCounterparty.trim()) errs.counterparty = 'Enter a person or entity name.';
    const amt = Number(debtAmount);
    if (!debtAmount || Number.isNaN(amt) || amt <= 0) errs.amount = 'Enter an amount greater than 0.';
    if (!debtDate) errs.date = 'Select a date.';
    setDebtErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setDebtSubmitting(true);
    try {
      const { data } = await api.post('debts/', {
        direction: debtDirection,
        counterparty: debtCounterparty.trim(),
        amount: amt.toFixed(2),
        currency: 'INR',
        date: debtDate,
        due_date: debtDueDate || null,
        notes: debtNotes.trim(),
      });
      setDebtCounterparty('');
      setDebtAmount('');
      setDebtDueDate('');
      setDebtNotes('');
      setShowDebtForm(false);
      setBannerMessage(
        `${data.direction === 'LENT' ? 'Recorded receivable from' : 'Recorded payable to'} "${data.counterparty}".`,
      );
      await fetchDebts();
    } catch (err) {
      setError(extractApiError(err, 'Unable to save debt record.'));
    } finally {
      setDebtSubmitting(false);
    }
  };

  const handleDeleteDebt = async (id) => {
    setDeletingDebtId(id);
    setError('');
    try {
      await api.delete(`debts/${id}/`);
      setConfirmDeleteDebtId(null);
      await fetchDebts();
    } catch (err) {
      setError(extractApiError(err, 'Could not delete debt record.'));
    } finally {
      setDeletingDebtId(null);
    }
  };

  const openSettleModal = (debt) => {
    setSettlingDebt(debt);
    setSettleAmount(String(debt.remaining_amount));
    setSettleError('');
  };

  const handleSettleSubmit = async (e) => {
    e.preventDefault();
    if (!settlingDebt) return;
    setSettleError('');

    const amt = Number(settleAmount);
    const remaining = Number(settlingDebt.remaining_amount);
    if (!settleAmount || Number.isNaN(amt) || amt <= 0) {
      setSettleError('Enter a settlement amount greater than 0.');
      return;
    }
    if (amt > remaining) {
      setSettleError(`Amount cannot exceed remaining balance (${formatCurrency(remaining, settlingDebt.currency)}).`);
      return;
    }

    setSettleSubmitting(true);
    try {
      const { data } = await api.post(`debts/${settlingDebt.id}/settle/`, {
        amount: amt.toFixed(2),
      });
      setSettlingDebt(null);
      setBannerMessage(
        data.status === 'SETTLED'
          ? `Marked "${data.counterparty}" as settled.`
          : `Recorded partial settlement for "${data.counterparty}".`,
      );
      await fetchDebts();
    } catch (err) {
      setSettleError(extractApiError(err, 'Could not record settlement.'));
    } finally {
      setSettleSubmitting(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Income &amp; Debts</h1>
          <p className="page-subtitle">
            Track salary, freelance inflows, money lent, and repayments in one ledger.
          </p>
        </div>

        <div className="segmented-tabs" role="tablist" aria-label="Cashflow section">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'income'}
            className={`segmented-tab${activeTab === 'income' ? ' active' : ''}`}
            onClick={() => {
              setActiveTab('income');
              setError('');
            }}
          >
            <ArrowDownLeft size={15} />
            <span>Income Ledger</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'debts'}
            className={`segmented-tab${activeTab === 'debts' ? ' active' : ''}`}
            onClick={() => {
              setActiveTab('debts');
              setError('');
            }}
          >
            <HandCoins size={15} />
            <span>Debt Tracker</span>
          </button>
        </div>
      </div>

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

      {/* INCOME TAB */}
      {activeTab === 'income' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="metrics-grid-2" style={{ marginBottom: 0 }}>
            <div className="card metric-card">
              <div className="metric-label">
                <span>Total Income (Shown)</span>
                <Wallet size={16} color="#059669" />
              </div>
              <div className="metric-value mono-num" style={{ color: '#059669' }}>
                {formatCurrency(totalIncomeShown, 'INR')}
              </div>
              <div className="metric-hint">
                Across {incomes.length} {incomes.length === 1 ? 'entry' : 'entries'}
              </div>
            </div>

            <div className="card metric-card" style={{ justifyContent: 'space-between' }}>
              <div className="metric-label">
                <span>Record New Inflow</span>
                <ArrowDownLeft size={16} color="#4F46E5" />
              </div>
              <div style={{ fontSize: '13px', color: '#475569' }}>
                Log salary, client invoices, refunds, or investment payouts.
              </div>
              <div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setShowIncomeForm((prev) => !prev)}
                >
                  <Plus size={14} />
                  <span>{showIncomeForm ? 'Hide Income Form' : 'Log Income'}</span>
                </button>
              </div>
            </div>
          </div>

          {showIncomeForm && (
            <form className="card card-padded" onSubmit={handleCreateIncome} noValidate>
              <h2 style={{ margin: '0 0 14px', fontSize: '16px', fontWeight: 600 }}>
                Add Income Entry
              </h2>
              <div className="form-grid-2" style={{ marginBottom: 12 }}>
                <div className="field">
                  <label className="field-label" htmlFor="inc-source">
                    Source
                  </label>
                  <input
                    id="inc-source"
                    type="text"
                    className={`input${incErrors.source ? ' input-error' : ''}`}
                    placeholder="e.g. Monthly Salary, Freelance Client"
                    value={incSource}
                    onChange={(e) => setIncSource(e.target.value)}
                  />
                  {incErrors.source && <span className="field-error">{incErrors.source}</span>}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="inc-amount">
                    Amount (INR)
                  </label>
                  <input
                    id="inc-amount"
                    type="number"
                    step="0.01"
                    min="0"
                    className={`input mono-num${incErrors.amount ? ' input-error' : ''}`}
                    placeholder="0.00"
                    value={incAmount}
                    onChange={(e) => setIncAmount(e.target.value)}
                  />
                  {incErrors.amount && <span className="field-error">{incErrors.amount}</span>}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="inc-category">
                    Category
                  </label>
                  <select
                    id="inc-category"
                    className="select"
                    value={incCategory}
                    onChange={(e) => setIncCategory(e.target.value)}
                  >
                    {INCOME_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="inc-date">
                    Date Received
                  </label>
                  <input
                    id="inc-date"
                    type="date"
                    className={`input mono-num${incErrors.date ? ' input-error' : ''}`}
                    value={incDate}
                    onChange={(e) => setIncDate(e.target.value)}
                  />
                  {incErrors.date && <span className="field-error">{incErrors.date}</span>}
                </div>
              </div>

              <div className="field" style={{ marginBottom: 14 }}>
                <label className="field-label" htmlFor="inc-notes">
                  Notes (optional)
                </label>
                <input
                  id="inc-notes"
                  type="text"
                  className="input"
                  placeholder="Optional reference or payout note"
                  value={incNotes}
                  onChange={(e) => setIncNotes(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowIncomeForm(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={incomeSubmitting}>
                  {incomeSubmitting && <Loader2 size={15} className="spin" />}
                  <span>{incomeSubmitting ? 'Saving...' : 'Save Income'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Income Filter Bar */}
          <div className="card filter-bar" style={{ marginBottom: 0 }}>
            <div className="filter-top-row">
              <div className="filter-controls-left">
                <div className="segmented-tabs" role="group" aria-label="Income period">
                  <button
                    type="button"
                    className={`segmented-tab${incomePeriod === 'all' ? ' active' : ''}`}
                    style={{ minHeight: 32, padding: '0 12px', fontSize: '12.5px' }}
                    onClick={() => setIncomePeriod('all')}
                  >
                    All Months
                  </button>
                  <button
                    type="button"
                    className={`segmented-tab${incomePeriod === 'month' ? ' active' : ''}`}
                    style={{ minHeight: 32, padding: '0 12px', fontSize: '12.5px' }}
                    onClick={() => setIncomePeriod('month')}
                  >
                    By Month
                  </button>
                </div>

                {incomePeriod === 'month' && (
                  <input
                    type="month"
                    className="input month-input mono-num"
                    aria-label="Income month"
                    value={incomeMonth}
                    onChange={(e) => {
                      if (e.target.value) setIncomeMonth(e.target.value);
                    }}
                  />
                )}

                <div className="input-with-icon search-input-wrap">
                  <span className="input-icon-left">
                    <Search size={15} />
                  </span>
                  <input
                    type="text"
                    className="input has-left-icon"
                    placeholder="Search income source..."
                    value={incomeSearch}
                    onChange={(e) => setIncomeSearch(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="pill-row">
              {['All', ...INCOME_CATEGORIES].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`filter-pill${incomeCategory === cat ? ' active' : ''}`}
                  onClick={() => setIncomeCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {incomeLoading ? (
            <div className="card card-padded" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="skeleton-line" style={{ width: '45%' }} />
              <div className="skeleton-line" style={{ width: '95%' }} />
            </div>
          ) : incomes.length === 0 ? (
            <div className="card empty-state">
              <ArrowDownLeft size={24} color="#059669" />
              <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>
                No income records found
              </h2>
              <p style={{ margin: 0, fontSize: '13.5px', color: '#475569' }}>
                Log salary, freelance income, or refunds so the AI Auditor can compute your savings rate.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowIncomeForm(true)}
              >
                <Plus size={15} />
                <span>Log Income</span>
              </button>
            </div>
          ) : (
            <div className="card">
              <div className="ledger-table-wrap">
                <table className="ledger-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Source</th>
                      <th>Category</th>
                      <th className="text-right">Amount</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {incomes.map((inc) => (
                      <tr key={inc.id}>
                        <td className="mono-num" style={{ color: '#475569' }}>
                          {inc.date}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, color: '#0F172A' }}>{inc.source}</div>
                          {inc.notes && (
                            <div style={{ fontSize: '12px', color: '#64748B' }}>{inc.notes}</div>
                          )}
                        </td>
                        <td>
                          <span className="badge badge-manual">{inc.category}</span>
                        </td>
                        <td className="text-right mono-num" style={{ fontWeight: 600, color: '#059669' }}>
                          +{formatCurrency(inc.amount, inc.currency)}
                        </td>
                        <td className="text-right">
                          {confirmDeleteIncomeId === inc.id ? (
                            <div style={{ display: 'inline-flex', gap: 6 }}>
                              <button
                                type="button"
                                className="btn btn-danger-soft btn-sm"
                                disabled={deletingIncomeId === inc.id}
                                onClick={() => handleDeleteIncome(inc.id)}
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => setConfirmDeleteIncomeId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              aria-label={`Delete ${inc.source}`}
                              onClick={() => setConfirmDeleteIncomeId(inc.id)}
                            >
                              <Trash2 size={14} color="#64748B" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="ledger-mobile-list" style={{ padding: 12 }}>
                {incomes.map((inc) => (
                  <div key={inc.id} className="card mobile-expense-card" style={{ boxShadow: 'none' }}>
                    <div className="mobile-expense-top">
                      <div>
                        <div style={{ fontWeight: 600 }}>{inc.source}</div>
                        <div className="mono-num" style={{ fontSize: '12px', color: '#64748B' }}>
                          {inc.date}
                        </div>
                      </div>
                      <div className="mono-num" style={{ fontWeight: 600, color: '#059669' }}>
                        +{formatCurrency(inc.amount, inc.currency)}
                      </div>
                    </div>
                    <div className="mobile-expense-bottom">
                      <span className="badge badge-manual">{inc.category}</span>
                      {confirmDeleteIncomeId === inc.id ? (
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-danger-soft btn-sm"
                            onClick={() => handleDeleteIncome(inc.id)}
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setConfirmDeleteIncomeId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setConfirmDeleteIncomeId(inc.id)}
                        >
                          <Trash2 size={15} color="#64748B" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* DEBT TRACKER TAB */
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="metrics-grid-2" style={{ marginBottom: 0 }}>
            <div className="card metric-card">
              <div className="metric-label">
                <span>Money Lent (Receivable)</span>
                <ArrowUpRight size={16} color="#059669" />
              </div>
              <div className="metric-value mono-num" style={{ color: '#059669' }}>
                {formatCurrency(debtTotals.lentOpen, 'INR')}
              </div>
              <div className="metric-hint">Open balance owed back to you</div>
            </div>

            <div className="card metric-card">
              <div className="metric-label">
                <span>Money Borrowed (Payable)</span>
                <ArrowDownLeft size={16} color="#DC2626" />
              </div>
              <div className="metric-value mono-num" style={{ color: '#DC2626' }}>
                {formatCurrency(debtTotals.borrowedOpen, 'INR')}
              </div>
              <div className="metric-hint">Open balance you need to repay</div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {[
                { key: 'ALL', label: 'All Directions' },
                { key: 'LENT', label: 'Money Lent' },
                { key: 'BORROWED', label: 'Money Borrowed' },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  className={`filter-pill${debtDirectionFilter === opt.key ? ' active' : ''}`}
                  onClick={() => setDebtDirectionFilter(opt.key)}
                >
                  {opt.label}
                </button>
              ))}

              {['ALL', 'OPEN', 'PARTIAL', 'SETTLED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`filter-pill${debtStatusFilter === st ? ' active' : ''}`}
                  onClick={() => setDebtStatusFilter(st)}
                >
                  {st === 'ALL' ? 'All Statuses' : DEBT_STATUS_STYLES[st].label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setShowDebtForm((prev) => !prev)}
            >
              <Plus size={14} />
              <span>{showDebtForm ? 'Hide Debt Form' : 'Add Debt Record'}</span>
            </button>
          </div>

          {showDebtForm && (
            <form className="card card-padded" onSubmit={handleCreateDebt} noValidate>
              <h2 style={{ margin: '0 0 14px', fontSize: '16px', fontWeight: 600 }}>
                Add Lent / Borrowed Record
              </h2>

              <div style={{ marginBottom: 14 }}>
                <div className="segmented-tabs" role="group" aria-label="Debt direction">
                  <button
                    type="button"
                    className={`segmented-tab${debtDirection === 'LENT' ? ' active' : ''}`}
                    onClick={() => setDebtDirection('LENT')}
                  >
                    I Lent Money
                  </button>
                  <button
                    type="button"
                    className={`segmented-tab${debtDirection === 'BORROWED' ? ' active' : ''}`}
                    onClick={() => setDebtDirection('BORROWED')}
                  >
                    I Borrowed Money
                  </button>
                </div>
              </div>

              <div className="form-grid-2" style={{ marginBottom: 12 }}>
                <div className="field">
                  <label className="field-label" htmlFor="debt-counterparty">
                    {debtDirection === 'LENT' ? 'Lent To (Counterparty)' : 'Borrowed From (Counterparty)'}
                  </label>
                  <input
                    id="debt-counterparty"
                    type="text"
                    className={`input${debtErrors.counterparty ? ' input-error' : ''}`}
                    placeholder="e.g. Rahul, Priya, Roommate"
                    value={debtCounterparty}
                    onChange={(e) => setDebtCounterparty(e.target.value)}
                  />
                  {debtErrors.counterparty && (
                    <span className="field-error">{debtErrors.counterparty}</span>
                  )}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="debt-amount">
                    Amount (INR)
                  </label>
                  <input
                    id="debt-amount"
                    type="number"
                    step="0.01"
                    min="0"
                    className={`input mono-num${debtErrors.amount ? ' input-error' : ''}`}
                    placeholder="0.00"
                    value={debtAmount}
                    onChange={(e) => setDebtAmount(e.target.value)}
                  />
                  {debtErrors.amount && <span className="field-error">{debtErrors.amount}</span>}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="debt-date">
                    Date
                  </label>
                  <input
                    id="debt-date"
                    type="date"
                    className={`input mono-num${debtErrors.date ? ' input-error' : ''}`}
                    value={debtDate}
                    onChange={(e) => setDebtDate(e.target.value)}
                  />
                  {debtErrors.date && <span className="field-error">{debtErrors.date}</span>}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="debt-due">
                    Due Date (optional)
                  </label>
                  <input
                    id="debt-due"
                    type="date"
                    className="input mono-num"
                    value={debtDueDate}
                    onChange={(e) => setDebtDueDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="field" style={{ marginBottom: 14 }}>
                <label className="field-label" htmlFor="debt-notes">
                  Notes (optional)
                </label>
                <input
                  id="debt-notes"
                  type="text"
                  className="input"
                  placeholder="Reason or repayment terms"
                  value={debtNotes}
                  onChange={(e) => setDebtNotes(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowDebtForm(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={debtSubmitting}>
                  {debtSubmitting && <Loader2 size={15} className="spin" />}
                  <span>{debtSubmitting ? 'Saving...' : 'Save Debt Record'}</span>
                </button>
              </div>
            </form>
          )}

          {debtLoading ? (
            <div className="card card-padded" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="skeleton-line" style={{ width: '45%' }} />
              <div className="skeleton-line" style={{ width: '95%' }} />
            </div>
          ) : debts.length === 0 ? (
            <div className="card empty-state">
              <HandCoins size={24} color="#4F46E5" />
              <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>
                No debt records match this view
              </h2>
              <p style={{ margin: 0, fontSize: '13.5px', color: '#475569' }}>
                Track money lent to friends or short-term payables with due dates and settlement history.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowDebtForm(true)}
              >
                <Plus size={15} />
                <span>Add Debt Record</span>
              </button>
            </div>
          ) : (
            <div className="card">
              <div className="ledger-table-wrap">
                <table className="ledger-table">
                  <thead>
                    <tr>
                      <th>Counterparty</th>
                      <th>Type</th>
                      <th>Due Date</th>
                      <th>Status</th>
                      <th className="text-right">Remaining</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {debts.map((debt) => {
                      const statusMeta = DEBT_STATUS_STYLES[debt.status] || DEBT_STATUS_STYLES.OPEN;
                      const isOverdue =
                        debt.status !== 'SETTLED' && debt.due_date && debt.due_date < todayIso;
                      return (
                        <tr key={debt.id}>
                          <td>
                            <div style={{ fontWeight: 600, color: '#0F172A' }}>{debt.counterparty}</div>
                            <div className="mono-num" style={{ fontSize: '12px', color: '#64748B' }}>
                              Issued {debt.date} &bull; Total {formatCurrency(debt.amount, debt.currency)}
                            </div>
                            {debt.notes && (
                              <div style={{ fontSize: '12px', color: '#475569', marginTop: 2 }}>
                                {debt.notes}
                              </div>
                            )}
                          </td>
                          <td>
                            <span
                              className="badge"
                              style={
                                debt.direction === 'LENT'
                                  ? { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0', color: '#059669' }
                                  : { backgroundColor: '#FEF2F2', borderColor: '#FECACA', color: '#DC2626' }
                              }
                            >
                              {debt.direction === 'LENT' ? 'Lent (Receivable)' : 'Borrowed (Payable)'}
                            </span>
                          </td>
                          <td>
                            {debt.due_date ? (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                <span className="mono-num" style={{ color: isOverdue ? '#DC2626' : '#475569', fontWeight: isOverdue ? 600 : 400 }}>
                                  {debt.due_date}
                                </span>
                                {isOverdue && (
                                  <span className="badge badge-severity-high">
                                    <CalendarClock size={11} />
                                    <span>Overdue</span>
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span style={{ color: '#94A3B8' }}>—</span>
                            )}
                          </td>
                          <td>
                            <span
                              className="badge"
                              style={{
                                backgroundColor: statusMeta.bg,
                                borderColor: statusMeta.border,
                                color: statusMeta.color,
                              }}
                            >
                              {statusMeta.label}
                            </span>
                          </td>
                          <td className="text-right mono-num" style={{ fontWeight: 600 }}>
                            {formatCurrency(debt.remaining_amount, debt.currency)}
                          </td>
                          <td className="text-right">
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              {debt.status !== 'SETTLED' && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => openSettleModal(debt)}
                                >
                                  Record Settlement
                                </button>
                              )}

                              {confirmDeleteDebtId === debt.id ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-danger-soft btn-sm"
                                    disabled={deletingDebtId === debt.id}
                                    onClick={() => handleDeleteDebt(debt.id)}
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => setConfirmDeleteDebtId(null)}
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  aria-label={`Delete ${debt.counterparty}`}
                                  onClick={() => setConfirmDeleteDebtId(debt.id)}
                                >
                                  <Trash2 size={14} color="#64748B" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="ledger-mobile-list" style={{ padding: 12 }}>
                {debts.map((debt) => {
                  const statusMeta = DEBT_STATUS_STYLES[debt.status] || DEBT_STATUS_STYLES.OPEN;
                  const isOverdue =
                    debt.status !== 'SETTLED' && debt.due_date && debt.due_date < todayIso;
                  return (
                    <div key={debt.id} className="card mobile-expense-card" style={{ boxShadow: 'none' }}>
                      <div className="mobile-expense-top">
                        <div>
                          <div style={{ fontWeight: 600 }}>{debt.counterparty}</div>
                          <div className="mono-num" style={{ fontSize: '12px', color: '#64748B' }}>
                            {debt.due_date ? `Due ${debt.due_date}` : `Issued ${debt.date}`}
                          </div>
                        </div>
                        <div className="mono-num" style={{ fontWeight: 600 }}>
                          {formatCurrency(debt.remaining_amount, debt.currency)}
                        </div>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        <span
                          className="badge"
                          style={
                            debt.direction === 'LENT'
                              ? { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0', color: '#059669' }
                              : { backgroundColor: '#FEF2F2', borderColor: '#FECACA', color: '#DC2626' }
                          }
                        >
                          {debt.direction === 'LENT' ? 'Lent' : 'Borrowed'}
                        </span>
                        <span
                          className="badge"
                          style={{
                            backgroundColor: statusMeta.bg,
                            borderColor: statusMeta.border,
                            color: statusMeta.color,
                          }}
                        >
                          {statusMeta.label}
                        </span>
                        {isOverdue && <span className="badge badge-severity-high">Overdue</span>}
                      </div>
                      <div className="mobile-expense-bottom">
                        {debt.status !== 'SETTLED' ? (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openSettleModal(debt)}
                          >
                            Record Settlement
                          </button>
                        ) : (
                          <span style={{ fontSize: '12px', color: '#059669' }}>Fully settled</span>
                        )}
                        {confirmDeleteDebtId === debt.id ? (
                          <div style={{ display: 'inline-flex', gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-danger-soft btn-sm"
                              onClick={() => handleDeleteDebt(debt.id)}
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setConfirmDeleteDebtId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setConfirmDeleteDebtId(debt.id)}
                          >
                            <Trash2 size={15} color="#64748B" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Settlement Modal */}
      {settlingDebt && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settle-modal-title"
          onClick={() => setSettlingDebt(null)}
        >
          <div
            className="modal-panel"
            style={{ maxWidth: 440 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h2 id="settle-modal-title" style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>
                  Record Settlement
                </h2>
                <div style={{ fontSize: '12.5px', color: '#64748B' }}>
                  {settlingDebt.counterparty} &bull; Remaining{' '}
                  <span className="mono-num">
                    {formatCurrency(settlingDebt.remaining_amount, settlingDebt.currency)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSettlingDebt(null)}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <form className="modal-body" onSubmit={handleSettleSubmit}>
              {settleError && (
                <div className="alert alert-error" role="alert">
                  <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{settleError}</span>
                </div>
              )}

              <div className="field">
                <label className="field-label" htmlFor="settle-amount-input">
                  Settlement Amount ({settlingDebt.currency})
                </label>
                <input
                  id="settle-amount-input"
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="input mono-num"
                  value={settleAmount}
                  onChange={(e) => setSettleAmount(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setSettlingDebt(null)}
                  disabled={settleSubmitting}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={settleSubmitting}>
                  {settleSubmitting && <Loader2 size={15} className="spin" />}
                  <span>{settleSubmitting ? 'Recording...' : 'Confirm Settlement'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
