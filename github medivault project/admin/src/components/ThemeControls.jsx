import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

const BACKGROUNDS = { lavender: ['Soft Lavender', '#f6f4fc'], ocean: ['Ocean Blue', '#eaf3fb'], mint: ['Fresh Mint', '#eaf7f1'], sand: ['Warm Sand', '#fbf3e8'], slate: ['Modern Slate', '#edf1f4'] };
const read = (k, f) => { try { return localStorage.getItem(k) || f; } catch { return f; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

export function applySavedTheme() {
  const dark = read('mvDark', '0') === '1';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const bg = BACKGROUNDS[read('mvTheme', 'lavender')] || BACKGROUNDS.lavender;
  if (dark) document.documentElement.style.removeProperty('--mv-bg');
  else document.documentElement.style.setProperty('--mv-bg', bg[1]);
}

export default function ThemeControls() {
  const [dark, setDark] = useState(() => read('mvDark', '0') === '1');
  const [bg, setBg] = useState(() => read('mvTheme', 'lavender'));
  useEffect(() => { save('mvDark', dark ? '1' : '0'); save('mvTheme', bg); applySavedTheme(); }, [dark, bg]);
  return (
    <>
      <select className="theme-select" aria-label="Background colour" value={bg} disabled={dark} onChange={(e) => setBg(e.target.value)}>
        {Object.entries(BACKGROUNDS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}
      </select>
      <button type="button" className="theme-btn" aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} onClick={() => setDark(!dark)}>
        {dark ? <Sun size={17} /> : <Moon size={17} />}
      </button>
    </>
  );
}
