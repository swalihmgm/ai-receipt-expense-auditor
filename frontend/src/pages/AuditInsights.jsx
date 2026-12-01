import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  Copy,
  Lightbulb,
  Loader2,
  Repeat,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import api from '../api/axios';
import {
  extractApiError,
  formatCurrency,
  formatDateTime,
  formatMonthLabel,
  getCurrentMonthParam,
} from '../utils/formatters';

const FLAG_META = {
  duplicate_charge: { label: 'Duplicate Charge', icon: Copy },
  category_spike: { label: 'Category Spike', icon: TrendingUp },
  subscription_creep: { label: 'Subscription Review', icon: Repeat },
  savings_tip: { label: 'Savings Opportunity', icon: Lightbulb },
  cashflow_deficit: { label: 'Cashflow Deficit', icon: TrendingDown },
  overdue_debt: { label: 'Overdue Receivable', icon: CalendarClock },
  debt_repayment_risk: { label: 'Repayment Risk', icon: AlertTriangle },
};

const SEVERITY_LABEL = {
  high: 'High Priority',
  medium: 'Medium Priority',
  low: 'Advisory',
};

export default function AuditInsights() {
  const [targetMonth, setTargetMonth] = useState(getCurrentMonthParam);
  const [report, setReport] = useState(null);
  const [loadingLatest, setLoadingLatest] = useState(true);
  const [runningAudit, setRunningAudit] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get('audit/latest/')
      .then(({ data }) => {
        if (!cancelled) setReport(data);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err?.response?.status === 404) {
          setReport(null);
        } else {
          setError(extractApiError(err, 'Unable to load your latest audit report.'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLatest(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleRunAudit = async () => {
    setRunningAudit(true);
    setError('');
    try {
      const { data } = await api.post('audit/generate/', { month: targetMonth });
      setReport(data);
    } catch (err) {
      setError(extractApiError(err, 'Unable to run the AI spending audit right now.'));
    } finally {
      setRunningAudit(false);
    }
  };

  const reportMonthStr = report?.month ? report.month.slice(0, 7) : targetMonth;
  const flags = Array.isArray(report?.flags_json) ? report.flags_json : [];

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">AI Spending Auditor</h1>
          <p className="page-subtitle">
            {report?.generated_at
              ? `Last audit run ${formatDateTime(report.generated_at)}`
              : 'Detect duplicate charges, category spending spikes, and recurring subscriptions.'}
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <input
            type="month"
            className="input month-input mono-num"
            aria-label="Audit target month"
            value={targetMonth}
            onChange={(e) => {
              if (e.target.value) setTargetMonth(e.target.value);
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={runningAudit}
            onClick={handleRunAudit}
          >
            {runningAudit ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}
            <span>{runningAudit ? 'Auditing ledger...' : 'Run AI Spending Audit'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
          <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      {loadingLatest ? (
        <div className="card card-padded" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="skeleton-line" style={{ width: '35%' }} />
          <div className="skeleton-line" style={{ width: '95%' }} />
          <div className="skeleton-line" style={{ width: '80%' }} />
        </div>
      ) : !report ? (
        <div className="card empty-state">
          <div
            style={{
              width: 46,
              height: 46,
              borderRadius: 10,
              backgroundColor: '#EEF2FF',
              color: '#4F46E5',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ShieldAlert size={22} />
          </div>
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>
            No spending audit generated yet
          </h2>
          <p style={{ margin: 0, fontSize: '13.5px', color: '#475569', maxWidth: 440 }}>
            Run an audit for {formatMonthLabel(targetMonth)} to compare category totals against your
            prior 3-month baseline and flag potential duplicate charges.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={runningAudit}
            onClick={handleRunAudit}
          >
            {runningAudit ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}
            <span>Run AI Spending Audit</span>
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Executive Health Brief */}
          <section
            className="card card-padded"
            aria-label="Executive Health Brief"
            style={{
              background: 'linear-gradient(135deg, #FFFFFF 0%, #F8FAFC 100%)',
              borderColor: '#CBD5E1',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
                marginBottom: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <ShieldCheck size={18} color="#059669" />
                <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 600 }}>
                  Executive Health Brief
                </h2>
              </div>
              <span className="badge badge-manual mono-num">
                {formatMonthLabel(reportMonthStr)}
              </span>
            </div>
            <p style={{ margin: 0, fontSize: '14.5px', lineHeight: 1.65, color: '#0F172A' }}>
              {report.summary_text}
            </p>
          </section>

          {/* Exception & Anomaly Feed */}
          <section aria-label="Exception and Anomaly Feed">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 12,
              }}
            >
              <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>
                Exception &amp; Anomaly Feed
              </h2>
              <span className="mono-num" style={{ fontSize: '12.5px', color: '#64748B' }}>
                {flags.length} {flags.length === 1 ? 'finding' : 'findings'}
              </span>
            </div>

            {flags.length === 0 ? (
              <div className="card empty-state" style={{ padding: '32px 20px' }}>
                <ShieldCheck size={24} color="#059669" />
                <div style={{ fontWeight: 600, fontSize: '15px' }}>
                  No anomalies detected for {formatMonthLabel(reportMonthStr)}
                </div>
                <div style={{ fontSize: '13px', color: '#475569' }}>
                  Your transactions look consistent with no duplicate charges or unusual spikes.
                </div>
              </div>
            ) : (
              <div className="audit-flags-grid">
                {flags.map((flag, idx) => {
                  const severity = ['high', 'medium', 'low'].includes(flag.severity)
                    ? flag.severity
                    : 'low';
                  const meta = FLAG_META[flag.flag_type] || FLAG_META.savings_tip;
                  const FlagIcon = meta.icon;

                  return (
                    <article
                      key={idx}
                      className={`card audit-flag-card severity-${severity}`}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: 8,
                        }}
                      >
                        <span className={`badge badge-severity-${severity}`}>
                          {SEVERITY_LABEL[severity]}
                        </span>

                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            fontSize: '12px',
                            fontWeight: 500,
                            color: '#64748B',
                          }}
                        >
                          <FlagIcon size={13} />
                          <span>{meta.label}</span>
                        </span>
                      </div>

                      <div>
                        <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: '#0F172A' }}>
                          {flag.title}
                        </h3>
                        <p style={{ margin: '6px 0 0', fontSize: '13.5px', color: '#475569', lineHeight: 1.55 }}>
                          {flag.description}
                        </p>
                      </div>

                      <div
                        style={{
                          marginTop: 'auto',
                          paddingTop: 10,
                          borderTop: '1px solid #E2E8F0',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: 8,
                        }}
                      >
                        {flag.related_merchant ? (
                          <span className="badge badge-manual">{flag.related_merchant}</span>
                        ) : (
                          <span style={{ fontSize: '12px', color: '#94A3B8' }}>
                            Category-level insight
                          </span>
                        )}

                        <span className="mono-num" style={{ fontSize: '14px', fontWeight: 600, color: '#0F172A' }}>
                          {formatCurrency(flag.amount_involved, 'INR')}
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
