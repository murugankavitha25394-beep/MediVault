import React from 'react';
import { NavLink } from 'react-router-dom';
import { Menu, ShoppingCart, UserRound, LogOut } from 'lucide-react';
import BackendStatus from './BackendStatus.jsx';
import ThemeControls from './ThemeControls.jsx';

export default function Navbar({ user, cartCount, onToggleMenu, onLogout }) {
  const displayName = user?.full_name || user?.name || user?.username || 'User';
  return (
    <header className="topbar">
      <div className="topbar-left">
        <button type="button" className="mobile-menu-btn" onClick={onToggleMenu} aria-label="Toggle menu">
          <Menu size={20} />
        </button>
        <div className="topbar-title">
          <h2>MediVault Pharmacy</h2>
          <small>Trusted medicines & live order tracking</small>
        </div>
      </div>

      <div className="topbar-right">
        <BackendStatus />
        <ThemeControls />
        <NavLink to="/cart" className="topbar-cart">
          <ShoppingCart size={18} />
          <span>Cart</span>
          <b>{cartCount}</b>
        </NavLink>
        <NavLink to="/profile" className="topbar-profile" title={displayName}>
          {user?.avatar_url ? (
            <img src={user.avatar_url} alt={displayName} />
          ) : (
            <UserRound size={17} />
          )}
          <span className="topbar-name">{displayName}</span>
        </NavLink>
        <button type="button" className="icon-logout" onClick={onLogout} title="Logout" aria-label="Logout">
          <LogOut size={17} />
        </button>
      </div>
    </header>
  );
}
