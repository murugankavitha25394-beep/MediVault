import React, { useState } from 'react';
import { Eye, EyeOff, Check, X } from 'lucide-react';
import { getPasswordStrength } from '../api.js';

export default function PasswordInput({
  label,
  value,
  onChange,
  placeholder = 'Enter password',
  autoComplete = 'current-password',
  showStrength = false,
  required = true,
  name,
}) {
  const [visible, setVisible] = useState(false);
  const strength = showStrength ? getPasswordStrength(value) : null;

  return (
    <div className="field-group">
      {label && <label className="field-label">{label}</label>}
      <div className="password-wrap">
        <input
          type={visible ? 'text' : 'password'}
          name={name}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          autoComplete={autoComplete}
          required={required}
        />
        <button
          type="button"
          className="eye-btn"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          tabIndex={-1}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {showStrength && value.length > 0 && (
        <div className="strength-box">
          <div className="strength-bar-track">
            <div
              className="strength-bar-fill"
              style={{ width: `${strength.percent}%`, background: strength.color }}
            />
          </div>
          <div className="strength-meta">
            <span>Password strength</span>
            <strong style={{ color: strength.color }}>{strength.label}</strong>
          </div>
          <div className="strength-rules">
            <span className={strength.checks.length ? 'pass' : ''}>
              {strength.checks.length ? <Check size={12} /> : <X size={12} />} 8+ chars
            </span>
            <span className={strength.checks.upper ? 'pass' : ''}>
              {strength.checks.upper ? <Check size={12} /> : <X size={12} />} Uppercase
            </span>
            <span className={strength.checks.lower ? 'pass' : ''}>
              {strength.checks.lower ? <Check size={12} /> : <X size={12} />} Lowercase
            </span>
            <span className={strength.checks.number ? 'pass' : ''}>
              {strength.checks.number ? <Check size={12} /> : <X size={12} />} Number
            </span>
            <span className={strength.checks.special ? 'pass' : ''}>
              {strength.checks.special ? <Check size={12} /> : <X size={12} />} Symbol
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
