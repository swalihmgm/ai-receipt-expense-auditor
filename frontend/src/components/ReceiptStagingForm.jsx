import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  MessageSquareText,
  Plus,
  Sparkles,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import api from '../api/axios';
import { CATEGORIES, extractApiError, formatCurrency } from '../utils/formatters';

export default function ReceiptStagingForm({
  receiptId,
  imageUrl,
  rawText,
  extractedData,
  onSaved,
  onReset,
}) {
  const [merchant, setMerchant] = useState(extractedData?.merchant || '');
  const [date, setDate] = useState(extractedData?.date || '');
  const [category, setCategory] = useState(
    CATEGORIES.includes(extractedData?.category) ? extractedData.category : 'Other',
  );
  const [currency, setCurrency] = useState(extractedData?.currency || 'INR');
  const [tax, setTax] = useState(String(extractedData?.tax_amount ?? 0));
  const [amount, setAmount] = useState(String(extractedData?.total_amount ?? 0));
  const [items, setItems] = useState(() =>
    Array.isArray(extractedData?.items)
      ? extractedData.items.map((item) => ({
          name: item.name || '',
          quantity: Number(item.quantity) || 1,
          unit_price: String(item.unit_price ?? 0),
        }))
      : [],
  );

  const [zoomed, setZoomed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const confidencePercent = Math.round(
    Math.max(0, Math.min(1, Number(extractedData?.confidence_score ?? 0))) * 100,
  );

  const confidenceStyle = useMemo(() => {
    if (confidencePercent >= 85) {
      return { bg: '#ECFDF5', border: '#A7F3D0', color: '#059669' };
    }
    if (confidencePercent >= 65) {
      return { bg: '#FFFBEB', border: '#FDE68A', color: '#D97706' };
    }
    return { bg: '#FEF2F2', border: '#FECACA', color: '#DC2626' };
  }, [confidencePercent]);

  const itemsSubtotal = useMemo(() => {
    return items.reduce((sum, item) => {
      const qty = Number(item.quantity) || 0;
      const price = Number(item.unit_price) || 0;
      return sum + qty * price;
    }, 0);
  }, [items]);

  const computedTotalWithTax = useMemo(() => {
    return itemsSubtotal + (Number(tax) || 0);
  }, [itemsSubtotal, tax]);

  const totalMismatch = useMemo(() => {
    if (items.length === 0) return false;
    const enteredAmount = Number(amount);
    if (!Number.isFinite(enteredAmount)) return false;
    return Math.abs(computedTotalWithTax - enteredAmount) > 0.5;
  }, [items.length, computedTotalWithTax, amount]);

  const handleItemChange = (index, field, value) => {
    setItems((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item)),
    );
  };

  const handleAddItem = () => {
    setItems((prev) => [...prev, { name: '', quantity: 1, unit_price: '0.00' }]);
  };

  const handleRemoveItem = (index) => {
    setItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const validate = () => {
    const errors = {};
    if (!merchant.trim()) errors.merchant = 'Merchant name is required.';
    if (!date) errors.date = 'Transaction date is required.';
    const parsedAmount = Number(amount);
    if (Number.isNaN(parsedAmount) || parsedAmount < 0) {
      errors.amount = 'Enter a valid non-negative total amount.';
    }
    const parsedTax = Number(tax);
    if (Number.isNaN(parsedTax) || parsedTax < 0) {
      errors.tax = 'Enter a valid non-negative tax amount.';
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
      const payload = {
        receipt: receiptId,
        merchant: merchant.trim(),
        date,
        category,
        currency: (currency || 'INR').trim().toUpperCase(),
        tax: Number(tax || 0).toFixed(2),
        amount: Number(amount || 0).toFixed(2),
        is_ai_verified: true,
        items: cleanedItems,
      };
      const { data } = await api.post('expenses/', payload);
      onSaved(data);
    } catch (err) {
      setError(extractApiError(err, 'Could not save this expense. Please verify the fields.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="staging-grid">
      {/* Left Pane: Source Preview + AI Confidence Meter */}
      <div className="card card-padded staging-left-sticky">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            marginBottom: 14,
          }}
        >
          <span
            className="badge"
            style={{
              backgroundColor: confidenceStyle.bg,
              borderColor: confidenceStyle.border,
              color: confidenceStyle.color,
            }}
          >
            <Sparkles size={13} />
            <span className="mono-num">{confidencePercent}% Match</span>
          </span>

          {imageUrl && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setZoomed((prev) => !prev)}
            >
              {zoomed ? <ZoomOut size={14} /> : <ZoomIn size={14} />}
              <span>{zoomed ? 'Fit view' : 'Zoom in'}</span>
            </button>
          )}
        </div>

        {imageUrl ? (
          <div
            className="preview-stage"
            style={{
              maxHeight: zoomed ? '620px' : '460px',
              overflow: zoomed ? 'auto' : 'hidden',
              backgroundColor: '#F8FAFC',
            }}
          >
            <img
              src={imageUrl}
              alt="Uploaded receipt preview"
              style={{
                display: 'block',
                width: zoomed ? '155%' : '100%',
                height: 'auto',
                objectFit: 'contain',
                transition: 'width 180ms ease',
              }}
            />
          </div>
        ) : (
          <div
            style={{
              backgroundColor: '#F8FAFC',
              border: '1px solid #E2E8F0',
              borderRadius: 10,
              padding: 18,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: '12px',
                fontWeight: 600,
                color: '#4F46E5',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                marginBottom: 10,
              }}
            >
              <MessageSquareText size={15} />
              <span>Captured Bank / UPI Alert</span>
            </div>
            <p
              className="mono-num"
              style={{
                margin: 0,
                fontSize: '13px',
                lineHeight: 1.6,
                color: '#0F172A',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {rawText}
            </p>
          </div>
        )}

        <div style={{ marginTop: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '12px', color: '#64748B' }}>
            Staged receipt #{receiptId}
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onReset}>
            Scan another
          </button>
        </div>
      </div>

      {/* Right Pane: Editable Ledger Form & Line Items */}
      <form className="card card-padded" onSubmit={handleSubmit} noValidate>
        <div style={{ marginBottom: 18 }}>
          <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 600 }}>
            Verify Extracted Details
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#475569' }}>
            AI extracts line items automatically. Review and adjust any field before saving to your
            ledger.
          </p>
        </div>

        {error && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        )}

        <div className="form-grid-2" style={{ marginBottom: 14 }}>
          <div className="field">
            <label className="field-label" htmlFor="staging-merchant">
              Merchant
            </label>
            <input
              id="staging-merchant"
              type="text"
              className={`input${fieldErrors.merchant ? ' input-error' : ''}`}
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
            />
            {fieldErrors.merchant && <span className="field-error">{fieldErrors.merchant}</span>}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="staging-date">
              Transaction Date
            </label>
            <input
              id="staging-date"
              type="date"
              className={`input mono-num${fieldErrors.date ? ' input-error' : ''}`}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            {fieldErrors.date && <span className="field-error">{fieldErrors.date}</span>}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="staging-category">
              Category
            </label>
            <select
              id="staging-category"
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
            <label className="field-label" htmlFor="staging-currency">
              Currency
            </label>
            <input
              id="staging-currency"
              type="text"
              maxLength={10}
              className="input mono-num"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="staging-tax">
              Tax Amount
            </label>
            <input
              id="staging-tax"
              type="number"
              step="0.01"
              min="0"
              className={`input mono-num${fieldErrors.tax ? ' input-error' : ''}`}
              value={tax}
              onChange={(e) => setTax(e.target.value)}
            />
            {fieldErrors.tax && <span className="field-error">{fieldErrors.tax}</span>}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="staging-amount">
              Total Amount
            </label>
            <input
              id="staging-amount"
              type="number"
              step="0.01"
              min="0"
              className={`input mono-num${fieldErrors.amount ? ' input-error' : ''}`}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            {fieldErrors.amount && <span className="field-error">{fieldErrors.amount}</span>}
          </div>
        </div>

        {/* Interactive Line Items Editor */}
        <div
          style={{
            borderTop: '1px solid #E2E8F0',
            paddingTop: 16,
            marginTop: 6,
            marginBottom: 16,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              marginBottom: 10,
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 600 }}>Line Items</h3>
              <span style={{ fontSize: '12px', color: '#64748B' }}>
                Add, edit, or remove individual items from this receipt.
              </span>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddItem}>
              <Plus size={14} />
              <span>Add item</span>
            </button>
          </div>

          {items.length === 0 ? (
            <div
              style={{
                padding: '14px 12px',
                border: '1px dashed #CBD5E1',
                borderRadius: 8,
                fontSize: '13px',
                color: '#64748B',
              }}
            >
              No line items extracted. You can save the transaction as-is or add items manually.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {items.map((item, idx) => (
                <div key={idx} className="line-item-row">
                  <div className="field">
                    <label className="field-label" htmlFor={`item-name-${idx}`}>
                      Item
                    </label>
                    <input
                      id={`item-name-${idx}`}
                      type="text"
                      className="input"
                      placeholder="Item name"
                      value={item.name}
                      onChange={(e) => handleItemChange(idx, 'name', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor={`item-qty-${idx}`}>
                      Qty
                    </label>
                    <input
                      id={`item-qty-${idx}`}
                      type="number"
                      min="1"
                      className="input mono-num"
                      value={item.quantity}
                      onChange={(e) => handleItemChange(idx, 'quantity', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor={`item-price-${idx}`}>
                      Unit Price
                    </label>
                    <input
                      id={`item-price-${idx}`}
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

          {items.length > 0 && (
            <div
              style={{
                marginTop: 10,
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '12.5px',
                color: '#475569',
              }}
            >
              <span>Items subtotal + tax</span>
              <span className="mono-num" style={{ fontWeight: 600, color: '#0F172A' }}>
                {formatCurrency(computedTotalWithTax, currency)}
              </span>
            </div>
          )}

          {totalMismatch && (
            <div className="alert alert-warning" style={{ marginTop: 10, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <span>
                  Line items + tax ({formatCurrency(computedTotalWithTax, currency)}) do not match
                  the entered total ({formatCurrency(amount, currency)}).
                </span>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setAmount(computedTotalWithTax.toFixed(2))}
              >
                Use {formatCurrency(computedTotalWithTax, currency)}
              </button>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-secondary" onClick={onReset} disabled={saving}>
            Discard
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <Loader2 size={16} className="spin" /> : <CheckCircle2 size={16} />}
            <span>{saving ? 'Saving to ledger...' : 'Approve & Save to Ledger'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
