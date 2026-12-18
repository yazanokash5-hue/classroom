const HDR = { 'X-NOVA': '1' };

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api(path, { method = 'GET', body, signal } = {}) {
  const opts = { method, credentials: 'same-origin', headers: { ...HDR }, signal };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch('/api' + path, opts);
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    if (res.status === 401 && data?.code === 'LOCKED' && !path.startsWith('/auth')) {
      window.dispatchEvent(new CustomEvent('nova:locked'));
    }
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data?.code);
  }
  return data;
}

export function fileUrl(path, download = false) {
  return `/api/fs/raw?path=${encodeURIComponent(path)}${download ? '&download=1' : ''}`;
}

export function pickFile(accept = '') {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (accept) input.accept = accept;
    input.style.display = 'none';
    input.onchange = () => {
      const f = input.files?.[0] || null;
      input.remove();
      resolve(f);
    };
    document.body.appendChild(input);
    input.click();
  });
}

export async function fsList(path = '/') {
  return api(`/fs/list?path=${encodeURIComponent(path)}`);
}
export async function fsRead(path) {
  return api(`/fs/read?path=${encodeURIComponent(path)}`);
}
export async function fsWrite(path, content) {
  return api('/fs/write', { method: 'POST', body: { path, content } });
}
export async function fsMkdir(path) {
  return api('/fs/mkdir', { method: 'POST', body: { path } });
}
export async function fsMove(from, to) {
  return api('/fs/move', { method: 'POST', body: { from, to } });
}
export async function fsCopy(from, to) {
  return api('/fs/copy', { method: 'POST', body: { from, to } });
}
export async function fsDelete(path) {
  return api(`/fs/delete?path=${encodeURIComponent(path)}`, { method: 'DELETE' });
}
export async function fsSearch(q) {
  return api(`/fs/search?q=${encodeURIComponent(q)}`);
}
export async function fsMedia(kind) {
  return api(`/media?kind=${encodeURIComponent(kind)}`);
}
export async function fsUpload(dir, file, name) {
  const filename = name || file.name || 'upload.bin';
  const res = await fetch(`/api/fs/upload?path=${encodeURIComponent(dir)}&name=${encodeURIComponent(filename)}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { ...HDR, 'Content-Type': 'application/octet-stream' },
    body: file,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error || 'Upload failed', res.status);
  return data;
}
export function saveBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function fmtBytes(n) {
  if (!n && n !== 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
