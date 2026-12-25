// Use the page's own host name (localhost or 127.0.0.1) so the login cookie is sent.
export const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000').replace('//127.0.0.1', '//' + window.location.hostname).replace(/\/$/, '');

function readCookie(name) {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : '';
}

let inMemoryCsrf = '';

export function setCsrfToken(tok) {
  if (tok) inMemoryCsrf = tok;
}

export function getCsrfToken() {
  return readCookie('mv_csrf_admin') || inMemoryCsrf;
}

export async function apiFetch(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = {
    'Content-Type': 'application/json',
    'X-MediVault-Portal': 'admin',
    ...(options.headers || {}),
  };

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrf = getCsrfToken();
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      method,
      credentials: 'include',
      headers,
    });
  } catch {
    const err = new Error('Unable to connect to the MediVault backend server.');
    err.status = 0;
    throw err;
  }

  const data = await response.json().catch(() => ({}));
  if (data && data.csrf_token) setCsrfToken(data.csrf_token);

  if (!response.ok) {
    const msg =
      typeof data.detail === 'string'
        ? data.detail
        : Array.isArray(data.detail)
        ? data.detail.map((d) => d.msg).join(', ')
        : data.message || `Request failed (${response.status})`;
    const err = new Error(msg);
    err.status = response.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function checkBackendHealth() {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await fetch(`${API_BASE}/health`, { method: 'GET', signal: ctrl.signal });
      if (!res.ok) return { ok: false };
      const data = await res.json();
      return { ok: data.status === 'ok' && data.database === 'connected', data };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return { ok: false };
  }
}

export function getPasswordStrength(password) {
  const checks = {
    length: password.length >= 8,
    upper: /[A-Z]/.test(password),
    lower: /[a-z]/.test(password),
    number: /\d/.test(password),
    special: /[^A-Za-z0-9]/.test(password),
  };
  const score = Object.values(checks).filter(Boolean).length;
  let label = 'Very Weak';
  let color = '#dc2626';
  if (score === 2) { label = 'Weak'; color = '#ea580c'; }
  else if (score === 3) { label = 'Fair'; color = '#d97706'; }
  else if (score === 4) { label = 'Good'; color = '#7c3aed'; }
  else if (score === 5) { label = 'Strong'; color = '#16a34a'; }
  return { checks, score, label, color, percent: (score / 5) * 100 };
}

export const ORDER_STATUSES = [
  'Pending',
  'Confirmed',
  'Processing',
  'Shipped',
  'Out for Delivery',
  'Completed',
  'Cancelled',
];
