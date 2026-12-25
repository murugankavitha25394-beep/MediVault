import React, { useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';

const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// Backend times are UTC; show them on the local calendar day.
const toLocal = (s) => new Date(String(s).replace(' ', 'T') + 'Z');

export default function ActivityCalendar({ events }) {
  const today = new Date();
  const [month, setMonth] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const [picked, setPicked] = useState(key(today));
  const byDay = {};
  events.filter((e) => e.at).forEach((e) => { const d = toLocal(e.at); if (!isNaN(d)) (byDay[key(d)] ||= []).push({ ...e, time: d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) }); });
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const move = (n) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const list = byDay[picked] || [];
  return (
    <div className="card cal">
      <div className="cal-head">
        <h3><CalendarDays size={18} /> {month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h3>
        <div>
          <button type="button" aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft size={16} /></button>
          <button type="button" aria-label="Next month" onClick={() => move(1)}><ChevronRight size={16} /></button>
        </div>
      </div>
      <div className="cal-grid">
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => <small key={d}>{d}</small>)}
        {Array.from({ length: month.getDay() }, (_, i) => <span key={'x' + i} />)}
        {Array.from({ length: days }, (_, i) => {
          const k = key(new Date(month.getFullYear(), month.getMonth(), i + 1));
          return <button type="button" key={k} className={`${k === picked ? 'on' : ''} ${byDay[k] ? 'has' : ''}`} onClick={() => setPicked(k)}>{i + 1}</button>;
        })}
      </div>
      <p className="muted-text">{new Date(picked + 'T00:00:00').toLocaleDateString('en-IN', { dateStyle: 'long' })}: {list.length} record(s)</p>
      <div className="cal-list">{list.map((e, i) => (
        <button type="button" className="cal-row" key={i} onClick={e.onClick}>
          <b>{e.title}</b><small>{e.time} · {e.sub}</small>
        </button>
      ))}</div>
    </div>
  );
}
