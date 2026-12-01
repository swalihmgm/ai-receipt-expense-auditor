import { AlertCircle, CheckCircle2, Loader2, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import api from '../api/axios';
import { CATEGORIES, extractApiError } from '../utils/formatters';

function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function ManualExpenseForm({ onSaved, onCancel, submitLabel = 'Save Expense' }) {
  const [merchant, setMerchant] = useState('');
  const [date, setDate] = useState(getTodayIsoDate);
  const [category, setCategory] = useState('Food');
  const [currency, setCurrency] = useState('INR');
  const [tax, setTax] = useState('0.00');
  const [amount, setAmount] = useState('');
  const [items, setItems] = useState([]);

  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleAddItem = () => {
    setItems((prev) => [...prev, { name: '', quantity: 1, unit_price: '0.00' }]);
  };

  const handleItemChange = (index, field, value) => {
    setItems((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item)),
    );
  };

  const handleRemoveItem = (index) => {
    setItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const validate = () => {
    const errors = {};
    if (!merchant.trim()) errors.merchant = 'Please enter a merchant or description.';
    if (!date) errors.date = 'Please select a transaction date.';
    const parsedAmount = Number(amount);
    if (amount === '' || Number.isNaN(parsedAmount) || parsedAmount < 0) {
      errors.amount = 'Please enter a valid non-negative amount.';
    }
    const parsedTax = Number(tax || 0);
    if (Number.isNaN(parsedTax) || parsedTax < 0) {
      errors.tax = 'Please enter a valid non-negative tax amount.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!validate()) return;

    const cleanedItems = items
      .filter((item) => item.name.trim())
      .map((item) => ({
        name: item.name.trim(),
        quantity: Math.max(1, parseInt(item.quantity, 10) || 1),
        unit_price: Number(item.unit_price || 0).toFixed(2),
      }));

    setSaving(true);
    try {
      const { data } = await api.post('expenses/', {
        merchant: merchant.trim(),
        date,
        category,
        currency: (currency || 'INR').trim().toUpperCase(),
        tax: Number(tax || 0).toFixed(2),
        amount: Number(amount).toFixed(2),
        is_ai_verified: false,
        items: cleanedItems,
      });
      onSaved(data);
    } catch (err) {
      setError(extractApiError(err, 'Could not save this expense. Please check the fields.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {error && (
        <div className="alert alert-error" role="alert">
          <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      <div className="form-grid-2">
        <div className="field">
          <label className="field-label" htmlFor="manual-merchant">
            Merchant / Description
          </label>
          <input
            id="manual-merchant"
            type="text"
            className={`input${fieldErrors.merchant ? ' input-error' : ''}`}
            placeholder="e.g. Local Cafe, Metro Card"
            value={merchant}
            onChange={(e) => {
              setMerchant(e.target.value);
              if (fieldErrors.merchant) setFieldErrors((prev) => ({ ...prev, merchant: '' }));
            }}
          />
          {fieldErrors.merchant && <span className="field-error">{fieldErrors.merchant}</span>}
        </div>

        <div className="field">
          <label className="field-label" htmlFor="manual-date">
            Transaction Date
          </label>
          <input
            id="manual-date"
            type="date"
            className={`input mono-num${fieldErrors.date ? ' input-error' : ''}`}
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              if (fieldErrors.date) setFieldErrors((prev) => ({ ...prev, date: '' }));
            }}
          />
          {fieldErrors.date && <span className="field-error">{fieldErrors.date}</span>}
        </div>

        <div className="field">
          <label className="field-label" htmlFor="manual-category">
            Category
          </label>
          <select
            id="manual-category"
            className="select"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label className="field-label" htmlFor="manual-currency">
            Currency
          </label>
          <input
            id="manual-currency"
            type="text"
            maxLength={10}
            className="input mono-num"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="manual-amount">
            Total Amount
          </label>
          <input
            id="manual-amount"
            type="number"
            step="0.01"
            min="0"
            placeholder="0.00"
            className={`input mono-num${fieldErrors.amount ? ' input-error' : ''}`}
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              if (fieldErrors.amount) setFieldErrors((prev) => ({ ...prev, amount: '' }));
            }}
          />
          {fieldErrors.amount && <span className="field-error">{fieldErrors.amount}</span>}
        </div>

        <div className="field">
          <label className="field-label" htmlFor="manual-tax">
            Tax Amount (optional)
          </label>
          <input
            id="manual-tax"
            type="number"
            step="0.01"
            min="0"
            className={`input mono-num${fieldErrors.tax ? ' input-error' : ''}`}
            value={tax}
            onChange={(e) => {
              setTax(e.target.value);
              if (fieldErrors.tax) setFieldErrors((prev) => ({ ...prev, tax: '' }));
            }}
          />
          {fieldErrors.tax && <span className="field-error">{fieldErrors.tax}</span>}
        </div>
      </div>

      {/* Optional Line Items */}
      <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: 12 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            marginBottom: items.length > 0 ? 10 : 0,
          }}
        >
          <span style={{ fontSize: '12.5px', fontWeight: 500, color: '#475569' }}>
            Line items (optional)
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddItem}>
            <Plus size={14} />
            <span>Add item</span>
          </button>
        </div>

        {items.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {items.map((item, idx) => (
              <div key={idx} className="line-item-row">
                <div className="field">
                  <label className="field-label" htmlFor={`manual-item-name-${idx}`}>
                    Item
                  </label>
                  <input
                    id={`manual-item-name-${idx}`}
                    type="text"
                    className="input"
                    placeholder="Item name"
                    value={item.name}
                    onChange={(e) => handleItemChange(idx, 'name', e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor={`manual-item-qty-${idx}`}>
                    Qty
                  </label>
                  <input
                    id={`manual-item-qty-${idx}`}
                    type="number"
                    min="1"
                    className="input mono-num"
                    value={item.quantity}
                    onChange={(e) => handleItemChange(idx, 'quantity', e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor={`manual-item-price-${idx}`}>
                    Unit Price
                  </label>
                  <input
                    id={`manual-item-price-${idx}`}
                    type="number"
                    step="0.01"
                    min="0"
                    className="input mono-num"
                    value={item.unit_price}
                    onChange={(e) => handleItemChange(idx, 'unit_price', e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => handleRemoveItem(idx)}
                  aria-label="Remove line item"
                  style={{ alignSelf: 'end', minHeight: 38 }}
                >
                  <Trash2 size={15} color="#64748B" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
        {onCancel && (
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? <Loader2 size={16} className="spin" /> : <CheckCircle2 size={16} />}
          <span>{saving ? 'Saving...' : submitLabel}</span>
        </button>
      </div>
    </form>
  );
}
