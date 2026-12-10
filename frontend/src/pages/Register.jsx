import { AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import BrandLogo from '../components/BrandLogo';
import GoogleSignInButton from '../components/GoogleSignInButton';
import { useAuth } from '../context/useAuth';
import { extractApiError } from '../utils/formatters';

export default function Register() {
  const { isAuthenticated, register } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  const validate = () => {
    const errors = {};
    if (!username.trim()) {
      errors.username = 'Please choose a username.';
    } else if (username.trim().length < 3) {
      errors.username = 'Username must be at least 3 characters.';
    }

    if (!email.trim()) {
      errors.email = 'Please enter your email address.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = 'Please enter a valid email address.';
    }

    if (!password) {
      errors.password = 'Please create a password.';
    } else if (password.length < 6) {
      errors.password = 'Password must be at least 6 characters.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');
    if (!validate()) return;

    setSubmitting(true);
    try {
      await register({
        username: username.trim(),
        email: email.trim(),
        password,
      });
      navigate('/', { replace: true });
    } catch (err) {
      const apiData = err?.response?.data;
      if (apiData && typeof apiData === 'object') {
        const mapped = {};
        if (Array.isArray(apiData.username)) mapped.username = apiData.username[0];
        if (Array.isArray(apiData.email)) mapped.email = apiData.email[0];
        if (Array.isArray(apiData.password)) mapped.password = apiData.password[0];
        if (Object.keys(mapped).length > 0) {
          setFieldErrors(mapped);
          setSubmitting(false);
          return;
        }
      }
      setServerError(extractApiError(err, 'Unable to create your account. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="card auth-card">
        <div style={{ marginBottom: 24 }}>
          <BrandLogo showTagline />
          <h1 style={{ margin: '20px 0 4px', fontSize: '20px', fontWeight: 600 }}>
            Create your workspace
          </h1>
          <p style={{ margin: 0, fontSize: '13.5px', color: '#475569' }}>
            Start capturing receipts and auditing monthly expenses in seconds.
          </p>
        </div>

        {serverError && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{serverError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="field">
            <label className="field-label" htmlFor="reg-username">
              Username
            </label>
            <input
              id="reg-username"
              type="text"
              autoComplete="username"
              className={`input${fieldErrors.username ? ' input-error' : ''}`}
              placeholder="e.g. alex_morgan"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (fieldErrors.username) setFieldErrors((prev) => ({ ...prev, username: '' }));
              }}
            />
            {fieldErrors.username && <span className="field-error">{fieldErrors.username}</span>}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="reg-email">
              Work or personal email
            </label>
            <input
              id="reg-email"
              type="email"
              autoComplete="email"
              className={`input${fieldErrors.email ? ' input-error' : ''}`}
              placeholder="alex@company.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: '' }));
              }}
            />
            {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="reg-password">
              Password
            </label>
            <div className="input-with-icon">
              <input
                id="reg-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                className={`input has-right-icon${fieldErrors.password ? ' input-error' : ''}`}
                placeholder="At least 6 characters"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: '' }));
                }}
              />
              <button
                type="button"
                className="input-action-right"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {fieldErrors.password && <span className="field-error">{fieldErrors.password}</span>}
          </div>

          <button type="submit" className="btn btn-primary" disabled={submitting} style={{ marginTop: 6 }}>
            {submitting && <Loader2 size={16} className="spin" />}
            <span>{submitting ? 'Creating account...' : 'Create account'}</span>
          </button>
        </form>

        <div className="auth-divider">
          <span>or</span>
        </div>

        <GoogleSignInButton onError={setServerError} />

        <p style={{ margin: '18px 0 0', textAlign: 'center', fontSize: '13px', color: '#475569' }}>
          Already have an account?{' '}
          <Link to="/login" style={{ color: '#4F46E5', fontWeight: 500 }}>
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
