import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  UserCheck,
  UserX,
  Search,
  ShieldBan,
  ShieldCheck,
  Eye,
  X,
  Loader2,
  Clock3,
  ShoppingBag,
  Activity,
} from 'lucide-react';
import { apiFetch } from '../../api.js';
import { useToast } from '../Toast.jsx';

export default function UserManagementPage({ onUserChanged }) {
  const { showToast } = useToast();
  const [summary, setSummary] = useState({ total_users: 0, active_users: 0, blocked_users: 0 });
  const [users, setUsers] = useState([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [detailData, setDetailData] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState('logins');

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (query.trim()) qs.set('q', query.trim());
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      const res = await apiFetch(`/admin/users${qs.toString() ? `?${qs}` : ''}`);
      setSummary(res.summary || { total_users: 0, active_users: 0, blocked_users: 0 });
      setUsers(res.users || []);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [query, statusFilter, showToast]);

  useEffect(() => {
    const t = setTimeout(loadUsers, 220);
    return () => clearTimeout(t);
  }, [loadUsers]);

  const toggleBlock = async (u) => {
    const action = u.status === 'blocked' ? 'unblock' : 'block';
    setBusyId(u.id);
    try {
      const res = await apiFetch(`/admin/users/${u.id}/${action}`, { method: 'PUT' });
      showToast(res.message, 'success');
      await loadUsers();
      if (onUserChanged) onUserChanged();
      if (detailData?.user?.id === u.id) {
        setDetailData((d) => ({ ...d, user: res.user, active_sessions: action === 'block' ? 0 : d.active_sessions }));
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openDetails = async (u) => {
    setDetailTab('logins');
    setDetailData({ user: u });
    setDetailLoading(true);
    try {
      const res = await apiFetch(`/admin/users/${u.id}/activity`);
      setDetailData(res);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <div className="page-section">
      <div className="page-heading">
        <div>
          <span className="eyebrow">ACCESS GOVERNANCE</span>
          <h1>User Management</h1>
          <p>Monitor registered users, inspect login history, and block/unblock accounts with instant session revocation.</p>
        </div>
      </div>

      <div className="stats-grid stats-3">
        <div className="stat-card">
          <span className="stat-icon"><Users size={20} /></span>
          <div><small>Total Registered Users</small><strong>{summary.total_users}</strong></div>
        </div>
        <div className="stat-card">
          <span className="stat-icon icon-ok"><UserCheck size={20} /></span>
          <div><small>Active Users</small><strong>{summary.active_users}</strong></div>
        </div>
        <div className="stat-card">
          <span className="stat-icon icon-danger-bg"><UserX size={20} /></span>
          <div><small>Blocked Users</small><strong>{summary.blocked_users}</strong></div>
        </div>
      </div>

      <div className="card">
        <div className="toolbar-row">
          <div className="search-field">
            <Search size={17} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by username, full name, or email..."
            />
          </div>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="blocked">Blocked Only</option>
          </select>
        </div>

        {loading ? (
          <div className="loading-box"><Loader2 size={24} className="spin" /> Loading users...</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>User</th>
                  <th>Email</th>
                  <th>Registered</th>
                  <th>Last Login</th>
                  <th>Orders</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div className="user-cell">
                        <span className="mini-avatar">{(u.full_name || u.username)[0]?.toUpperCase()}</span>
                        <div>
                          <strong>{u.full_name}</strong>
                          <small>@{u.username}</small>
                        </div>
                      </div>
                    </td>
                    <td>{u.email}</td>
                    <td>{u.created_at || '—'}</td>
                    <td>{u.last_login || 'Never'}</td>
                    <td>{u.order_count || 0}</td>
                    <td>
                      <span className={`status-pill ${u.status === 'blocked' ? 'pill-cancelled' : 'pill-completed'}`}>
                        {u.status === 'blocked' ? 'Blocked' : 'Active'}
                      </span>
                    </td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="btn-secondary btn-sm" onClick={() => openDetails(u)}>
                          <Eye size={14} /> Details
                        </button>
                        <button
                          type="button"
                          className={`btn-sm ${u.status === 'blocked' ? 'btn-ok-outline' : 'btn-danger-outline'}`}
                          disabled={busyId === u.id}
                          onClick={() => toggleBlock(u)}
                        >
                          {busyId === u.id ? <Loader2 size={14} className="spin" /> : u.status === 'blocked' ? <ShieldCheck size={14} /> : <ShieldBan size={14} />}
                          {u.status === 'blocked' ? 'Unblock' : 'Block'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!users.length && (
                  <tr>
                    <td colSpan={7} className="empty-cell">No registered users match your filter.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {detailData && (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setDetailData(null)}>
          <div className="modal-card modal-xl">
            <div className="modal-head">
              <div>
                <span className="eyebrow">USER DETAILS & AUDIT</span>
                <h3>{detailData.user.full_name} (@{detailData.user.username})</h3>
                <p className="muted-text" style={{ margin: '4px 0 0' }}>{detailData.user.email}</p>
              </div>
              <button type="button" className="icon-close" onClick={() => setDetailData(null)}><X size={19} /></button>
            </div>

            <div className="detail-meta-bar">
              <div><small>Account Status</small><span className={`status-pill ${detailData.user.status === 'blocked' ? 'pill-cancelled' : 'pill-completed'}`}>{detailData.user.status}</span></div>
              <div><small>Active Sessions</small><strong>{detailData.active_sessions ?? '—'}</strong></div>
              <div><small>Last Login</small><strong>{detailData.user.last_login || 'Never'}</strong></div>
              <div><small>Registered</small><strong>{detailData.user.created_at || '—'}</strong></div>
            </div>

            <div className="tabs-row">
              <button type="button" className={`tab-btn ${detailTab === 'logins' ? 'active' : ''}`} onClick={() => setDetailTab('logins')}>
                <Clock3 size={15} /> Login History ({detailData.login_history?.length || 0})
              </button>
              <button type="button" className={`tab-btn ${detailTab === 'orders' ? 'active' : ''}`} onClick={() => setDetailTab('orders')}>
                <ShoppingBag size={15} /> Orders ({detailData.orders?.length || 0})
              </button>
              <button type="button" className={`tab-btn ${detailTab === 'activity' ? 'active' : ''}`} onClick={() => setDetailTab('activity')}>
                <Activity size={15} /> Activity Logs ({detailData.activity_logs?.length || 0})
              </button>
            </div>

            {detailLoading ? (
              <div className="loading-box"><Loader2 size={22} className="spin" /> Fetching audit records...</div>
            ) : (
              <div className="tab-body">
                {detailTab === 'logins' && (
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Time</th><th>Portal</th><th>Result</th><th>Reason</th><th>IP</th></tr></thead>
                      <tbody>
                        {(detailData.login_history || []).map((lh) => (
                          <tr key={lh.id}>
                            <td>{lh.login_at}</td>
                            <td>{lh.portal}</td>
                            <td><span className={`status-pill ${lh.success ? 'pill-completed' : 'pill-cancelled'}`}>{lh.success ? 'Success' : 'Failed'}</span></td>
                            <td>{lh.failure_reason || '—'}</td>
                            <td>{lh.ip_address || '—'}</td>
                          </tr>
                        ))}
                        {!(detailData.login_history || []).length && <tr><td colSpan={5} className="empty-cell">No login history recorded.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                )}

                {detailTab === 'orders' && (
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Order ID</th><th>Date</th><th>Items</th><th>Amount</th><th>Status</th></tr></thead>
                      <tbody>
                        {(detailData.orders || []).map((o) => (
                          <tr key={o.id}>
                            <td><strong>#{o.id}</strong></td>
                            <td>{o.created_at}</td>
                            <td>{(o.items || []).reduce((s, i) => s + Number(i.qty || i.quantity || 1), 0)}</td>
                            <td>₹{Number(o.amount).toFixed(2)}</td>
                            <td><span className={`status-pill pill-${(o.status || '').toLowerCase().replace(/\s+/g, '-')}`}>{o.status}</span></td>
                          </tr>
                        ))}
                        {!(detailData.orders || []).length && <tr><td colSpan={5} className="empty-cell">This user has not placed any orders yet.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                )}

                {detailTab === 'activity' && (
                  <div className="audit-list">
                    {(detailData.activity_logs || []).map((log) => (
                      <div className="audit-item" key={log.id}>
                        <div className="audit-top">
                          <strong>{log.action}</strong>
                          <small>{log.created_at}</small>
                        </div>
                        <p>{log.details}</p>
                      </div>
                    ))}
                    {!(detailData.activity_logs || []).length && <p className="empty-cell">No activity logs recorded.</p>}
                  </div>
                )}
              </div>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className={detailData.user.status === 'blocked' ? 'btn-primary' : 'btn-danger'}
                onClick={() => toggleBlock(detailData.user)}
              >
                {detailData.user.status === 'blocked' ? <><ShieldCheck size={16} /> Unblock User</> : <><ShieldBan size={16} /> Block User & Revoke Sessions</>}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setDetailData(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
