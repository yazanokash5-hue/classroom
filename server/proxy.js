import express from 'express';
import dns from 'node:dns/promises';
import net from 'node:net';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 NOVA/1.0';
const MAX_BYTES = 12 * 1024 * 1024;
const TIMEOUT = 20000;

function isPrivateIp(ip) {
  const v = ip.toLowerCase();
  if (v.includes(':')) {
    if (v === '::1' || v === '::') return true;
    if (v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80')) return true;
    if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
    return false;
  }
  const parts = v.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => isNaN(n))) return true;
  const [a, b] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

export async function assertPublicUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw Object.assign(new Error('Invalid URL'), { status: 400 }); }
  if (!['http:', 'https:'].includes(u.protocol)) throw Object.assign(new Error('Only http and https URLs are supported'), { status: 400 });
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || host === 'metadata.google.internal') {
    throw Object.assign(new Error('Blocked host'), { status: 400 });
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw Object.assign(new Error('Blocked private address'), { status: 400 });
    return u;
  }
  let records;
  try { records = await dns.lookup(host, { all: true, verbatim: true }); } catch {
    throw Object.assign(new Error('DNS lookup failed'), { status: 400 });
  }
  if (!records.length) throw Object.assign(new Error('DNS lookup failed'), { status: 400 });
  for (const r of records) {
    if (isPrivateIp(r.address)) throw Object.assign(new Error('Blocked private address'), { status: 400 });
  }
  return u;
}

export async function safeFetch(rawUrl, opts = {}) {
  let url = String(rawUrl);
  let method = opts.method || 'GET';
  let body = opts.body;
  for (let hop = 0; hop < 5; hop += 1) {
    const u = await assertPublicUrl(url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeout || TIMEOUT);
    let resp;
    try {
      resp = await fetch(u.href, {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': UA,
          Accept: opts.accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          ...(opts.headers || {}),
        },
        body: method === 'GET' || method === 'HEAD' ? undefined : body,
      });
    } finally {
      clearTimeout(timer);
    }
    if ([301, 302, 303, 307, 308].includes(resp.status)) {
      const loc = resp.headers.get('location');
      if (!loc) throw Object.assign(new Error('Redirect without location'), { status: 502 });
      url = new URL(loc, u).href;
      if (resp.status === 303 || resp.status === 302 || resp.status === 301) { method = 'GET'; body = undefined; }
      continue;
    }
    return resp;
  }
  throw Object.assign(new Error('Too many redirects'), { status: 502 });
}

async function readLimited(resp, limit = MAX_BYTES) {
  const reader = resp.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      try { await reader.cancel(); } catch {}
      chunks.push(value.slice(0, limit - (total - value.length)));
      break;
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

function proxyUrl(u) {
  return `/api/proxy/page?url=${encodeURIComponent(u)}`;
}
function assetUrl(u) {
  return `/api/proxy/asset?url=${encodeURIComponent(u)}`;
}

function rewriteCss(css, base) {
  return css
    .replace(/url\((\s*['"]?)([^'")]+)(['"]?\s*)\)/g, (m, q1, ref, q2) => {
      if (/^(data:|blob:|#|about:)/i.test(ref)) return m;
      try { return `url(${q1}${assetUrl(new URL(ref, base).href)}${q2})`; } catch { return m; }
    })
    .replace(/@import\s+(['"])([^'"]+)\1/g, (m, q, ref) => {
      try { return `@import ${q}${assetUrl(new URL(ref, base).href)}${q}`; } catch { return m; }
    });
}

function rewriteHtml(html, baseUrl, proxied) {
  let out = html;
  // Rewrite navigation/asset references so browsing stays inside NOVA.
  out = out.replace(/\s(href|src|action|poster)\s*=\s*(['"])([^'"]*)\2/gi, (m, attr, q, val) => {
    const trimmed = val.trim();
    if (!trimmed || trimmed.startsWith('#') || /^(javascript:|mailto:|tel:|data:|blob:|about:)/i.test(trimmed)) return m;
    let abs;
    try { abs = new URL(trimmed, baseUrl).href; } catch { return m; }
    if (attr.toLowerCase() === 'action') return ` ${attr}=${q}${proxied ? proxyUrl(abs) : abs}${q}`;
    return ` ${attr}=${q}${proxied ? proxyUrl(abs) : abs}${q}`;
  });
  out = out.replace(/\s(srcset)\s*=\s*(['"])([^'"]*)\2/gi, (m, attr, q, val) => {
    const rewritten = val.split(',').map((part) => {
      const [u, ...rest] = part.trim().split(/\s+/);
      try { return [proxied ? proxyUrl(new URL(u, baseUrl).href) : new URL(u, baseUrl).href, ...rest].join(' '); } catch { return part; }
    }).join(', ');
    return ` ${attr}=${q}${rewritten}${q}`;
  });
  out = out.replace(/\sstyle\s*=\s*(['"])([^'"]*)\1/gi, (m, q, val) => ` style=${q}${rewriteCss(val, baseUrl)}${q}`);
  out = out.replace(/<style([^>]*)>([\s\S]*?)<\/style>/gi, (m, attrs, css) => `<style${attrs}>${rewriteCss(css, baseUrl)}</style>`);
  const inject = `<script>
(function(){
  try {
    document.addEventListener('click', function(e){
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (href.indexOf('/api/proxy/') === 0) return;
      if (href.indexOf('#') === 0) return;
      e.preventDefault();
      try {
        var abs = new URL(href, document.baseURI).href;
        window.location.href = '/api/proxy/page?url=' + encodeURIComponent(abs);
      } catch(err) {}
    }, true);
  } catch (err) {}
})();
</script>`;
  if (/<head[^>]*>/i.test(out)) out = out.replace(/<head([^>]*)>/i, `<head$1>${inject}`);
  else out = inject + out;
  return out;
}

function extractReader(html, baseUrl) {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : baseUrl;
  let metaDesc = '';
  const descMatch = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(html) || /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i.exec(html);
  if (descMatch) metaDesc = descMatch[1];
  const links = [];
  const linkRe = /<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let lm;
  while ((lm = linkRe.exec(html)) && links.length < 120) {
    if (/^(javascript:|#|mailto:|tel:)/i.test(lm[1])) continue;
    let abs;
    try { abs = new URL(lm[1], baseUrl).href; } catch { continue; }
    const text = lm[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    links.push({ url: abs, text: text.slice(0, 160) });
  }
  let body = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|section|article|header|footer|li|tr|h[1-6]|blockquote|pre)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<[^>]+>/g, ' ');
  const decode = (s) => s
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(parseInt(n, 10)));
  body = decode(body).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  const favicon = `<link rel="icon" href="/api/proxy/asset?url=${encodeURIComponent(new URL('/favicon.ico', baseUrl).href)}">`;
  return { title: decode(title), description: decode(metaDesc), text: body, links, url: baseUrl, favicon };
}

function errorStatus(e) {
  return e.status || (e.name === 'AbortError' ? 504 : 502);
}

export function proxyRoutes() {
  const r = express.Router();

  // Proxied page (rendered inside NOVA browser tabs)
  r.get('/page', async (req, res) => {
    try {
      const target = String(req.query.url || '');
      const resp = await safeFetch(target);
      const finalUrl = resp.url;
      const type = resp.headers.get('content-type') || '';
      if (type.includes('text/css')) {
        const css = await readLimited(resp).then((b) => b.toString('utf8'));
        res.type('text/css').send(rewriteCss(css, finalUrl));
        return;
      }
      if (type && !/text\/html|application\/xhtml|text\/plain/i.test(type)) {
        (await resp.body)?.cancel?.();
        res.status(415).json({ error: `This resource is not a web page (${type.split(';')[0]})`, url: finalUrl });
        return;
      }
      const buf = await readLimited(resp);
      const html = buf.toString('utf8');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(rewriteHtml(html, finalUrl, true));
    } catch (e) {
      res.status(errorStatus(e)).json({ error: e.message || 'Proxy request failed', code: 'PROXY_FAILED' });
    }
  });

  // Assets (images, css, fonts) referenced by proxied pages
  r.get('/asset', async (req, res) => {
    try {
      const resp = await safeFetch(String(req.query.url || ''), { accept: '*/*' });
      const type = resp.headers.get('content-type') || 'application/octet-stream';
      const buf = await readLimited(resp);
      res.setHeader('Content-Type', type);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (type.includes('text/css')) {
        res.send(rewriteCss(buf.toString('utf8'), resp.url));
        return;
      }
      res.send(buf);
    } catch (e) {
      res.status(errorStatus(e)).json({ error: e.message });
    }
  });

  // Reader mode: server-side text extraction when a site refuses framing
  r.get('/reader', async (req, res) => {
    try {
      const resp = await safeFetch(String(req.query.url || ''));
      const buf = await readLimited(resp);
      const html = buf.toString('utf8');
      res.json({ ok: true, ...extractReader(html, resp.url), status: resp.status });
    } catch (e) {
      res.status(errorStatus(e)).json({ ok: false, error: e.message });
    }
  });

  // Plain fetch helper for the Download Manager (returns metadata only, saving happens server-side)
  r.get('/probe', async (req, res) => {
    try {
      const resp = await safeFetch(String(req.query.url || ''), { method: 'HEAD' });
      res.json({
        ok: true,
        url: resp.url,
        status: resp.status,
        contentType: resp.headers.get('content-type') || '',
        contentLength: Number(resp.headers.get('content-length') || 0),
        filename: decodeURIComponent(new URL(resp.url).pathname.split('/').pop() || 'download'),
      });
    } catch (e) { res.status(errorStatus(e)).json({ ok: false, error: e.message }); }
  });

  return r;
}
