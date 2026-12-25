import React, { useEffect, useState } from 'react';
import { checkBackendHealth } from '../api.js';

export default function BackendStatus({ compact = false }) {
  const [state, setState] = useState('loading'); // 'loading' | 'connected' | 'disconnected'

  useEffect(() => {
    let active = true;
    const probe = async () => {
      const res = await checkBackendHealth();
      if (!active) return;
      setState(res.ok ? 'connected' : 'disconnected');
    };
    probe();
    const timer = setInterval(probe, 20000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const label =
    state === 'connected'
      ? 'Backend Connected'
      : state === 'disconnected'
      ? 'Backend Disconnected'
      : 'Checking Backend...';

  return (
    <span className={`backend-status status-${state}`} title={label}>
      <span className="status-dot" />
      {!compact && <span>{label}</span>}
      {compact && <span>{state === 'connected' ? 'Connected' : state === 'disconnected' ? 'Offline' : 'Loading'}</span>}
    </span>
  );
}
