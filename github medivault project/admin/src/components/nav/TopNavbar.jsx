import React from 'react';
import { NavLink } from 'react-router-dom';
import { Menu, RefreshCw, LogOut, Shield } from 'lucide-react';
import BackendStatus from '../BackendStatus.jsx';
import ThemeControls from '../ThemeControls.jsx';

export default function TopNavbar({ pageTitle, user, onToggleMenu, onRefresh, onLogout }) {
  const displayName = user?.full_name || user?.name || user?.username || 'Admin';
  return (
    <header className="topbar">
      <div className="topbar-left">
        <button type="button" className="mobile-menu-btn" onClick={onToggleMenu} aria-label="Toggle menu">
          <Menu size={20} />
        </button>
        <div className="topbar-title">
          <h2>{pageTitle}</h2>
          <small>MediVault Pharmacy Administration</small>
        </div>
      </div>

      <div className="topbar-right">
        <BackendStatus />
        <ThemeControls />
        {onRefresh && (
          <button type="button" className="icon-btn" onClick={onRefresh} title="Refresh live data" aria-label="Refresh">
            <RefreshCw size={16} />
          </button>
        )}
        <NavLink to="/profile" className="topbar-profile" title={displayName}>
          <span className="avatar-badge"><Shield size={15} /></span>
          <span className="topbar-name">{displayName}</span>
        </NavLink>
        <button type="button" className="icon-logout" onClick={onLogout} title="Logout" aria-label="Logout">
          <LogOut size={16} />
        </button>
      </div>
    </header>
  );
}
