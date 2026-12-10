import { AlertCircle, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../api/axios';
import BrandLogo from '../components/BrandLogo';
import { useAuth } from '../context/useAuth';
import { extractApiError } from '../utils/formatters';

// Dedupes OAuth code exchange across React StrictMode double-invocations.
const pendingExchanges = new Map();

export default function GoogleCallback() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { completeGoogleLogin, isAuthenticated } = useAuth();

  const code = searchParams.get('code');
  const oauthError = searchParams.get('error');

  const [error, setError] = useState(() => {
    if (oauthError) {
      return 'Google sign-in was cancelled. You can try again anytime.';
    }
    if (!code) {
      return 'Missing Google authorization code. Please try signing in again.';
    }
    return '';
  });

  useEffect(() => {
    if (oauthError || !code) return;

    let cancelled = false;

    if (!pendingExchanges.has(code)) {
      pendingExchanges.set(
        code,
        api.post('auth/google/callback/', { code }).finally(() => {
          setTimeout(() => pendingExchanges.delete(code), 5000);
        }),
      );
    }

    pendingExchanges
      .get(code)
      .then(({ data }) => {
        if (cancelled) return;
        completeGoogleLogin({
          access: data.access,
          refresh: data.refresh,
          user: data.user,
        });
        navigate('/', {
          replace: true,
          state: {
            savedMessage: data.spreadsheet_url
              ? 'Google account connected and Personal Ledger Sheet provisioned.'
              : 'Signed in with Google.',
          },
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          extractApiError(
            err,
            'Could not complete Google sign-in. Please return and try again.',
          ),
        );
      });

    return () => {
      cancelled = true;
    };
  }, [code, oauthError, completeGoogleLogin, navigate]);

  return (
    <div className="auth-page">
      <div className="card auth-card" style={{ textAlign: 'center' }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 22 }}>
          <BrandLogo showTagline />
        </div>

        {error ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="alert alert-error" role="alert" style={{ textAlign: 'left' }}>
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
            <Link to={isAuthenticated ? '/' : '/login'} className="btn btn-primary">
              {isAuthenticated ? 'Back to Overview' : 'Back to Sign In'}
            </Link>
          </div>
        ) : (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 12,
              padding: '12px 0',
            }}
          >
            <Loader2 size={28} color="#4F46E5" className="spin" />
            <h1 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>
              Connecting your Google Ledger...
            </h1>
            <p style={{ margin: 0, fontSize: '13.5px', color: '#475569' }}>
              Verifying credentials and provisioning your Google Sheet.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
