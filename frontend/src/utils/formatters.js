export const CATEGORIES = [
  'Food',
  'Groceries',
  'Transport',
  'Utilities',
  'Shopping',
  'Subscriptions',
  'Other',
];

export const INCOME_CATEGORIES = [
  'Salary',
  'Freelance',
  'Business',
  'Investment',
  'Refund',
  'Gift',
  'Other',
];

export function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentMonthParam() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function formatMonthLabel(monthStr) {
  if (!monthStr) return '';
  const [yearStr, monthPart] = monthStr.split('-');
  const year = Number(yearStr);
  const monthIndex = Number(monthPart) - 1;
  if (!year || Number.isNaN(monthIndex) || monthIndex < 0 || monthIndex > 11) {
    return monthStr;
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
  }).format(new Date(year, monthIndex, 1));
}

export function formatCurrency(amount, currency = 'INR') {
  const numeric = Number(amount ?? 0);
  const safeValue = Number.isFinite(numeric) ? numeric : 0;
  const code = (currency || 'INR').toUpperCase();
  const locale = code === 'INR' ? 'en-IN' : 'en-US';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safeValue);
  } catch {
    return `${code} ${safeValue.toFixed(2)}`;
  }
}

export function formatDateTime(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function sanitizeErrorText(message, fallback) {
  if (!message || typeof message !== 'string') return fallback;
  const trimmed = message.trim();
  if (!trimmed) return fallback;

  // Never leak raw HTML pages, Python tracebacks, or raw API JSON dicts to users.
  const looksTechnical =
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    trimmed.includes("{'error':") ||
    trimmed.includes('Traceback (most recent call last)') ||
    trimmed.length > 260;

  return looksTechnical ? fallback : trimmed;
}

export function extractApiError(error, fallback = 'Something went wrong. Please try again.') {
  if (!error?.response) {
    if (error?.code === 'ECONNABORTED') {
      return 'The request took too long to complete. Please try again.';
    }
    return 'Unable to connect to the server. Please check that the backend is running and try again.';
  }

  const status = error.response.status;
  if (status >= 500) {
    return 'Something went wrong on the server. Please try again in a moment.';
  }

  const data = error.response.data;
  if (!data) return fallback;
  if (typeof data === 'string') return sanitizeErrorText(data, fallback);
  if (typeof data.detail === 'string') return sanitizeErrorText(data.detail, fallback);

  const firstKey = Object.keys(data)[0];
  if (firstKey) {
    const val = data[firstKey];
    if (Array.isArray(val) && val.length > 0) {
      return sanitizeErrorText(String(val[0]), fallback);
    }
    if (typeof val === 'string') {
      return sanitizeErrorText(val, fallback);
    }
  }
  return fallback;
}
