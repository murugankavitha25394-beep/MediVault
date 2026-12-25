import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  Home,
  Pill,
  ShoppingCart,
  MapPin,
  ShoppingBag,
  UserRound,
  LogOut,
  ChevronRight,
  X,
  Cross,
} from 'lucide-react';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: Home, end: true },
  { to: '/medicines', label: 'Medicine Store', icon: Pill },
  { to: '/cart', label: 'My Cart', icon: ShoppingCart },
  { to: '/orders', label: 'My Orders', icon: ShoppingBag },
  { to: '/nearby', label: 'Nearby Pharmacy', icon: MapPin },
  { to: '/profile', label: 'My Profile', icon: UserRound },
];

export default function Sidebar({ mobileOpen, setMobileOpen, cartCount, onLogout }) {
  return (
    <>
      {mobileOpen && <div className="sidebar-backdrop" onClick={() => setMobileOpen(false)} />}
      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <span className="brand-mark"><Cross size={20} /></span>
          <div>
            <b>MediVault</b>
            <small>USER PORTAL</small>
          </div>
          <button
            type="button"
            className="mobile-close"
            onClick={() => setMobileOpen(false)}
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        <div className="side-label">PATIENT MENU</div>
        <nav className="side-nav">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) => (isActive ? 'side-link active' : 'side-link')}
            >
              <span className="nav-bubble"><Icon size={17} /></span>
              <span>{label}</span>
              {label === 'My Cart' && cartCount > 0 && <b className="nav-badge">{cartCount}</b>}
              <ChevronRight className="nav-arrow" size={15} />
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button type="button" className="sidebar-logout" onClick={onLogout}>
            <LogOut size={17} />
            <span>Logout</span>
          </button>
        </div>
      </aside>
    </>
  );
}
