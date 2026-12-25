import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, NavLink, Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Cross,
  LocateFixed,
  MapPin,
  Minus,
  Package,
  Plus,
  Search,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  UserRound,
  ShieldCheck,
  Loader2,
  Eye,
  Github,
  KeyRound,
  AlertCircle,
} from 'lucide-react';
import { apiFetch, getPasswordStrength } from './api.js';
import { ToastProvider, useToast } from './components/Toast.jsx';
import Sidebar from './components/Sidebar.jsx';
import Navbar from './components/Navbar.jsx';
import OrderTrackerModal from './components/OrderTrackerModal.jsx';
import HeroCarousel from './components/HeroCarousel.jsx';
import PasswordInput from './components/PasswordInput.jsx';
import {
  LoginPage,
  RegisterPage,
  ForgotPasswordPage,
  GitHubCallbackPage,
} from './components/AuthPages.jsx';
import './style.css';
import ActivityCalendar from './components/ActivityCalendar.jsx';
import { applySavedTheme } from './components/ThemeControls.jsx';
import { PHOTO, medImage, onImgError } from './media.js';

applySavedTheme();

const money = (n) => `₹${Number(n || 0).toFixed(2)}`;

function App() {
  const { showToast } = useToast();
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [medicines, setMedicines] = useState([]);
  const [orders, setOrders] = useState([]);
  const [cart, setCart] = useState([]);
  const [cartLoaded, setCartLoaded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [trackOrderId, setTrackOrderId] = useState(null);
  const [logoutConfirm, setLogoutConfirm] = useState(false);

  const loadWorkspace = useCallback(async () => {
    const [m, o, c] = await Promise.all([
      apiFetch('/medicines'),
      apiFetch('/user/orders'),
      apiFetch('/cart'),
    ]);
    setMedicines(m.medicines || []);
    setOrders(o.orders || []);
    setCart(c.cart || []);
    setCartLoaded(true);
  }, []);

  // Restore existing secure HTTP-only cookie session on load
  useEffect(() => {
    let active = true;
    apiFetch('/auth/me')
      .then((res) => {
        if (!active) return;
        if (res.user?.role === 'user') {
          setUser(res.user);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!user) return;
    loadWorkspace().catch((err) => {
      showToast(err.message, 'error');
      if (err.status === 401 || err.status === 403) {
        setUser(null);
        setCartLoaded(false);
      }
    });
  }, [user, loadWorkspace, showToast]);

  // Persist cart changes to backend DB
  useEffect(() => {
    if (!user || !cartLoaded) return;
    const t = setTimeout(() => {
      apiFetch('/cart', {
        method: 'PUT',
        body: JSON.stringify({ items: cart }),
      }).catch(() => {});
    }, 350);
    return () => clearTimeout(t);
  }, [cart, cartLoaded, user]);

  const handleLogout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {}
    setUser(null);
    setOrders([]);
    setCart([]);
    setCartLoaded(false);
    setLogoutConfirm(false);
    showToast('Logged out successfully.', 'info');
  };

  const addToCart = (med) => {
    if (!med.stock) {
      showToast(`${med.name} is currently out of stock.`, 'error');
      return;
    }
    setCart((old) => {
      const found = old.find((x) => x.id === med.id);
      if (found) {
        return old.map((x) =>
          x.id === med.id ? { ...x, qty: Math.min(x.qty + 1, med.stock) } : x
        );
      }
      return [...old, { ...med, qty: 1 }];
    });
    showToast(`Added ${med.name} to cart.`, 'success', 2200);
  };

  const changeQty = (id, delta) => {
    setCart((old) =>
      old
        .map((x) =>
          x.id === id
            ? { ...x, qty: Math.max(0, Math.min(x.stock || 999, x.qty + delta)) }
            : x
        )
        .filter((x) => x.qty > 0)
    );
  };

  const placeOrder = async (shippingAddress) => {
    if (!cart.length) return null;
    try {
      const res = await apiFetch('/orders', {
        method: 'POST',
        body: JSON.stringify({
          items: cart.map((x) => ({ medicine_id: x.id, qty: x.qty })),
          shipping_address: shippingAddress || user?.address || '',
        }),
      });
      setCart([]);
      await loadWorkspace();
      showToast(`Order #${res.order.id} placed successfully!`, 'success');
      return res.order;
    } catch (err) {
      showToast(err.message, 'error');
      if (err.status === 401 || err.status === 403) {
        setUser(null);
      }
      return null;
    }
  };

  if (!authChecked) {
    return (
      <div className="boot-screen">
        <Loader2 className="spin" size={32} />
        <p>Connecting to MediVault...</p>
      </div>
    );
  }

  const cartCount = cart.reduce((s, x) => s + Number(x.qty || 0), 0);

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage onAuthenticated={setUser} />} />
        <Route path="/register" element={<RegisterPage onAuthenticated={setUser} />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/oauth/callback" element={<GitHubCallbackPage onAuthenticated={setUser} />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <div className="app-shell">
      <Sidebar
        mobileOpen={mobileOpen}
        setMobileOpen={setMobileOpen}
        cartCount={cartCount}
        onLogout={() => setLogoutConfirm(true)}
      />

      <div className="main-area">
        <Navbar
          user={user}
          cartCount={cartCount}
          onToggleMenu={() => setMobileOpen((v) => !v)}
          onLogout={() => setLogoutConfirm(true)}
        />

        <main className="content">
          <Routes>
            <Route
              path="/"
              element={
                <Dashboard
                  user={user}
                  medicines={medicines}
                  orders={orders}
                  cartCount={cartCount}
                  add={addToCart}
                  onTrack={setTrackOrderId}
                />
              }
            />
            <Route path="/medicines" element={<MedicineStore medicines={medicines} add={addToCart} />} />
            <Route path="/product/:id" element={<ProductDetails medicines={medicines} add={addToCart} />} />
            <Route path="/cart" element={<Cart user={user} cart={cart} changeQty={changeQty} placeOrder={placeOrder} />} />
            <Route path="/orders" element={<Orders orders={orders} onRefresh={loadWorkspace} onTrack={setTrackOrderId} />} />
            <Route path="/nearby" element={<Nearby />} />
            <Route path="/profile" element={<Profile user={user} setUser={setUser} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>

        <footer className="app-footer">
          <span>© {new Date().getFullYear()} MediVault · Medical Pharmacy Management System</span>
          <span>Secured with Argon2id & HTTP-Only Sessions</span>
        </footer>
      </div>

      {trackOrderId && (
        <OrderTrackerModal orderId={trackOrderId} onClose={() => setTrackOrderId(null)} />
      )}

      {logoutConfirm && (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setLogoutConfirm(false)}>
          <div className="modal-card modal-sm">
            <h3>Sign out of MediVault?</h3>
            <p className="muted-text">Your current session will be revoked securely.</p>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setLogoutConfirm(false)}>
                Cancel
              </button>
              <button type="button" className="btn-danger" onClick={handleLogout}>
                Yes, Logout
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Dashboard({ user, medicines, orders, cartCount, add, onTrack }) {
  const nav = useNavigate();
  const featured = medicines.slice(0, 4);
  const availableCount = medicines.filter((m) => m.stock > 0).length;

  return (
    <>
      <section className="welcome-hero">
        <div>
          <span className="hero-eyebrow"><ShieldCheck size={14} /> YOUR HEALTH, OUR PRIORITY</span>
          <h1>Hello, {user.full_name || user.username}!<br /><em>Care made smarter.</em></h1>
          <p>Order verified pharmacy essentials, monitor live delivery updates, and manage your prescriptions in one secure workspace.</p>
          <div className="hero-actions">
            <button type="button" className="btn-hero-light" onClick={() => nav('/medicines')}>
              Explore Medicines <ArrowRight size={16} />
            </button>
            <button type="button" className="btn-hero-outline" onClick={() => nav('/nearby')}>
              <MapPin size={16} /> Nearby Pharmacy
            </button>
          </div>
        </div>
        <img src={PHOTO.Healthcare} onError={onImgError()} alt="Healthcare" className="hero-art-img" style={{ objectFit: 'cover', borderRadius: 18 }} />
      </section>

      <div className="stats-grid">
        <button type="button" className="stat-card" onClick={() => nav('/medicines')}>
          <span className="stat-icon"><Package size={20} /></span>
          <div><small>Available Medicines</small><strong>{availableCount}</strong></div>
        </button>
        <button type="button" className="stat-card" onClick={() => nav('/orders')}>
          <span className="stat-icon"><ShoppingBag size={20} /></span>
          <div><small>Total Orders</small><strong>{orders.length}</strong></div>
        </button>
        <button type="button" className="stat-card" onClick={() => nav('/cart')}>
          <span className="stat-icon"><ShoppingCart size={20} /></span>
          <div><small>Items in Cart</small><strong>{cartCount}</strong></div>
        </button>
        <button
          type="button"
          className="stat-card"
          onClick={() => (orders[0] ? onTrack(orders[0].id) : nav('/orders'))}
        >
          <span className="stat-icon"><Activity size={20} /></span>
          <div><small>Latest Order</small><strong className="stat-sm">{orders[0]?.status || 'No orders yet'}</strong></div>
        </button>
      </div>

      <div className="photo-cards">
        {[['Medicine Store', PHOTO.Tablet, '/medicines'], ['My Orders', PHOTO.Sales, '/orders'], ['Nearby Pharmacies', PHOTO.Pharmacy, '/nearby']].map(([title, src, to]) => (
          <button type="button" className="photo-card" key={to} onClick={() => nav(to)}>
            <img src={src} onError={onImgError()} alt="" /><b>{title}</b>
          </button>
        ))}
      </div>

      <HeroCarousel />

      <ActivityCalendar events={orders.map((o) => ({ at: o.created_at, title: `Order #${o.id} · ${money(o.amount)}`, sub: o.status, onClick: () => onTrack(o.id) }))} />

      <section className="section-block">
        <div className="section-head">
          <div>
            <span className="eyebrow">POPULAR PICKS</span>
            <h2>Featured Medicines</h2>
          </div>
          <button type="button" className="text-link" onClick={() => nav('/medicines')}>
            View all <ArrowRight size={15} />
          </button>
        </div>
        <div className="product-grid">
          {featured.map((m) => <ProductCard key={m.id} item={m} add={add} />)}
        </div>
      </section>
    </>
  );
}

function ProductCard({ item, add }) {
  const nav = useNavigate();
  return (
    <article className="product-card">
      <button type="button" className="product-img-btn" onClick={() => nav(`/product/${item.id}`)}>
        <img
          src={medImage(item)}
          onError={onImgError(item.category)}
          alt={item.name}
        />
        <span className="cat-badge">{item.category}</span>
      </button>
      <div className="product-body">
        <h3 onClick={() => nav(`/product/${item.id}`)}>{item.name}</h3>
        <p>{item.uses || item.description}</p>
        <div className="product-foot">
          <div>
            <strong>{money(item.price)}</strong>
            <small className={item.stock === 0 ? 'text-danger' : item.stock < 20 ? 'text-warn' : 'text-ok'}>
              {item.stock === 0 ? 'Out of stock' : `${item.stock} in stock`}
            </small>
          </div>
          <button type="button" className="btn-add" disabled={!item.stock} onClick={() => add(item)}>
            <Plus size={15} /> Add
          </button>
        </div>
      </div>
    </article>
  );
}

function MedicineStore({ medicines, add }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('All');
  const cats = ['All', ...new Set(medicines.map((x) => x.category))];
  const filtered = useMemo(
    () =>
      medicines.filter(
        (x) =>
          (cat === 'All' || x.category === cat) &&
          `${x.name} ${x.description} ${x.uses}`.toLowerCase().includes(q.toLowerCase())
      ),
    [medicines, q, cat]
  );

  return (
    <>
      <PageTitle eyebrow="MEDICINE STORE" title="Find your essentials" desc="Search our live pharmacy inventory and add medicines to your cart." />
      <div className="store-toolbar">
        <div className="search-field">
          <Search size={18} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search medicine name, category, or use..." />
        </div>
        <select value={cat} onChange={(e) => setCat(e.target.value)}>
          {cats.map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>
      <p className="muted-text" style={{ marginBottom: 14 }}>{filtered.length} product(s) found</p>
      {filtered.length ? (
        <div className="product-grid">{filtered.map((m) => <ProductCard key={m.id} item={m} add={add} />)}</div>
      ) : (
        <div className="empty-card"><Search size={30} /><h3>No medicines found</h3><p>Try another search term or category.</p></div>
      )}
    </>
  );
}

function ProductDetails({ medicines, add }) {
  const { id } = useParams();
  const nav = useNavigate();
  const item = medicines.find((m) => String(m.id) === String(id));
  if (!item) {
    return <div className="empty-card"><Search size={30} /><h3>Product not found</h3><button type="button" className="btn-primary" onClick={() => nav('/medicines')}>Back to Store</button></div>;
  }
  return (
    <>
      <button type="button" className="text-link" style={{ marginBottom: 14 }} onClick={() => nav(-1)}>← Back</button>
      <div className="detail-layout">
        <div className="detail-img-box">
          <img src={medImage(item)} onError={onImgError(item.category)} alt={item.name} />
        </div>
        <div className="detail-info">
          <span className="cat-pill">{item.category}</span>
          <h1>{item.name}</h1>
          <strong className="detail-price">{money(item.price)}</strong>
          <p className={item.stock > 0 ? 'text-ok' : 'text-danger'}>
            {item.stock > 0 ? `${item.stock} units available` : 'Out of stock'}
          </p>
          <div className="detail-block"><h4>Description</h4><p>{item.description || 'Pharmacy healthcare product.'}</p></div>
          <div className="detail-block"><h4>Uses</h4><p>{item.uses || 'Refer to product label.'}</p></div>
          <div className="detail-block"><h4>Usage Information</h4><p>{item.dose_info || item.doseInfo || 'Follow label or qualified healthcare professional advice.'}</p></div>
          <button type="button" className="btn-primary" disabled={!item.stock} onClick={() => add(item)}>
            <Plus size={17} /> Add to Cart
          </button>
        </div>
      </div>
    </>
  );
}

function Cart({ user, cart, changeQty, placeOrder }) {
  const [address, setAddress] = useState(user?.address || '');
  const [placing, setPlacing] = useState(false);
  const [placed, setPlaced] = useState(null);
  const total = cart.reduce((s, x) => s + Number(x.price) * Number(x.qty), 0);

  const submit = async () => {
    setPlacing(true);
    const ord = await placeOrder(address);
    setPlacing(false);
    if (ord) setPlaced(ord);
  };

  if (placed) {
    return (
      <div className="empty-card success-card">
        <CheckCircle2 size={46} className="text-ok" />
        <h2>Order placed successfully!</h2>
        <p>Your order number is <strong>#{placed.id}</strong>. Status: <strong>{placed.status}</strong></p>
        <NavLink to="/orders" className="btn-primary">Track My Orders <ArrowRight size={16} /></NavLink>
      </div>
    );
  }

  return (
    <>
      <PageTitle eyebrow="MY CART" title="Review your cart" desc="Verify item quantities and shipping address before placing your order." />
      {!cart.length ? (
        <div className="empty-card">
          <ShoppingCart size={32} />
          <h3>Your cart is empty</h3>
          <p>Browse our medicine store to add items.</p>
          <NavLink to="/medicines" className="btn-primary">Browse Medicines</NavLink>
        </div>
      ) : (
        <div className="cart-layout">
          <div className="card">
            {cart.map((x) => (
              <div className="cart-row" key={x.id}>
                <img src={medImage(x)} onError={onImgError(x.category)} alt={x.name} />
                <div className="cart-meta">
                  <strong>{x.name}</strong>
                  <small>{money(x.price)} each</small>
                  <div className="qty-control">
                    <button type="button" onClick={() => changeQty(x.id, -1)}><Minus size={14} /></button>
                    <b>{x.qty}</b>
                    <button type="button" onClick={() => changeQty(x.id, 1)} disabled={x.qty >= (x.stock || 999)}><Plus size={14} /></button>
                  </div>
                </div>
                <strong>{money(x.price * x.qty)}</strong>
                <button type="button" className="icon-danger" onClick={() => changeQty(x.id, -x.qty)} aria-label="Remove item">
                  <Trash2 size={17} />
                </button>
              </div>
            ))}
          </div>

          <aside className="card summary-box">
            <h3>Order Summary</h3>
            <div className="summary-line"><span>Items ({cart.reduce((s, x) => s + x.qty, 0)})</span><strong>{money(total)}</strong></div>
            <div className="summary-line"><span>Delivery</span><strong>Free</strong></div>
            <div className="field-group" style={{ marginTop: 14 }}>
              <label className="field-label">Delivery Address</label>
              <textarea
                rows={3}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Enter your delivery address..."
              />
            </div>
            <div className="summary-total"><span>Total</span><strong>{money(total)}</strong></div>
            <button type="button" className="btn-primary btn-full" onClick={submit} disabled={placing}>
              {placing ? <><Loader2 size={17} className="spin" /> Placing order...</> : <>Place Order <ArrowRight size={16} /></>}
            </button>
          </aside>
        </div>
      )}
    </>
  );
}

function Orders({ orders, onRefresh, onTrack }) {
  return (
    <>
      <div className="page-head-row">
        <PageTitle eyebrow="ORDER HISTORY" title="My Orders" desc="Track your live order statuses updated by the pharmacy admin." />
        <button type="button" className="btn-secondary" onClick={onRefresh}>Refresh Status</button>
      </div>

      {!orders.length ? (
        <div className="empty-card">
          <ShoppingBag size={32} />
          <h3>No orders yet</h3>
          <p>Your placed orders will appear here with real-time tracking.</p>
          <NavLink to="/medicines" className="btn-primary">Shop Medicines</NavLink>
        </div>
      ) : (
        <div className="orders-grid">
          {orders.map((o) => {
            const pillKey = (o.status || 'Pending').toLowerCase().replace(/\s+/g, '-');
            return (
              <article className="card order-card" key={o.id}>
                <div className="order-top">
                  <div>
                    <small className="eyebrow">ORDER ID</small>
                    <strong>#{o.id}</strong>
                  </div>
                  <span className={`status-pill pill-${pillKey}`}>{o.status}</span>
                </div>
                <p className="order-date"><Clock3 size={14} /> {o.created_at || o.date}</p>
                <div className="order-chips">
                  {(o.items || []).map((it, idx) => (
                    <span key={idx}>{it.name} × {it.qty || it.quantity}</span>
                  ))}
                </div>
                <div className="order-bottom">
                  <strong>{money(o.amount)}</strong>
                  <button type="button" className="btn-secondary btn-sm" onClick={() => onTrack(o.id)}>
                    <Eye size={15} /> Track Order
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

function Nearby() {
  const [state, setState] = useState('idle');
  const [places, setPlaces] = useState([]);
  const [error, setError] = useState('');

  const locate = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by your browser.');
      return;
    }
    setState('loading');
    setError('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lon } = pos.coords;
        try {
          const query = `[out:json][timeout:20];(node[amenity=pharmacy](around:5000,${lat},${lon});way[amenity=pharmacy](around:5000,${lat},${lon}););out center tags;`;
          const res = await fetch('https://overpass-api.de/api/interpreter', {
            method: 'POST',
            body: query,
            headers: { 'Content-Type': 'text/plain' },
          });
          if (!res.ok) throw new Error('Could not fetch pharmacy listings.');
          const data = await res.json();
          const list = (data.elements || [])
            .map((p) => ({
              id: p.id,
              name: p.tags?.name || p.tags?.['name:en'] || 'Pharmacy',
              address: [p.tags?.['addr:street'], p.tags?.['addr:city']].filter(Boolean).join(', '),
              lat: p.lat ?? p.center?.lat,
              lon: p.lon ?? p.center?.lon,
              phone: p.tags?.phone || p.tags?.['contact:phone'] || '',
            }))
            .filter((p) => p.lat && p.lon);
          setPlaces(list);
          setState('done');
          if (!list.length) setError('No mapped pharmacies found within 5 km.');
        } catch (e) {
          setError(e.message || 'Unable to load nearby pharmacies.');
          setState('error');
        }
      },
      () => {
        setError('Location permission denied. Please enable location access.');
        setState('error');
      }
    );
  };

  return (
    <>
      <PageTitle eyebrow="LOCAL DISCOVERY" title="Nearby Pharmacies" desc="Discover pharmacies mapped within 5 km of your current location." />
      <div className="card nearby-hero">
        <div className="nearby-icon"><MapPin size={32} /></div>
        <div>
          <h3>Find pharmacies around you</h3>
          <p className="muted-text">Uses your browser location only for this search.</p>
          <button type="button" className="btn-primary" onClick={locate} disabled={state === 'loading'}>
            {state === 'loading' ? <Loader2 size={16} className="spin" /> : <LocateFixed size={16} />}
            {state === 'loading' ? 'Searching...' : 'Use Current Location'}
          </button>
        </div>
      </div>
      {error && <div className="alert alert-error" style={{ marginTop: 16 }}>{error}</div>}
      {places.length > 0 && (
        <div className="pharmacy-grid" style={{ marginTop: 18 }}>
          {places.map((p) => (
            <div className="card pharmacy-item" key={p.id}>
              <span className="stat-icon"><Cross size={18} /></span>
              <div>
                <strong>{p.name}</strong>
                <p>{p.address || 'Address not listed'}</p>
                {p.phone && <small>{p.phone}</small>}
              </div>
              <a href={`https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=18/${p.lat}/${p.lon}`} target="_blank" rel="noreferrer" className="text-link">
                Map <ArrowRight size={14} />
              </a>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Profile({ user, setUser }) {
  const { showToast } = useToast();
  const [form, setForm] = useState({
    full_name: user.full_name || user.name || '',
    phone: user.phone || '',
    address: user.address || '',
  });
  const [saving, setSaving] = useState(false);
  const [pwForm, setPwForm] = useState({ current_password: '', new_password: '', confirm_password: '' });
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch('/auth/me', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      setUser(res.user);
      showToast('Profile updated successfully.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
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
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <>
      <PageTitle eyebrow="MY ACCOUNT" title="Profile & Security" desc="Manage your personal information and change your account password." />
      <div className="profile-layout">
        <div className="card profile-summary">
          <div className="profile-avatar-lg">
            {user.avatar_url ? <img src={user.avatar_url} alt={user.full_name} /> : <UserRound size={42} />}
          </div>
          <h3>{user.full_name}</h3>
          <p>@{user.username}</p>
          <p className="muted-text">{user.email}</p>
          <div className="profile-badges">
            <span className="status-pill pill-completed">Account Active</span>
            {user.github_linked && <span className="status-pill pill-confirmed"><Github size={12} /> GitHub Linked</span>}
          </div>
          <small className="muted-text" style={{ marginTop: 14, display: 'block' }}>
            Last login: {user.last_login || 'Just now'}
          </small>
        </div>

        <div className="profile-stack">
          <form className="card profile-form" onSubmit={submit}>
            <h3>Personal Details</h3>
            <div className="field-group">
              <label className="field-label">Full Name</label>
              <input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} required />
            </div>
            <div className="form-grid-2">
              <div className="field-group">
                <label className="field-label">Username</label>
                <input value={user.username} disabled />
              </div>
              <div className="field-group">
                <label className="field-label">Email Address</label>
                <input value={user.email} disabled />
              </div>
            </div>
            <div className="field-group">
              <label className="field-label">Phone Number</label>
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Enter phone number" />
            </div>
            <div className="field-group">
              <label className="field-label">Delivery Address</label>
              <textarea rows={3} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Enter your address" />
            </div>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? <><Loader2 size={16} className="spin" /> Saving...</> : <><CheckCircle2 size={16} /> Save Profile</>}
            </button>
          </form>

          <form className="card profile-form" onSubmit={changePassword}>
            <div className="section-mini-head">
              <KeyRound size={18} className="text-purple" />
              <h3>Change Password</h3>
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
    </>
  );
}

function PageTitle({ eyebrow, title, desc }) {
  return (
    <div className="page-title">
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      <p>{desc}</p>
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
