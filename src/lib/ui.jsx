import { api } from './api.js';

export function iconFromName(name) {
  const n = String(name || '').toLowerCase();
  if (n.endsWith('.pdf')) return '📕';
  if (/\.(png|jpg|jpeg|webp|gif|bmp|svg|avif)$/.test(n)) return '🖼️';
  if (/\.(mp3|wav|ogg|m4a|flac|aac)$/.test(n)) return '🎵';
  if (/\.(mp4|webm|mov|mkv)$/.test(n)) return '🎬';
  if (/\.(md|txt)$/.test(n)) return '📄';
  if (/\.(csv|xlsx)$/.test(n)) return '📊';
  if (/\.(docx?|rtf)$/.test(n)) return '📝';
  if (/\.(js|jsx|ts|py|json|html|css|sh)$/.test(n)) return '🧩';
  if (/\.(zip|tar|gz)$/.test(n)) return '🗜️';
  if (n.endsWith('.epub')) return '📚';
  return '📄';
}

export function AppIcon({ icon, color = '#5b8cff', size = 44, radius }) {
  return (
    <span
      className="app-icon"
      style={{
        width: size, height: size, borderRadius: radius ?? Math.round(size * 0.26),
        fontSize: Math.round(size * 0.5),
        background: `linear-gradient(160deg, ${color}, ${shade(color, -28)})`,
      }}
    >
      <span>{icon}</span>
    </span>
  );
}

export function shade(hex, amt) {
  try {
    let h = hex.replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const num = parseInt(h, 16);
    const r = Math.max(0, Math.min(255, (num >> 16) + amt));
    const g = Math.max(0, Math.min(255, ((num >> 8) & 255) + amt));
    const b = Math.max(0, Math.min(255, (num & 255) + amt));
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  } catch { return hex; }
}

export function Btn({ children, kind = '', className = '', ...rest }) {
  return <button type="button" className={`btn ${kind} ${className}`} {...rest}>{children}</button>;
}

export function Modal({ title, children, onClose, footer, wide }) {
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <strong>{title}</strong>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label className="field">
      {label && <span className="field-label">{label}</span>}
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function TextPrompt({ title, label, value = '', placeholder = '', confirmLabel = 'Save', onCancel, onConfirm }) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      footer={<><Btn onClick={onCancel}>Cancel</Btn><Btn kind="primary" onClick={() => onConfirm(document.getElementById('nova-prompt-input')?.value || '')}>{confirmLabel}</Btn></>}
    >
      <Field label={label}>
        <input
          id="nova-prompt-input"
          className="input"
          autoFocus
          defaultValue={value}
          placeholder={placeholder}
          onKeyDown={(e) => { if (e.key === 'Enter') onConfirm(e.target.value); }}
        />
      </Field>
    </Modal>
  );
}

export function Empty({ icon = '✨', title, hint, action }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <div className="empty-title">{title}</div>
      {hint && <div className="muted small">{hint}</div>}
      {action}
    </div>
  );
}

export function Segmented({ value, options, onChange }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button
          type="button"
          key={o.value ?? o}
          className={(o.value ?? o) === value ? 'active' : ''}
          onClick={() => onChange(o.value ?? o)}
        >
          {o.label ?? o}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label }) {
  return (
    <button
      type="button"
      className={`switch ${checked ? 'on' : ''}`}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
    >
      <span className="knob" />
    </button>
  );
}

export function formatDate(ts, opts = {}) {
  if (!ts) return '';
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...opts });
}

export function formatTime(ts) {
  return new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function formatBytes(n) {
  if (n === undefined || n === null) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1073741824) return `${(n / 1048576).toFixed(1)} MB`;
  return `${(n / 1073741824).toFixed(2)} GB`;
}

export function useApi(path, deps = []) {
  const [state, setState] = [null, null];
  return { state, setState };
}

export function downloadText(name, text, mime = 'text/plain') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export { api };
