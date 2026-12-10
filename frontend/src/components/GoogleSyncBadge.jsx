import { ExternalLink, Loader2, Pause, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import api from '../api/axios';
import GoogleSignInButton from './GoogleSignInButton';

export default function GoogleSyncBadge({ compact = false }) {
  const [statusData, setStatusData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get('auth/google/status/')
      .then(({ data }) => {
        if (!cancelled) setStatusData(data);
      })
      .catch(() => {
        if (!cancelled) setStatusData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleToggle = async () => {
    setToggling(true);
    setError('');
    try {
      const { data } = await api.patch('auth/google/toggle/');
      setStatusData(data);
    } catch {
      setError('Could not update sync status.');
    } finally {
      setToggling(false);
    }
  };

  if (loading) {
    return (
      <div
        style={{
          padding: compact ? '6px 10px' : '10px',
          borderRadius: 8,
          border: '1px solid #E2E8F0',
          backgroundColor: '#F8FAFC',
        }}
      >
        <div className="skeleton-line" style={{ width: '75%', height: 11 }} />
      </div>
    );
  }

  if (!statusData?.connected) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <GoogleSignInButton
          label="Connect Google Sheet"
          small
          fullWidth={!compact}
          onError={setError}
        />
        {error && (
          <span style={{ fontSize: '11px', color: '#DC2626', lineHeight: 1.3 }}>{error}</span>
        )}
      </div>
    );
  }

  if (!statusData.spreadsheet_url) {
    return (
      <div
        style={{
          padding: compact ? '8px 12px' : '10px',
          borderRadius: 8,
          border: '1px solid #FDE68A',
          backgroundColor: '#FFFBEB',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <span
            aria-hidden="true"
            style={{
              width: 8,
              height: 8,
              borderRadius: '999px',
              backgroundColor: '#D97706',
              flexShrink: 0,
            }}
          />
          <span style={{ fontSize: '12px', fontWeight: 600, color: '#92400E' }}>
            Drive Permission Needed
          </span>
        </div>
        <span style={{ fontSize: '11.5px', color: '#92400E', lineHeight: 1.35 }}>
          Tick the Google Drive access box on Google&apos;s consent screen to create your sheet.
        </span>
        <GoogleSignInButton
          label="Reconnect Google Drive"
          small
          fullWidth={!compact}
          onError={setError}
        />
        {error && (
          <span style={{ fontSize: '11px', color: '#DC2626', lineHeight: 1.3 }}>{error}</span>
        )}
      </div>
    );
  }

  const syncActive = Boolean(statusData.sync_enabled);

  return (
    <div
      style={{
        padding: compact ? '8px 12px' : '10px',
        borderRadius: 8,
        border: '1px solid #E2E8F0',
        backgroundColor: '#F8FAFC',
        display: 'flex',
        flexDirection: compact ? 'row' : 'column',
        alignItems: compact ? 'center' : 'stretch',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
        <span
          aria-hidden="true"
          style={{
            width: 8,
            height: 8,
            borderRadius: '999px',
            backgroundColor: syncActive ? '#059669' : '#94A3B8',
            flexShrink: 0,
          }}
        />
        <span
          style={{
            fontSize: '12px',
            fontWeight: 600,
            color: syncActive ? '#065F46' : '#475569',
            whiteSpace: 'nowrap',
          }}
        >
          {syncActive ? 'Google Sheet Synced' : 'Sheet Sync Paused'}
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <a
          href={statusData.spreadsheet_url}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-secondary btn-sm"
          style={{ minHeight: 28, padding: '0 8px', fontSize: '11.5px', flex: compact ? 'none' : 1 }}
        >
          <span>Open Sheet</span>
          <ExternalLink size={11} />
        </a>

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={handleToggle}
          disabled={toggling}
          title={syncActive ? 'Pause Google Sheet sync' : 'Resume Google Sheet sync'}
          aria-label={syncActive ? 'Pause Google Sheet sync' : 'Resume Google Sheet sync'}
          style={{ minHeight: 28, padding: '0 8px', fontSize: '11.5px' }}
        >
          {toggling ? (
            <Loader2 size={12} className="spin" />
          ) : syncActive ? (
            <Pause size={12} />
          ) : (
            <Play size={12} />
          )}
          <span>{syncActive ? 'Pause' : 'Resume'}</span>
        </button>
      </div>

      {error && (
        <span style={{ fontSize: '11px', color: '#DC2626', width: '100%' }}>{error}</span>
      )}
    </div>
  );
}
