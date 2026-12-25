import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Cross,
  ArrowRight,
  ArrowLeft,
  Loader2,
  ShieldCheck,
  Mail,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  Github,
  Lock,
} from 'lucide-react';
import { API_BASE, apiFetch, getPasswordStrength } from '../api.js';
import { PHOTO, onImgError } from '../media.js';
import BackendStatus from './BackendStatus.jsx';
import PasswordInput from './PasswordInput.jsx';
import { useToast } from './Toast.jsx';

function AuthShell({ children, subtitle }) {
  return (
    <div className="auth-page">
      <div className="auth-hero-panel">
        <div className="auth-brand">
          <span className="auth-brand-mark"><Cross size={22} /></span>
          <div>
            <b>MediVault</b>
            <small>PATIENT & CUSTOMER PORTAL</small>
          </div>
        </div>

        <div className="auth-hero-copy">
          <span className="auth-badge"><ShieldCheck size={14} /> SECURE PHARMACY ACCESS</span>
          <h1>Modern healthcare,<br /><em>closer to you.</em></h1>
          <p>{subtitle || 'Browse verified medicines, manage your cart, track deliveries live, and protect your account with Argon2id security and Email OTP recovery.'}</p>

          <div className="auth-trust-grid">
            <div>
              <strong>Argon2id</strong>
              <span>Encrypted hashing</span>
            </div>
            <div>
              <strong>Email OTP</strong>
              <span>5-min recovery</span>
            </div>
            <div>
              <strong>Live Track</strong>
              <span>Real-time orders</span>
            </div>
          </div>
        </div>

        <img className="auth-photo" src={PHOTO.Healthcare} onError={onImgError()} alt="Pharmacy" />

        <div className="auth-hero-foot">
          <BackendStatus />
          <span>Separate Patient Portal · Admin uses dedicated portal</span>
        </div>
      </div>

      <div className="auth-card-side">
        <div className="auth-card">
          {children}
        </div>
      </div>
    </div>
  );
}

export function LoginPage({ onAuthenticated }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { showToast } = useToast();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(params.get('oauth_error') || '');
  const [ghConfigured, setGhConfigured] = useState(true);

  useEffect(() => {
    fetch(`${API_BASE}/auth/github/status`)
      .then((r) => r.json())
      .then((d) => setGhConfigured(Boolean(d.configured)))
      .catch(() => setGhConfigured(false));
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!identifier.trim() || !password) {
      setError('Please enter your username/email and password.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          remember_me: rememberMe,
          portal: 'user',
        }),
      });
      showToast('Login successful! Welcome back.', 'success');
      onAuthenticated(res.user);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleGithubLogin = () => {
    if (!ghConfigured) {
      const msg = 'GitHub sign-in is not yet configured on the server. Please contact the administrator or sign in with your email and password.';
      setError(msg);
      showToast(msg, 'error');
      return;
    }
    window.location.href = `${API_BASE}/auth/github/login`;
  };

  return (
    <AuthShell>
      <div className="auth-card-head">
        <div className="auth-icon-circle"><Lock size={22} /></div>
        <span className="eyebrow">WELCOME BACK</span>
        <h2>Sign in to MediVault</h2>
        <p>Access your medicine store, cart, and live order tracking.</p>
      </div>

      {error && (
        <div className="alert alert-error">
          <AlertCircle size={17} />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="auth-form">
        <div className="field-group">
          <label className="field-label">Username or Email</label>
          <input
            type="text"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="Registered username or email"
            autoComplete="username"
            required
          />
        </div>

        <PasswordInput
          label="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Enter your password"
          autoComplete="current-password"
        />

        <div className="auth-row-between">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
            />
            <span>Remember me</span>
          </label>
          <button
            type="button"
            className="text-link"
            onClick={() => navigate('/forgot-password')}
          >
            Forgot password?
          </button>
        </div>

        <button className="btn-primary btn-full" type="submit" disabled={loading}>
          {loading ? (
            <><Loader2 size={18} className="spin" /> Signing in...</>
          ) : (
            <>Login to Dashboard <ArrowRight size={17} /></>
          )}
        </button>
      </form>

      <div className="auth-divider"><span>OR CONTINUE WITH</span></div>

      <button
        type="button"
        className="btn-github btn-full"
        onClick={handleGithubLogin}
        disabled={loading}
      >
        <Github size={18} />
        <span>Continue with GitHub</span>
      </button>

      <div className="auth-switch">
        New to MediVault?{' '}
        <button type="button" className="text-link" onClick={() => navigate('/register')}>
          Create an account
        </button>
      </div>
    </AuthShell>
  );
}

export function RegisterPage({ onAuthenticated }) {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [form, setForm] = useState({
    username: '',
    full_name: '',
    email: '',
    password: '',
    confirm_password: '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const update = (k) => (e) => setForm((prev) => ({ ...prev, [k]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!/^[a-zA-Z0-9_.-]{3,40}$/.test(form.username.trim())) {
      setError('Username must be 3–40 characters (letters, numbers, _, ., - only).');
      return;
    }
    if (form.full_name.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (!form.email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    const strength = getPasswordStrength(form.password);
    if (strength.score < 5) {
      setError('Password must have at least 8 characters with uppercase, lowercase, number, and symbol.');
      return;
    }
    if (form.password !== form.confirm_password) {
      setError('Password and Confirm Password do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          username: form.username.trim(),
          full_name: form.full_name.trim(),
          email: form.email.trim(),
          password: form.password,
          confirm_password: form.confirm_password,
          portal: 'user',
        }),
      });
      setSuccess('Registration successful! Redirecting to your dashboard...');
      showToast('Account created successfully!', 'success');
      setTimeout(() => {
        onAuthenticated(res.user);
        navigate('/', { replace: true });
      }, 600);
    } catch (err) {
      setError(err.message);
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell subtitle="Create your secure patient account to browse genuine medicines, place orders, and track deliveries in real time.">
      <div className="auth-card-head">
        <span className="eyebrow">CREATE ACCOUNT</span>
        <h2>Join MediVault</h2>
        <p>Start managing your pharmacy orders securely.</p>
      </div>

      {error && (
        <div className="alert alert-error"><AlertCircle size={17} /><span>{error}</span></div>
      )}
      {success && (
        <div className="alert alert-success"><CheckCircle2 size={17} /><span>{success}</span></div>
      )}

      <form onSubmit={handleSubmit} className="auth-form">
        <div className="form-grid-2">
          <div className="field-group">
            <label className="field-label">Username</label>
            <input
              type="text"
              value={form.username}
              onChange={update('username')}
              placeholder="e.g. priya_s"
              autoComplete="username"
              required
            />
          </div>
          <div className="field-group">
            <label className="field-label">Full Name</label>
            <input
              type="text"
              value={form.full_name}
              onChange={update('full_name')}
              placeholder="Priya Sharma"
              autoComplete="name"
              required
            />
          </div>
        </div>

        <div className="field-group">
          <label className="field-label">Email Address</label>
          <input
            type="email"
            value={form.email}
            onChange={update('email')}
            placeholder="you@example.com"
            autoComplete="email"
            required
          />
        </div>

        <PasswordInput
          label="Password"
          value={form.password}
          onChange={update('password')}
          placeholder="Create a strong password"
          autoComplete="new-password"
          showStrength
        />

        <PasswordInput
          label="Confirm Password"
          value={form.confirm_password}
          onChange={update('confirm_password')}
          placeholder="Re-enter your password"
          autoComplete="new-password"
        />

        <button className="btn-primary btn-full" type="submit" disabled={loading}>
          {loading ? (
            <><Loader2 size={18} className="spin" /> Creating account...</>
          ) : (
            <>Register Account <ArrowRight size={17} /></>
          )}
        </button>
      </form>

      <div className="auth-switch">
        Already have an account?{' '}
        <button type="button" className="text-link" onClick={() => navigate('/login')}>
          Sign in
        </button>
      </div>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [step, setStep] = useState(1); // 1=Email, 2=OTP, 3=NewPassword, 4=Done
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [expirySec, setExpirySec] = useState(0);

  useEffect(() => {
    if (cooldown <= 0 && expirySec <= 0) return;
    const t = setInterval(() => {
      setCooldown((c) => Math.max(0, c - 1));
      setExpirySec((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldown, expirySec]);

  const sendOtp = async (e) => {
    if (e) e.preventDefault();
    setError('');
    setInfo('');
    if (!email.includes('@')) {
      setError('Please enter your registered email address.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      const msg = res.message || 'OTP Sent Successfully to Your Email.';
      setInfo(msg);
      showToast(msg, 'success');
      setCooldown(res.cooldown_seconds || 60);
      setExpirySec(res.expires_in_seconds || 300);
      setStep(2);
    } catch (err) {
      setError(err.message);
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const verifyOtp = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!/^\d{6}$/.test(otp.trim())) {
      setError('Please enter the 6-digit numeric OTP code.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch('/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), otp: otp.trim() }),
      });
      setResetToken(res.reset_token);
      setInfo('OTP verified! Please set your new password.');
      showToast('OTP verified successfully.', 'success');
      setStep(3);
    } catch (err) {
      setError(err.message);
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const updatePassword = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');
    const strength = getPasswordStrength(newPassword);
    if (strength.score < 5) {
      setError('New password must have at least 8 characters with uppercase, lowercase, number, and symbol.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New Password and Confirm New Password do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          reset_token: resetToken,
          new_password: newPassword,
          confirm_password: confirmPassword,
        }),
      });
      const msg = res.message || 'Password Updated Successfully.';
      setInfo(msg);
      showToast(msg, 'success');
      setStep(4);
    } catch (err) {
      setError(err.message);
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const formatTimer = (sec) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <AuthShell subtitle="Recover your account securely with a single-use 6-digit OTP delivered straight to your registered email address.">
      <div className="auth-card-head">
        <div className="auth-icon-circle">
          {step === 1 ? <Mail size={22} /> : step === 2 ? <KeyRound size={22} /> : <CheckCircle2 size={22} />}
        </div>
        <span className="eyebrow">ACCOUNT RECOVERY</span>
        <h2>
          {step === 1 && 'Forgot Password'}
          {step === 2 && 'Verify Email OTP'}
          {step === 3 && 'Set New Password'}
          {step === 4 && 'All Set!'}
        </h2>
        <p>
          {step === 1 && 'Enter your registered email address to receive a verification code.'}
          {step === 2 && `Enter the 6-digit OTP sent to ${email}.`}
          {step === 3 && 'Create a strong new password for your MediVault account.'}
          {step === 4 && 'Password Updated Successfully. You can now sign in with your new password.'}
        </p>
      </div>

      <div className="otp-stepper">
        {[1, 2, 3].map((n) => (
          <div key={n} className={`otp-step-dot ${step >= n ? 'active' : ''}`}>
            <span>{step > n ? '✓' : n}</span>
            <small>{n === 1 ? 'Email' : n === 2 ? 'Verify OTP' : 'New Password'}</small>
          </div>
        ))}
      </div>

      {error && <div className="alert alert-error"><AlertCircle size={17} /><span>{error}</span></div>}
      {info && <div className="alert alert-success"><CheckCircle2 size={17} /><span>{info}</span></div>}

      {step === 1 && (
        <form onSubmit={sendOtp} className="auth-form">
          <div className="field-group">
            <label className="field-label">Registered Email Address</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
            />
          </div>
          <button className="btn-primary btn-full" type="submit" disabled={loading}>
            {loading ? <><Loader2 size={18} className="spin" /> Sending OTP...</> : <>Send OTP <ArrowRight size={17} /></>}
          </button>
        </form>
      )}

      {step === 2 && (
        <form onSubmit={verifyOtp} className="auth-form">
          <div className="field-group">
            <label className="field-label">6-Digit OTP Code</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="• • • • • •"
              className="otp-input"
              required
            />
          </div>
          <div className="otp-meta">
            <span>{expirySec > 0 ? `Expires in ${formatTimer(expirySec)}` : 'OTP expired — resend a new code'}</span>
            <button
              type="button"
              className="text-link"
              disabled={cooldown > 0 || loading}
              onClick={() => sendOtp()}
            >
              {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
            </button>
          </div>
          <button className="btn-primary btn-full" type="submit" disabled={loading}>
            {loading ? <><Loader2 size={18} className="spin" /> Verifying...</> : <>Verify OTP <ArrowRight size={17} /></>}
          </button>
        </form>
      )}

      {step === 3 && (
        <form onSubmit={updatePassword} className="auth-form">
          <PasswordInput
            label="New Password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Create a strong new password"
            autoComplete="new-password"
            showStrength
          />
          <PasswordInput
            label="Confirm New Password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter your new password"
            autoComplete="new-password"
          />
          <button className="btn-primary btn-full" type="submit" disabled={loading}>
            {loading ? <><Loader2 size={18} className="spin" /> Updating...</> : <>Update Password <CheckCircle2 size={17} /></>}
          </button>
        </form>
      )}

      {step === 4 && (
        <button className="btn-primary btn-full" type="button" onClick={() => navigate('/login')}>
          Return to Login <ArrowRight size={17} />
        </button>
      )}

      <div className="auth-switch">
        <button type="button" className="text-link inline-back" onClick={() => navigate('/login')}>
          <ArrowLeft size={14} /> Back to Login
        </button>
      </div>
    </AuthShell>
  );
}

export function GitHubCallbackPage({ onAuthenticated }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { showToast } = useToast();
  const [error, setError] = useState('');

  useEffect(() => {
    const code = params.get('code');
    if (!code) {
      navigate('/login?oauth_error=Missing+GitHub+authorization+code', { replace: true });
      return;
    }
    apiFetch('/auth/github/exchange', {
      method: 'POST',
      body: JSON.stringify({ code }),
    })
      .then((res) => {
        showToast('Signed in with GitHub successfully!', 'success');
        onAuthenticated(res.user);
        navigate('/', { replace: true });
      })
      .catch((err) => {
        setError(err.message);
        showToast(err.message, 'error');
      });
  }, [params, navigate, onAuthenticated, showToast]);

  return (
    <AuthShell>
      <div className="oauth-callback-box">
        {error ? (
          <>
            <AlertCircle size={36} className="text-danger" />
            <h3>GitHub Sign-In Failed</h3>
            <p>{error}</p>
            <button type="button" className="btn-primary" onClick={() => navigate('/login')}>
              Back to Login
            </button>
          </>
        ) : (
          <>
            <Loader2 size={36} className="spin text-purple" />
            <h3>Completing GitHub Sign-In</h3>
            <p>Verifying your OAuth session securely...</p>
          </>
        )}
      </div>
    </AuthShell>
  );
}
