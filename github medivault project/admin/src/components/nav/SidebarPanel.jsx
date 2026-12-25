import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  Pill,
  ShoppingCart,
  Users,
  MapPin,
  UserCheck,
  LogOut,
  X,
  Cross,
  ChevronRight,
} from 'lucide-react';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/users', label: 'User Management', icon: Users },
  { to: '/inventory', label: 'Medicine Inventory', icon: Pill },
  { to: '/orders', label: 'Orders & Sales', icon: ShoppingCart },
  { to: '/nearby-pharmacies', label: 'Nearby Pharmacies', icon: MapPin },
  { to: '/profile', label: 'My Profile', icon: UserCheck },
];

export default function SidebarPanel({ mobileOpen, setMobileOpen, onLogout }) {
  return (
    <>
      {mobileOpen && <div className="sidebar-backdrop" onClick={() => setMobileOpen(false)} />}
      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <span className="brand-mark"><Cross size={20} /></span>
          <div>
            <b>MediVault</b>
            <small>ADMIN COMMAND</small>
          </div>
          <button type="button" className="mobile-close" onClick={() => setMobileOpen(false)} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="side-label">MANAGEMENT</div>
        <nav className="side-nav">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) => (isActive ? 'side-link active' : 'side-link')}
            >
              <span className="nav-bubble"><Icon size={17} /></span>
              <span>{label}</span>
              <ChevronRight className="nav-arrow" size={14} />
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
