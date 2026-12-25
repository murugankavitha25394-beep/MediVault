import React, { useEffect, useState } from 'react';
import { X, CheckCircle2, Clock3, Package, Truck, ShieldCheck, XCircle, Loader2 } from 'lucide-react';
import { apiFetch } from '../api.js';

const STEPS = [
  'Pending',
  'Confirmed',
  'Processing',
  'Shipped',
  'Out for Delivery',
  'Completed',
];

const money = (n) => `₹${Number(n || 0).toFixed(2)}`;

export default function OrderTrackerModal({ orderId, onClose }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [order, setOrder] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    apiFetch(`/orders/${encodeURIComponent(orderId)}/track`)
      .then((res) => {
        if (active) setOrder(res.order);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [orderId]);

  const currentStatus = order?.status || 'Pending';
  const normalizedStatus = currentStatus === 'Placed' ? 'Pending' : currentStatus === 'Delivered' ? 'Completed' : currentStatus;
  const activeIdx = STEPS.indexOf(normalizedStatus);
  const isCancelled = normalizedStatus === 'Cancelled';

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card modal-lg">
        <div className="modal-head">
          <div>
            <span className="eyebrow">LIVE ORDER TRACKING</span>
            <h3>Order #{orderId}</h3>
          </div>
          <button type="button" className="icon-close" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        {loading && (
          <div className="modal-loading">
            <Loader2 className="spin" size={26} />
            <span>Loading live tracking updates...</span>
          </div>
        )}

        {!loading && error && (
          <div className="alert alert-error">{error}</div>
        )}

        {!loading && order && (
          <>
            <div className="track-summary-bar">
              <div>
                <small>Current Status</small>
                <span className={`status-pill pill-${normalizedStatus.toLowerCase().replace(/\s+/g, '-')}`}>
                  {isCancelled ? <XCircle size={13} /> : <CheckCircle2 size={13} />}
                  {order.status}
                </span>
              </div>
              <div>
                <small>Placed On</small>
                <strong>{order.created_at || order.date}</strong>
              </div>
              <div>
                <small>Total Amount</small>
                <strong>{money(order.amount)}</strong>
              </div>
            </div>

            {!isCancelled ? (
              <div className="progress-steps">
                {STEPS.map((st, idx) => {
                  const done = idx <= activeIdx;
                  return (
                    <div key={st} className={`prog-step ${done ? 'done' : ''} ${idx === activeIdx ? 'current' : ''}`}>
                      <span className="prog-circle">
                        {done ? <CheckCircle2 size={15} /> : idx === 3 ? <Truck size={14} /> : idx === 2 ? <Package size={14} /> : <Clock3 size={14} />}
                      </span>
                      <small>{st}</small>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="alert alert-error" style={{ marginBottom: 18 }}>
                This order was cancelled. Stock has been restored to inventory.
              </div>
            )}

            <div className="track-section">
              <h4><ShieldCheck size={16} /> Order Status History</h4>
              <div className="history-timeline">
                {(order.status_history || []).slice().reverse().map((ev, i) => (
                  <div className="timeline-item" key={i}>
                    <span className="timeline-dot" />
                    <div>
                      <div className="timeline-top">
                        <strong>{ev.status}</strong>
                        <small>{ev.timestamp}</small>
                      </div>
                      <p>{ev.note}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="track-section">
              <h4>Items ({(order.items || []).reduce((s, i) => s + Number(i.qty || i.quantity || 1), 0)})</h4>
              <div className="track-items-list">
                {(order.items || []).map((it, idx) => (
                  <div key={idx} className="track-item-row">
                    <span>{it.name}</span>
                    <small>{it.qty || it.quantity} × {money(it.price || it.unit_price)}</small>
                    <strong>{money((it.qty || it.quantity || 1) * (it.price || it.unit_price || 0))}</strong>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
