import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  Package,
  Boxes,
  AlertTriangle,
  ShoppingCart,
  Clock3,
  Truck,
  CheckCircle2,
  XCircle,
  Users,
  UserX,
  IndianRupee,
  Plus,
  Search,
  Trash2,
  Edit3,
  X,
  Loader2,
  MapPin,
  LocateFixed,
  Shield,
  Cross,
  RefreshCw,
} from 'lucide-react';
import { apiFetch, ORDER_STATUSES, getPasswordStrength } from './api.js';
import PasswordInput from './components/PasswordInput.jsx';
import { KeyRound, AlertCircle } from 'lucide-react';
import { ToastProvider, useToast } from './components/Toast.jsx';
import SidebarPanel from './components/nav/SidebarPanel.jsx';
import TopNavbar from './components/nav/TopNavbar.jsx';
import {
  AdminLoginPage,
  AdminRegisterPage,
  AdminForgotPasswordPage,
} from './components/auth/AdminAuthPages.jsx';
import UserManagementPage from './components/pages/UserManagementPage.jsx';
import './style.css';
import ActivityCalendar from './components/ActivityCalendar.jsx';
import { applySavedTheme } from './components/ThemeControls.jsx';
import { PHOTO, medImage, onImgError } from './media.js';

applySavedTheme();

const money = (n) => `₹${Number(n || 0).toFixed(2)}`;

function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);

  const [dashboard, setDashboard] = useState(null);
  const [medicines, setMedicines] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loadingData, setLoadingData] = useState(false);

  const loadAll = useCallback(async () => {
    setLoadingData(true);
    try {
      const [d, m, o] = await Promise.all([
        apiFetch('/admin/dashboard'),
        apiFetch('/medicines'),
        apiFetch('/orders'),
      ]);
      setDashboard(d);
      setMedicines(m.medicines || []);
      setOrders(o.orders || []);
    } catch (err) {
      showToast(err.message, 'error');
      if (err.status === 401 || err.status === 403) setUser(null);
    } finally {
      setLoadingData(false);
    }
  }, [showToast]);

  useEffect(() => {
    let active = true;
    apiFetch('/auth/me')
      .then((res) => {
        if (active && res.user?.role === 'admin') setUser(res.user);
      })
      .catch(() => {})
      .finally(() => { if (active) setAuthChecked(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (user) loadAll();
  }, [user, loadAll]);

  const handleLogout = async () => {
    try { await apiFetch('/auth/logout', { method: 'POST' }); } catch {}
    setUser(null);
    setDashboard(null);
    setMedicines([]);
    setOrders([]);
    setLogoutOpen(false);
    showToast('Logged out of Admin Portal.', 'info');
    navigate('/login');
  };

  if (!authChecked) {
    return (
      <div className="boot-screen">
        <Loader2 className="spin" size={32} />
        <p>Loading MediVault Admin...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<AdminLoginPage onAuthenticated={setUser} />} />
        <Route path="/register" element={<AdminRegisterPage onAuthenticated={setUser} />} />
        <Route path="/forgot-password" element={<AdminForgotPasswordPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  const pageTitles = {
    '/': 'Dashboard',
    '/users': 'User Management',
    '/inventory': 'Medicine Inventory',
    '/orders': 'Orders & Sales',
    '/nearby-pharmacies': 'Nearby Pharmacies',
    '/profile': 'My Profile',
  };

  return (
    <div className="app-shell">
      <SidebarPanel mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} onLogout={() => setLogoutOpen(true)} />
      <div className="main-area">
        <TopNavbar
          pageTitle={pageTitles[location.pathname] || 'Dashboard'}
          user={user}
          onToggleMenu={() => setMobileOpen((v) => !v)}
          onRefresh={loadAll}
          onLogout={() => setLogoutOpen(true)}
        />

        <main className="content">
          <Routes>
            <Route
              path="/"
              element={
                <DashboardView
                  user={user}
                  dashboard={dashboard}
                  loading={loadingData}
                  onRefresh={loadAll}
                  navigate={navigate}
                  medicines={medicines}
                  orders={orders}
                />
              }
            />
            <Route path="/users" element={<UserManagementPage onUserChanged={loadAll} />} />
            <Route
              path="/inventory"
              element={<InventoryView medicines={medicines} onChanged={loadAll} />}
            />
            <Route
              path="/orders"
              element={<OrdersView orders={orders} medicines={medicines} onChanged={loadAll} />}
            />
            <Route path="/nearby-pharmacies" element={<NearbyPharmaciesView />} />
            <Route path="/profile" element={<ProfileView user={user} setUser={setUser} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>

        <footer className="app-footer">
          <span>© {new Date().getFullYear()} MediVault Admin Command Center</span>
          <span>Live Database Connected · Role-Based Access Control</span>
        </footer>
      </div>

      {logoutOpen && (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setLogoutOpen(false)}>
          <div className="modal-card modal-sm">
            <h3>Logout from Admin Panel?</h3>
            <p className="muted-text">Your active administrator session will be revoked immediately.</p>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setLogoutOpen(false)}>Cancel</button>
              <button type="button" className="btn-danger" onClick={handleLogout}>Yes, Logout</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DashboardView({ user, dashboard, loading, onRefresh, navigate, medicines, orders }) {
  const [detail, setDetail] = useState(null); // null | { title, list }
  const m = dashboard?.metrics || {};
  const breakdown = dashboard?.order_status_breakdown || {};
  const totalOrd = Math.max(1, Number(m.total_orders || 0));

  return (
    <div className="page-section">
      <div className="welcome-banner">
        <div>
          <span className="banner-eyebrow"><Shield size={14} /> LIVE PHARMACY INTELLIGENCE</span>
          <h1>Welcome back, {user.full_name || user.username}</h1>
          <p>Every metric below is fetched in real time from the MediVault backend database.</p>
        </div>
        <div className="banner-actions">
          <button type="button" className="btn-hero-light" onClick={() => navigate('/inventory')}>
            <Plus size={16} /> Manage Medicines
          </button>
          <button type="button" className="btn-hero-light" onClick={() => navigate('/inventory', { state: { add: true } })}>
            <Plus size={16} /> Add Product
          </button>
          <button type="button" className="btn-hero-light" onClick={() => navigate('/orders', { state: { sale: true } })}>
            <Plus size={16} /> Add Sale
          </button>
          <button type="button" className="btn-hero-outline" onClick={onRefresh} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      <div className="stats-grid">
        <MetricCard icon={<Package size={20} />} label="Total Medicines" value={m.total_medicines ?? 0} onClick={() => setDetail({ title: 'Total Medicines', list: medicines })} />
        <MetricCard icon={<Boxes size={20} />} label="Available Medicines" value={m.available_medicines ?? 0} tone="ok" onClick={() => setDetail({ title: 'Available Medicines', list: medicines.filter((x) => x.stock > 0) })} />
        <MetricCard icon={<AlertTriangle size={20} />} label="Low Stock Medicines" value={m.low_stock_medicines ?? 0} tone="warn" onClick={() => setDetail({ title: 'Low Stock Medicines', list: dashboard?.low_stock_list || [] })} />
        <MetricCard icon={<IndianRupee size={20} />} label="Completed Revenue" value={money(m.total_revenue)} onClick={() => navigate('/orders')} />
        <MetricCard icon={<ShoppingCart size={20} />} label="Total Orders" value={m.total_orders ?? 0} onClick={() => navigate('/orders')} />
        <MetricCard icon={<Clock3 size={20} />} label="Pending Orders" value={m.pending_orders ?? 0} tone="warn" onClick={() => navigate('/orders')} />
        <MetricCard icon={<Truck size={20} />} label="Processing Orders" value={m.processing_orders ?? 0} onClick={() => navigate('/orders')} />
        <MetricCard icon={<CheckCircle2 size={20} />} label="Completed Orders" value={m.completed_orders ?? 0} tone="ok" onClick={() => navigate('/orders')} />
        <MetricCard icon={<XCircle size={20} />} label="Cancelled Orders" value={m.cancelled_orders ?? 0} tone="danger" onClick={() => navigate('/orders')} />
        <MetricCard icon={<Users size={20} />} label="Total Registered Users" value={m.total_registered_users ?? 0} onClick={() => navigate('/users')} />
        <MetricCard icon={<UserX size={20} />} label="Blocked Users" value={m.blocked_users ?? 0} tone="danger" onClick={() => navigate('/users')} />
        <MetricCard icon={<Package size={20} />} label="Out of Stock" value={m.out_of_stock_medicines ?? 0} tone="danger" onClick={() => setDetail({ title: 'Out of Stock', list: medicines.filter((x) => x.stock === 0) })} />
      </div>

      <div className="photo-cards">
        {[['Medicine Inventory', PHOTO.Tablet, '/inventory'], ['Sales & Orders', PHOTO.Sales, '/orders'], ['Nearby Pharmacies', PHOTO.Pharmacy, '/nearby-pharmacies']].map(([title, src, to]) => (
          <button type="button" className="photo-card" key={to} onClick={() => navigate(to)}>
            <img src={src} onError={onImgError()} alt="" /><b>{title}</b>
          </button>
        ))}
      </div>

      <ActivityCalendar events={[
        ...orders.map((o) => ({ at: o.created_at, title: `Order #${o.id} · ${o.customer_name}`, sub: `${money(o.amount)} · ${o.status}`, onClick: () => navigate('/orders') })),
        ...medicines.map((x) => ({ at: x.created_at, title: x.name, sub: `Product added · ${x.stock} in stock now`, onClick: () => navigate('/inventory') })),
      ]} />

      {detail && (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setDetail(null)}>
          <div className="modal-card modal-lg" style={{ maxHeight: '85vh', overflowY: 'auto' }}>
            <div className="modal-head"><h3>{detail.title}</h3><button type="button" className="icon-close" onClick={() => setDetail(null)}><X size={18} /></button></div>
            <div className="photo-cards">
              {detail.list.map((x) => (
                <button type="button" className="photo-card" key={x.id} onClick={() => navigate('/inventory', { state: { edit: x.id } })}>
                  <img src={medImage(x)} onError={onImgError(x.category)} alt={x.name} />
                  <b>{x.name} · {x.stock} units</b>
                </button>
              ))}
            </div>
            {!detail.list.length && <p className="empty-cell">No products in this list.</p>}
          </div>
        </div>
      )}

      <div className="dash-split">
        <div className="card">
          <div className="card-head">
            <h3>Order Status Distribution</h3>
            <span className="muted-text">Live counts</span>
          </div>
          <div className="bar-list">
            {ORDER_STATUSES.map((st) => {
              const cnt = Number(breakdown[st] || 0);
              const pct = Math.round((cnt / totalOrd) * 100);
              return (
                <div className="bar-row" key={st}>
                  <div className="bar-label">
                    <span>{st}</span>
                    <strong>{cnt}</strong>
                  </div>
                  <div className="bar-track">
                    <div
                      className={`bar-fill fill-${st.toLowerCase().replace(/\s+/g, '-')}`}
                      style={{ width: `${m.total_orders ? Math.max(pct, cnt > 0 ? 4 : 0) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <h3>Low Stock Alerts</h3>
            <button type="button" className="text-link" onClick={() => navigate('/inventory')}>Manage</button>
          </div>
          <div className="low-stock-list">
            {(dashboard?.low_stock_list || []).map((med) => (
              <div className="low-stock-item" key={med.id}>
                <img src={medImage(med)} onError={onImgError(med.category)} alt={med.name} />
                <div>
                  <strong>{med.name}</strong>
                  <small>{med.category} · {money(med.price)}</small>
                </div>
                <span className="status-pill pill-pending">{med.stock} left</span>
              </div>
            ))}
            {!(dashboard?.low_stock_list || []).length && (
              <p className="empty-cell">All medicines are sufficiently stocked.</p>
            )}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Recent Orders</h3>
          <button type="button" className="text-link" onClick={() => navigate('/orders')}>View all orders</button>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Order ID</th><th>Customer</th><th>Items</th><th>Amount</th><th>Status</th><th>Date</th></tr></thead>
            <tbody>
              {(dashboard?.recent_orders || []).map((o) => (
                <tr key={o.id}>
                  <td><strong>#{o.id}</strong></td>
                  <td>{o.customer_name}</td>
                  <td>{(o.items || []).reduce((s, i) => s + Number(i.qty || i.quantity || 1), 0)}</td>
                  <td>{money(o.amount)}</td>
                  <td><span className={`status-pill pill-${(o.status || '').toLowerCase().replace(/\s+/g, '-')}`}>{o.status}</span></td>
                  <td>{o.created_at}</td>
                </tr>
              ))}
              {!(dashboard?.recent_orders || []).length && (
                <tr><td colSpan={6} className="empty-cell">No orders have been placed yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function MetricCard({ icon, label, value, tone = '', onClick }) {
  return (
    <button type="button" className="stat-card" onClick={onClick}>
      <span className={`stat-icon ${tone === 'ok' ? 'icon-ok' : tone === 'warn' ? 'icon-warn' : tone === 'danger' ? 'icon-danger-bg' : ''}`}>
        {icon}
      </span>
      <div>
        <small>{label}</small>
        <strong>{value}</strong>
      </div>
    </button>
  );
}

function InventoryView({ medicines, onChanged }) {
  const { showToast } = useToast();
  const [query, setQuery] = useState('');
  const [modalMed, setModalMed] = useState(null); // null | {} (new) | existing med
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(
    () => medicines.filter((m) => `${m.name} ${m.category}`.toLowerCase().includes(query.toLowerCase())),
    [medicines, query]
  );

  const openNew = () => setModalMed({ name: '', category: 'Tablet', stock: 0, price: 0, uses: '', description: '', dose_info: '', image: '' });

  const { state } = useLocation();
  useEffect(() => {
    if (state?.add) openNew();
    const med = medicines.find((x) => x.id === state?.edit);
    if (med) setModalMed({ ...med });
  }, [state]);

  const saveMed = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: modalMed.name.trim(),
        category: modalMed.category,
        stock: Number(modalMed.stock),
        price: Number(modalMed.price),
        uses: modalMed.uses || '',
        description: modalMed.description || '',
        dose_info: modalMed.dose_info || '',
        image: modalMed.image || '',
      };
      if (modalMed.id) {
        await apiFetch(`/medicines/${modalMed.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        showToast('Medicine updated successfully.', 'success');
      } else {
        await apiFetch('/medicines', { method: 'POST', body: JSON.stringify(payload) });
        showToast('Medicine added successfully.', 'success');
      }
      setModalMed(null);
      await onChanged();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const removeMed = async (med) => {
    if (!window.confirm(`Delete "${med.name}" from inventory?`)) return;
    try {
      await apiFetch(`/medicines/${med.id}`, { method: 'DELETE' });
      showToast('Medicine deleted.', 'success');
      await onChanged();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div className="page-section">
      <div className="page-heading">
        <div>
          <span className="eyebrow">INVENTORY CONTROL</span>
          <h1>Medicine Inventory</h1>
          <p>Add, edit, adjust stock, or remove medicines directly in the MySQL/SQLite database.</p>
        </div>
        <button type="button" className="btn-primary" onClick={openNew}>
          <Plus size={17} /> Add Medicine
        </button>
      </div>

      <div className="card">
        <div className="toolbar-row">
          <div className="search-field">
            <Search size={17} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search medicines..." />
          </div>
          <span className="muted-text">{filtered.length} product(s)</span>
        </div>

        <div className="photo-cards">
          {filtered.map((m) => (
            <article className="photo-card" key={m.id}>
              <img src={medImage(m)} onError={onImgError(m.category)} alt={m.name} />
              <div className="pc-body">
                <b>{m.name}</b>
                <small>{m.category} · {money(m.price)}</small>
                <span className={`status-pill ${m.stock === 0 ? 'pill-cancelled' : m.stock < 20 ? 'pill-pending' : 'pill-completed'}`}>
                  {m.stock === 0 ? 'Out of Stock' : `${m.stock} units`}
                </span>
                <div className="row-actions">
                  <button type="button" className="btn-secondary btn-sm" onClick={() => setModalMed({ ...m })}><Edit3 size={14} /> Edit</button>
                  <button type="button" className="btn-danger-outline btn-sm" aria-label={`Delete ${m.name}`} onClick={() => removeMed(m)}><Trash2 size={14} /></button>
                </div>
              </div>
            </article>
          ))}
        </div>
        {!filtered.length && <p className="empty-cell">No medicines found.</p>}
      </div>

      {modalMed && (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setModalMed(null)}>
          <div className="modal-card" style={{ maxHeight: '90vh', overflowY: 'auto' }}>
            <div className="modal-head">
              <h3>{modalMed.id ? 'Edit Medicine' : 'Add New Medicine'}</h3>
              <button type="button" className="icon-close" onClick={() => setModalMed(null)}><X size={18} /></button>
            </div>
            <form onSubmit={saveMed} className="auth-form">
              <img className="modal-photo" src={medImage(modalMed)} onError={onImgError(modalMed.category)} alt="Product preview" />
              <div className="field-group">
                <label className="field-label">Photo link (optional)</label>
                <input value={(modalMed.image || '').endsWith('.svg') ? '' : modalMed.image || ''} onChange={(e) => setModalMed({ ...modalMed, image: e.target.value })} placeholder="https://..." />
              </div>
              <div className="field-group">
                <label className="field-label">Medicine Name</label>
                <input value={modalMed.name} onChange={(e) => setModalMed({ ...modalMed, name: e.target.value })} required />
              </div>
              <div className="form-grid-2">
                <div className="field-group">
                  <label className="field-label">Category</label>
                  <select value={modalMed.category} onChange={(e) => setModalMed({ ...modalMed, category: e.target.value })}>
                    {['Tablet', 'Capsule', 'Syrup', 'Tonic', 'Cream', 'Shampoo', 'Ointment', 'Drops', 'Sachet'].map((c) => <option key={c}>{c}</option>)}
                  </select>
                </div>
                <div className="field-group">
                  <label className="field-label">Stock Quantity</label>
                  <input type="number" min="0" value={modalMed.stock} onChange={(e) => setModalMed({ ...modalMed, stock: e.target.value })} required />
                </div>
              </div>
              <div className="field-group">
                <label className="field-label">Unit Price (₹)</label>
                <input type="number" min="0" step="0.01" value={modalMed.price} onChange={(e) => setModalMed({ ...modalMed, price: e.target.value })} required />
              </div>
              <div className="field-group">
                <label className="field-label">Uses</label>
                <input value={modalMed.uses} onChange={(e) => setModalMed({ ...modalMed, uses: e.target.value })} placeholder="Fever, pain relief..." />
              </div>
              <div className="field-group">
                <label className="field-label">Description</label>
                <textarea rows={2} value={modalMed.description} onChange={(e) => setModalMed({ ...modalMed, description: e.target.value })} />
              </div>
              <div className="field-group">
                <label className="field-label">Dosage / Usage Info</label>
                <input value={modalMed.dose_info || ''} onChange={(e) => setModalMed({ ...modalMed, dose_info: e.target.value })} />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={() => setModalMed(null)}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={saving}>
                  {saving ? <Loader2 size={16} className="spin" /> : null} Save Product
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function OrdersView({ orders, medicines, onChanged }) {
  const { showToast } = useToast();
  const [filter, setFilter] = useState('All');
  const [selected, setSelected] = useState(null);
  const [newStatus, setNewStatus] = useState('Pending');
  const [statusNote, setStatusNote] = useState('');
  const [updating, setUpdating] = useState(false);

  const [saleOpen, setSaleOpen] = useState(false);
  const [sale, setSale] = useState({ customer_name: '', medicine_id: '', qty: 1 });

  const { state } = useLocation();
  useEffect(() => { if (state?.sale) setSaleOpen(true); }, [state]);

  const filtered = filter === 'All' ? orders : orders.filter((o) => o.status === filter);

  const openOrder = (o) => {
    setSelected(o);
    setNewStatus(ORDER_STATUSES.includes(o.status) ? o.status : 'Pending');
    setStatusNote('');
  };

  const updateStatus = async (e) => {
    e.preventDefault();
    setUpdating(true);
    try {
      const res = await apiFetch(`/orders/${encodeURIComponent(selected.id)}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status: newStatus, note: statusNote }),
      });
      showToast(res.message, 'success');
      setSelected(res.order);
      setStatusNote('');
      await onChanged();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setUpdating(false);
    }
  };

  const createSale = async (e) => {
    e.preventDefault();
    const medId = Number(sale.medicine_id || medicines[0]?.id);
    if (!medId) return;
    try {
      await apiFetch('/orders', {
        method: 'POST',
        body: JSON.stringify({
          customer_name: sale.customer_name || 'Walk-in Customer',
          items: [{ medicine_id: medId, qty: Number(sale.qty) }],
          status: 'Completed',
        }),
      });
      showToast('Walk-in sale recorded and stock updated!', 'success');
      setSaleOpen(false);
      setSale({ customer_name: '', medicine_id: '', qty: 1 });
      await onChanged();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div className="page-section">
      <div className="page-heading">
        <div>
          <span className="eyebrow">ORDER FULFILLMENT</span>
          <h1>Orders & Sales Management</h1>
          <p>Update order statuses across the full lifecycle — users see changes live in My Orders and Track Order.</p>
        </div>
        <button type="button" className="btn-primary" onClick={() => setSaleOpen(true)}>
          <Plus size={17} /> Record Walk-in Sale
        </button>
      </div>

      <div className="card">
        <div className="status-filter-pills">
          {['All', ...ORDER_STATUSES].map((st) => (
            <button
              key={st}
              type="button"
              className={`filter-chip ${filter === st ? 'active' : ''}`}
              onClick={() => setFilter(st)}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="table-wrap">
          <table>
            <thead><tr><th>Order ID</th><th>Customer</th><th>Items</th><th>Amount</th><th>Status</th><th>Created</th><th>Action</th></tr></thead>
            <tbody>
              {filtered.map((o) => (
                <tr key={o.id}>
                  <td><strong>#{o.id}</strong></td>
                  <td>{o.customer_name}</td>
                  <td>{(o.items || []).reduce((s, i) => s + Number(i.qty || i.quantity || 1), 0)}</td>
                  <td><strong>{money(o.amount)}</strong></td>
                  <td><span className={`status-pill pill-${(o.status || '').toLowerCase().replace(/\s+/g, '-')}`}>{o.status}</span></td>
                  <td>{o.created_at}</td>
                  <td>
                    <button type="button" className="btn-secondary btn-sm" onClick={() => openOrder(o)}>
                      Manage Status
                    </button>
                  </td>
                </tr>
              ))}
              {!filtered.length && <tr><td colSpan={7} className="empty-cell">No orders match this status.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {selected && (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setSelected(null)}>
          <div className="modal-card modal-lg">
            <div className="modal-head">
              <div>
                <span className="eyebrow">ORDER MANAGEMENT</span>
                <h3>Order #{selected.id} — {selected.customer_name}</h3>
              </div>
              <button type="button" className="icon-close" onClick={() => setSelected(null)}><X size={18} /></button>
            </div>

            <form onSubmit={updateStatus} className="status-update-box">
              <div className="form-grid-2">
                <div className="field-group">
                  <label className="field-label">Update Order Status</label>
                  <select value={newStatus} onChange={(e) => setNewStatus(e.target.value)}>
                    {ORDER_STATUSES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </div>
                <div className="field-group">
                  <label className="field-label">Tracking Note (optional)</label>
                  <input value={statusNote} onChange={(e) => setStatusNote(e.target.value)} placeholder="e.g. Handed over to courier" />
                </div>
              </div>
              <button type="submit" className="btn-primary" disabled={updating}>
                {updating ? <Loader2 size={16} className="spin" /> : <CheckCircle2 size={16} />} Save Status Update
              </button>
            </form>

            <div className="track-section">
              <h4>Items ({money(selected.amount)})</h4>
              {(selected.items || []).map((it, idx) => (
                <div className="track-item-row" key={idx}>
                  <span>{it.name}</span>
                  <small>{it.qty || it.quantity} × {money(it.price || it.unit_price)}</small>
                  <strong>{money((it.qty || it.quantity || 1) * (it.price || it.unit_price || 0))}</strong>
                </div>
              ))}
            </div>

            <div className="track-section">
              <h4>Status History & Timestamps</h4>
              <div className="audit-list">
                {(selected.status_history || []).slice().reverse().map((ev, i) => (
                  <div className="audit-item" key={i}>
                    <div className="audit-top"><strong>{ev.status}</strong><small>{ev.timestamp}</small></div>
                    <p>{ev.note}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {saleOpen && (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setSaleOpen(false)}>
          <div className="modal-card modal-sm">
            <div className="modal-head"><h3>Create Walk-in Sale</h3><button type="button" className="icon-close" onClick={() => setSaleOpen(false)}><X size={18} /></button></div>
            <form onSubmit={createSale} className="auth-form">
              <div className="field-group">
                <label className="field-label">Customer Name</label>
                <input value={sale.customer_name} onChange={(e) => setSale({ ...sale, customer_name: e.target.value })} placeholder="Walk-in Customer" />
              </div>
              <div className="field-group">
                <label className="field-label">Medicine</label>
                <select value={sale.medicine_id || medicines[0]?.id || ''} onChange={(e) => setSale({ ...sale, medicine_id: e.target.value })}>
                  {medicines.map((m) => <option key={m.id} value={m.id}>{m.name} (Stock: {m.stock} · {money(m.price)})</option>)}
                </select>
              </div>
              <div className="field-group">
                <label className="field-label">Quantity</label>
                <input type="number" min="1" value={sale.qty} onChange={(e) => setSale({ ...sale, qty: e.target.value })} required />
              </div>
              <button type="submit" className="btn-primary btn-full">Complete Sale & Deduct Stock</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function NearbyPharmaciesView() {
  const [places, setPlaces] = useState([]);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);

  const locate = () => {
    if (!navigator.geolocation) { setStatus('Geolocation not supported.'); return; }
    setLoading(true); setStatus('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lon } = pos.coords;
        try {
          const q = `[out:json][timeout:20];(node[amenity=pharmacy](around:6000,${lat},${lon});way[amenity=pharmacy](around:6000,${lat},${lon}););out center tags;`;
          const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: q, headers: { 'Content-Type': 'text/plain' } });
          const data = await res.json();
          const list = (data.elements || [])
            .map((p) => ({
              id: p.id,
              name: p.tags?.name || 'Pharmacy',
              address: [p.tags?.['addr:street'], p.tags?.['addr:city']].filter(Boolean).join(', ') || 'Address unlisted',
              lat: p.lat ?? p.center?.lat,
              lon: p.lon ?? p.center?.lon,
            }))
            .filter((p) => p.lat && p.lon);
          setPlaces(list);
          setStatus(list.length ? `Found ${list.length} pharmacies within 6 km.` : 'No pharmacies listed nearby.');
        } catch {
          setStatus('Unable to query OpenStreetMap right now.');
        } finally { setLoading(false); }
      },
      () => { setStatus('Location access denied.'); setLoading(false); }
    );
  };

  return (
    <div className="page-section">
      <div className="page-heading">
        <div>
          <span className="eyebrow">PARTNER NETWORK</span>
          <h1>Nearby Pharmacies</h1>
          <p>Locate pharmacies around your current coordinates using OpenStreetMap.</p>
        </div>
      </div>
      <div className="card nearby-hero">
        <span className="stat-icon" style={{ width: 56, height: 56 }}><MapPin size={26} /></span>
        <div>
          <h3>Find partner pharmacies</h3>
          <p className="muted-text">{status || 'Click below to search within 6 km.'}</p>
          <button type="button" className="btn-primary" onClick={locate} disabled={loading}>
            {loading ? <Loader2 size={16} className="spin" /> : <LocateFixed size={16} />} Search Nearby
          </button>
        </div>
      </div>
      {places.length > 0 && (
        <div className="pharmacy-grid" style={{ marginTop: 18 }}>
          {places.map((p) => (
            <div className="card pharmacy-item" key={p.id}>
              <span className="stat-icon"><Cross size={18} /></span>
              <div><strong>{p.name}</strong><p>{p.address}</p></div>
              <a className="text-link" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=18/${p.lat}/${p.lon}`}>Map →</a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ProfileView({ user, setUser }) {
  const { showToast } = useToast();
  const [form, setForm] = useState({ full_name: user.full_name || '', phone: user.phone || '', address: user.address || '' });
  const [saving, setSaving] = useState(false);
  const [pwForm, setPwForm] = useState({ current_password: '', new_password: '', confirm_password: '' });
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch('/auth/me', { method: 'PUT', body: JSON.stringify(form) });
      setUser(res.user);
      showToast('Admin profile updated.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally { setSaving(false); }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');
    if (!pwForm.current_password) {
      setPwError('Please enter your current password.');
      return;
    }
    const strength = getPasswordStrength(pwForm.new_password);
    if (strength.score < 5) {
      setPwError('New password must have at least 8 characters with uppercase, lowercase, number, and symbol.');
      return;
    }
    if (pwForm.new_password !== pwForm.confirm_password) {
      setPwError('New Password and Confirm Password do not match.');
      return;
    }
    setPwSaving(true);
    try {
      const res = await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(pwForm),
      });
      const msg = res.message || 'Password Updated Successfully.';
      setPwSuccess(msg);
      setPwForm({ current_password: '', new_password: '', confirm_password: '' });
      showToast(msg, 'success');
    } catch (err) {
      setPwError(err.message);
      showToast(err.message, 'error');
    } finally { setPwSaving(false); }
  };

  return (
    <div className="page-section">
      <div className="page-heading">
        <div>
          <span className="eyebrow">ACCOUNT & SECURITY</span>
          <h1>Administrator Profile</h1>
          <p>Update your contact details and change your administrator password.</p>
        </div>
      </div>
      <div className="profile-layout">
        <div className="card profile-summary">
          <div className="profile-avatar-lg"><Shield size={40} /></div>
          <h3>{user.full_name}</h3>
          <p>@{user.username}</p>
          <p className="muted-text">{user.email}</p>
          <span className="status-pill pill-processing" style={{ marginTop: 10 }}>Administrator</span>
        </div>
        <div className="profile-stack">
          <form className="card auth-form" onSubmit={submit}>
            <h3 style={{ margin: 0 }}>Profile Details</h3>
            <div className="field-group"><label className="field-label">Full Name</label><input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} required /></div>
            <div className="form-grid-2">
              <div className="field-group"><label className="field-label">Username</label><input value={user.username} disabled /></div>
              <div className="field-group"><label className="field-label">Email</label><input value={user.email} disabled /></div>
            </div>
            <div className="field-group"><label className="field-label">Phone</label><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            <div className="field-group"><label className="field-label">Office Address</label><textarea rows={3} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? <Loader2 size={16} className="spin" /> : <CheckCircle2 size={16} />} Save Profile
            </button>
          </form>

          <form className="card auth-form" onSubmit={changePassword}>
            <div className="section-mini-head">
              <KeyRound size={18} />
              <h3 style={{ margin: 0 }}>Change Password</h3>
            </div>
            {pwError && <div className="alert alert-error"><AlertCircle size={17} /><span>{pwError}</span></div>}
            {pwSuccess && <div className="alert alert-success"><CheckCircle2 size={17} /><span>{pwSuccess}</span></div>}
            <PasswordInput
              label="Current Password"
              value={pwForm.current_password}
              onChange={(e) => setPwForm({ ...pwForm, current_password: e.target.value })}
              placeholder="Enter current password"
              autoComplete="current-password"
            />
            <PasswordInput
              label="New Password"
              value={pwForm.new_password}
              onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })}
              placeholder="Create a strong new password"
              autoComplete="new-password"
              showStrength
            />
            <PasswordInput
              label="Confirm New Password"
              value={pwForm.confirm_password}
              onChange={(e) => setPwForm({ ...pwForm, confirm_password: e.target.value })}
              placeholder="Re-enter new password"
              autoComplete="new-password"
            />
            <button type="submit" className="btn-primary" disabled={pwSaving}>
              {pwSaving ? <><Loader2 size={16} className="spin" /> Updating...</> : <><KeyRound size={16} /> Update Password</>}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <ToastProvider>
      <App />
    </ToastProvider>
  </BrowserRouter>
);
