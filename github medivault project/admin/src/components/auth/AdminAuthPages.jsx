import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Cross,
  ShieldCheck,
  Shield,
  ArrowRight,
  ArrowLeft,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Mail,
  KeyRound,
  Lock,
} from 'lucide-react';
import { apiFetch, getPasswordStrength } from '../../api.js';
import { PHOTO, onImgError } from '../../media.js';
import BackendStatus from '../BackendStatus.jsx';
import PasswordInput from '../PasswordInput.jsx';
import { useToast } from '../Toast.jsx';

function AdminAuthShell({ children }) {
  return (
    <div className="auth-page">
      <div className="auth-hero-panel">
        <div className="auth-brand">
          <span className="auth-brand-mark"><Cross size={22} /></span>
          <div>
            <b>MediVault</b>
            <small>ADMINISTRATOR COMMAND PORTAL</small>
          </div>
        </div>

        <div className="auth-hero-copy">
          <span className="auth-badge"><Shield size={14} /> RESTRICTED ADMIN ACCESS</span>
          <h1>Operate smarter.<br /><em>Protect every order.</em></h1>
          <p>Live pharmacy metrics, medicine inventory control, user governance, session revocation, and real-time order fulfillment — strictly separated from the patient portal.</p>

          <div className="auth-trust-grid">
            <div><strong>RBAC</strong><span>Admin only</span></div>
            <div><strong>Audit Log</strong><span>Tracked actions</span></div>
            <div><strong>Live DB</strong><span>Zero mock data</span></div>
          </div>
        </div>

        <img className="auth-photo" src={PHOTO.Pharmacy} onError={onImgError()} alt="Pharmacy" />

        <div className="auth-hero-foot">
          <BackendStatus />
          <span>Authorized Administrators Only</span>
        </div>
      </div>

      <div className="auth-card-side">
        <div className="auth-card">{children}</div>
      </div>
    </div>
  );
}

export function AdminLoginPage({ onAuthenticated }) {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          remember_me: rememberMe,
          portal: 'admin',
        }),
      });
      showToast('Admin login successful.', 'success');
      onAuthenticated(res.user);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AdminAuthShell>
      <div className="auth-card-head">
        <div className="auth-icon-circle"><ShieldCheck size={22} /></div>
        <span className="eyebrow">ADMIN AUTHENTICATION</span>
        <h2>Sign in to Admin Panel</h2>
        <p>Use your administrator username or email to continue.</p>
      </div>

      {error && <div className="alert alert-error"><AlertCircle size={17} /><span>{error}</span></div>}

      <form onSubmit={handleSubmit} className="auth-form">
        <div className="field-group">
          <label className="field-label">Username or Email</label>
          <input
            type="text"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="admin or admin@medivault.com"
            autoComplete="username"
            required
          />
        </div>

        <PasswordInput
          label="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Enter admin password"
        />

        <div className="auth-row-between">
          <label className="checkbox-label">
            <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
            <span>Remember me</span>
          </label>
          <button type="button" className="text-link" onClick={() => navigate('/forgot-password')}>
            Forgot password?
          </button>
        </div>

        <button className="btn-primary btn-full" type="submit" disabled={loading}>
          {loading ? <><Loader2 size={18} className="spin" /> Signing in...</> : <>Login to Command Center <ArrowRight size={17} /></>}
        </button>
      </form>

      <div className="auth-switch">
        Have an Admin authorization code?{' '}
        <button type="button" className="text-link" onClick={() => navigate('/register')}>
          Authorized Admin Registration
        </button>
      </div>
    </AdminAuthShell>
  );
}

export function AdminRegisterPage({ onAuthenticated }) {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [form, setForm] = useState({
    username: '',
    full_name: '',
    email: '',
    password: '',
    confirm_password: '',
    admin_registration_code: '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const update = (k) => (e) => setForm((p) => ({ ...p, [k]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const strength = getPasswordStrength(form.password);
    if (strength.score < 5) {
      setError('Password must contain 8+ chars with uppercase, lowercase, number, and symbol.');
      return;
    }
    if (form.password !== form.confirm_password) {
      setError('Password and Confirm Password do not match.');
      return;
    }
    if (!form.admin_registration_code.trim()) {
      setError('Admin Authorization Code is required.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ ...form, portal: 'admin' }),
      });
      showToast('Admin account registered successfully!', 'success');
      onAuthenticated(res.user);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AdminAuthShell>
      <div className="auth-card-head">
        <div className="auth-icon-circle"><Lock size={22} /></div>
        <span className="eyebrow">AUTHORIZED REGISTRATION</span>
        <h2>Register Admin Account</h2>
        <p>Requires a valid administrator authorization code issued by the system owner.</p>
      </div>

      {error && <div className="alert alert-error"><AlertCircle size={17} /><span>{error}</span></div>}

      <form onSubmit={handleSubmit} className="auth-form">
        <div className="form-grid-2">
          <div className="field-group">
            <label className="field-label">Username</label>
            <input value={form.username} onChange={update('username')} placeholder="admin_ops" required />
          </div>
          <div className="field-group">
            <label className="field-label">Full Name</label>
            <input value={form.full_name} onChange={update('full_name')} placeholder="Full Name" required />
          </div>
        </div>
        <div className="field-group">
          <label className="field-label">Email Address</label>
          <input type="email" value={form.email} onChange={update('email')} placeholder="admin@hospital.com" required />
        </div>
        <div className="field-group">
          <label className="field-label">Admin Authorization Code</label>
          <input value={form.admin_registration_code} onChange={update('admin_registration_code')} placeholder="Enter invite code from .env" required />
        </div>
        <PasswordInput label="Password" value={form.password} onChange={update('password')} showStrength autoComplete="new-password" />
        <PasswordInput label="Confirm Password" value={form.confirm_password} onChange={update('confirm_password')} autoComplete="new-password" />
        <button className="btn-primary btn-full" type="submit" disabled={loading}>
          {loading ? <><Loader2 size={18} className="spin" /> Creating...</> : <>Create Admin Account <ArrowRight size={17} /></>}
        </button>
      </form>

      <div className="auth-switch">
        Already registered?{' '}
        <button type="button" className="text-link" onClick={() => navigate('/login')}>Sign in</button>
      </div>
    </AdminAuthShell>
  );
}

export function AdminForgotPasswordPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  const sendOtp = async (e) => {
    if (e) e.preventDefault();
    setError(''); setInfo(''); setLoading(true);
    try {
      const res = await apiFetch('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email: email.trim() }) });
      setInfo(res.message); showToast(res.message, 'success');
      setCooldown(res.cooldown_seconds || 60); setStep(2);
    } catch (err) {
      setError(err.message); showToast(err.message, 'error');
    } finally { setLoading(false); }
  };

  const verifyOtp = async (e) => {
    e.preventDefault();
    setError(''); setInfo(''); setLoading(true);
    try {
      const res = await apiFetch('/auth/verify-otp', { method: 'POST', body: JSON.stringify({ email: email.trim(), otp: otp.trim() }) });
      setResetToken(res.reset_token); setStep(3);
      showToast('OTP verified.', 'success');
    } catch (err) {
      setError(err.message); showToast(err.message, 'error');
    } finally { setLoading(false); }
  };

  const resetPw = async (e) => {
    e.preventDefault();
    setError(''); setInfo('');
    if (newPassword !== confirmPassword) { setError('Passwords do not match.'); return; }
    setLoading(true);
    try {
      const res = await apiFetch('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ reset_token: resetToken, new_password: newPassword, confirm_password: confirmPassword }),
      });
      setInfo(res.message); showToast(res.message, 'success'); setStep(4);
    } catch (err) {
      setError(err.message); showToast(err.message, 'error');
    } finally { setLoading(false); }
  };

  return (
    <AdminAuthShell>
      <div className="auth-card-head">
        <div className="auth-icon-circle">{step === 1 ? <Mail size={22} /> : <KeyRound size={22} />}</div>
        <span className="eyebrow">ADMIN PASSWORD RESET</span>
        <h2>{step === 1 ? 'Forgot Password' : step === 2 ? 'Verify Email OTP' : step === 3 ? 'New Password' : 'Updated!'}</h2>
      </div>
      {error && <div className="alert alert-error"><AlertCircle size={17} /><span>{error}</span></div>}
      {info && <div className="alert alert-success"><CheckCircle2 size={17} /><span>{info}</span></div>}
      {step === 1 && (
        <form onSubmit={sendOtp} className="auth-form">
          <div className="field-group"><label className="field-label">Admin Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
          <button className="btn-primary btn-full" disabled={loading}>{loading ? <Loader2 size={17} className="spin" /> : null} Send OTP</button>
        </form>
      )}
      {step === 2 && (
        <form onSubmit={verifyOtp} className="auth-form">
          <div className="field-group"><label className="field-label">6-Digit OTP</label><input value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} className="otp-input" maxLength={6} required /></div>
          <button type="button" className="text-link" disabled={cooldown > 0} onClick={() => sendOtp()}>{cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}</button>
          <button className="btn-primary btn-full" disabled={loading}>Verify OTP</button>
        </form>
      )}
      {step === 3 && (
        <form onSubmit={resetPw} className="auth-form">
          <PasswordInput label="New Password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} showStrength autoComplete="new-password" />
          <PasswordInput label="Confirm New Password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" />
          <button className="btn-primary btn-full" disabled={loading}>Update Password</button>
        </form>
      )}
      {step === 4 && <button className="btn-primary btn-full" onClick={() => navigate('/login')}>Back to Login</button>}
      <div className="auth-switch"><button type="button" className="text-link inline-back" onClick={() => navigate('/login')}><ArrowLeft size={14} /> Back to Login</button></div>
    </AdminAuthShell>
  );
}
