import React, { useEffect, useState } from 'react';
import { checkBackendHealth } from '../api.js';

export default function BackendStatus() {
  const [state, setState] = useState('loading');

  useEffect(() => {
    let active = true;
    const probe = async () => {
      const res = await checkBackendHealth();
      if (active) setState(res.ok ? 'connected' : 'disconnected');
    };
    probe();
    const timer = setInterval(probe, 20000);
    return () => { active = false; clearInterval(timer); };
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
      <span>{label}</span>
    </span>
  );
}
