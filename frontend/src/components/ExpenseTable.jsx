import { CheckCircle2, FileText, Receipt, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { formatCurrency } from '../utils/formatters';
import CategoryPill from './CategoryPill';

export default function ExpenseTable({ expenses, onDelete, deletingId }) {
  const [selectedExpense, setSelectedExpense] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const handleConfirmDelete = async (expenseId) => {
    await onDelete(expenseId);
    setConfirmDeleteId(null);
    if (selectedExpense?.id === expenseId) {
      setSelectedExpense(null);
    }
  };

  return (
    <>
      <div className="card">
        {/* Desktop Ledger Table */}
        <div className="ledger-table-wrap">
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Merchant</th>
                <th>Category</th>
                <th>Verification</th>
                <th className="text-right">Amount</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {expenses.map((expense) => {
                const isConfirming = confirmDeleteId === expense.id;
                const isDeleting = deletingId === expense.id;
                const itemCount = expense.items?.length || 0;

                return (
                  <tr key={expense.id}>
                    <td className="mono-num" style={{ color: '#475569', whiteSpace: 'nowrap' }}>
                      {expense.date}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, color: '#0F172A' }}>{expense.merchant}</div>
                      {itemCount > 0 && (
                        <div style={{ fontSize: '12px', color: '#64748B' }}>
                          {itemCount} line {itemCount === 1 ? 'item' : 'items'}
                        </div>
                      )}
                    </td>
                    <td>
                      <CategoryPill category={expense.category} />
                    </td>
                    <td>
                      {expense.is_ai_verified ? (
                        <span className="badge badge-verified">
                          <CheckCircle2 size={12} />
                          <span>AI Verified</span>
                        </span>
                      ) : (
                        <span className="badge badge-manual">Manual Entry</span>
                      )}
                    </td>
                    <td
                      className="text-right mono-num"
                      style={{ fontWeight: 600, color: '#0F172A', whiteSpace: 'nowrap' }}
                    >
                      {formatCurrency(expense.amount, expense.currency)}
                    </td>
                    <td className="text-right">
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setSelectedExpense(expense)}
                        >
                          <FileText size={13} />
                          <span>Items</span>
                        </button>

                        {isConfirming ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-danger-soft btn-sm"
                              disabled={isDeleting}
                              onClick={() => handleConfirmDelete(expense.id)}
                            >
                              {isDeleting ? 'Deleting...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            aria-label={`Delete ${expense.merchant}`}
                            onClick={() => setConfirmDeleteId(expense.id)}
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

        {/* Mobile Stacked Receipt Cards (< 640px) */}
        <div className="ledger-mobile-list" style={{ padding: 12 }}>
          {expenses.map((expense) => {
            const isConfirming = confirmDeleteId === expense.id;
            const isDeleting = deletingId === expense.id;
            const itemCount = expense.items?.length || 0;

            return (
              <div
                key={expense.id}
                className="card mobile-expense-card"
                style={{ boxShadow: 'none' }}
              >
                <div className="mobile-expense-top">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: '15px', color: '#0F172A' }}>
                      {expense.merchant}
                    </div>
                    <div className="mono-num" style={{ fontSize: '12px', color: '#64748B', marginTop: 2 }}>
                      {expense.date}
                    </div>
                  </div>
                  <div className="mono-num" style={{ fontWeight: 600, fontSize: '15px', color: '#0F172A' }}>
                    {formatCurrency(expense.amount, expense.currency)}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <CategoryPill category={expense.category} />
                  {expense.is_ai_verified ? (
                    <span className="badge badge-verified">
                      <CheckCircle2 size={12} />
                      <span>AI Verified</span>
                    </span>
                  ) : (
                    <span className="badge badge-manual">Manual Entry</span>
                  )}
                </div>

                <div className="mobile-expense-bottom">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setSelectedExpense(expense)}
                  >
                    <FileText size={13} />
                    <span>{itemCount > 0 ? `View ${itemCount} items` : 'Receipt details'}</span>
                  </button>

                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-danger-soft btn-sm"
                          disabled={isDeleting}
                          onClick={() => handleConfirmDelete(expense.id)}
                        >
                          {isDeleting ? 'Deleting...' : 'Confirm delete'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={isDeleting}
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setConfirmDeleteId(expense.id)}
                        aria-label={`Delete ${expense.merchant}`}
                      >
                        <Trash2 size={15} color="#64748B" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Line-Item Receipt Breakdown Modal */}
      {selectedExpense && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="receipt-modal-title"
          onClick={() => setSelectedExpense(null)}
        >
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 8,
                    backgroundColor: '#F1F5F9',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#0F172A',
                  }}
                >
                  <Receipt size={17} />
                </div>
                <div>
                  <h2 id="receipt-modal-title" style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>
                    {selectedExpense.merchant}
                  </h2>
                  <div className="mono-num" style={{ fontSize: '12px', color: '#64748B' }}>
                    {selectedExpense.date}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelectedExpense(null)}
                aria-label="Close breakdown"
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <CategoryPill category={selectedExpense.category} />
                {selectedExpense.is_ai_verified ? (
                  <span className="badge badge-verified">
                    <CheckCircle2 size={12} />
                    <span>AI Verified</span>
                  </span>
                ) : (
                  <span className="badge badge-manual">Manual Entry</span>
                )}
              </div>

              <div>
                <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8 }}>
                  Itemized Breakdown
                </div>
                {selectedExpense.items && selectedExpense.items.length > 0 ? (
                  <div style={{ border: '1px solid #E2E8F0', borderRadius: 8, overflow: 'hidden' }}>
                    {selectedExpense.items.map((item, idx) => {
                      const lineTotal = Number(item.quantity) * Number(item.unit_price);
                      return (
                        <div
                          key={item.id || idx}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '10px 12px',
                            borderBottom:
                              idx < selectedExpense.items.length - 1 ? '1px solid #E2E8F0' : 'none',
                            gap: 12,
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 500, color: '#0F172A' }}>{item.name}</div>
                            <div className="mono-num" style={{ fontSize: '12px', color: '#64748B' }}>
                              {item.quantity} &times; {formatCurrency(item.unit_price, selectedExpense.currency)}
                            </div>
                          </div>
                          <div className="mono-num" style={{ fontWeight: 600, color: '#0F172A' }}>
                            {formatCurrency(lineTotal, selectedExpense.currency)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div
                    style={{
                      padding: '14px 12px',
                      border: '1px dashed #CBD5E1',
                      borderRadius: 8,
                      color: '#64748B',
                      fontSize: '13px',
                    }}
                  >
                    No individual line items were attached to this transaction.
                  </div>
                )}
              </div>

              <div
                style={{
                  backgroundColor: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: 8,
                  padding: '12px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#475569' }}>
                  <span>Tax</span>
                  <span className="mono-num">
                    {formatCurrency(selectedExpense.tax, selectedExpense.currency)}
                  </span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '15px',
                    fontWeight: 600,
                    color: '#0F172A',
                    paddingTop: 6,
                    borderTop: '1px solid #E2E8F0',
                  }}
                >
                  <span>Total Charged</span>
                  <span className="mono-num">
                    {formatCurrency(selectedExpense.amount, selectedExpense.currency)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
