// MS Browser private proxy. No dependencies. Do NOT deploy on Vercel (proxies are against its fair use rules).
const http = require('http'), https = require('https'), dns = require('dns'), net = require('net');
const crypto = require('crypto'), zlib = require('zlib');
const bridge = require('./bridge');

const PASSWORD = process.env.PROXY_PASSWORD;
const PORT = process.env.PORT || 8787;
const MAX_REWRITE = 6 * 1024 * 1024;

// ---- block requests to private / internal addresses ----
const block = new net.BlockList();
[['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],
 ['192.0.0.0',24],['192.168.0.0',16],['198.18.0.0',15],['224.0.0.0',3]].forEach(([a,p]) => block.addSubnet(a,p,'ipv4'));
const globalV6 = new net.BlockList(); globalV6.addSubnet('2000::', 3, 'ipv6');
const isPrivate = ip => net.isIPv4(ip) ? block.check(ip, 'ipv4') : !globalV6.check(ip, 'ipv6') || ip.toLowerCase().startsWith('2002:');
function safeLookup(host, opts, cb) {
  dns.lookup(host, { all: true }, (err, list) => {
    if (err) return cb(err);
    if (!list.length || list.some(x => isPrivate(x.address))) return cb(new Error('Blocked address'));
    opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
  });
}

// ---- short-lived access tokens, so pages never see the password ----
const sign = exp => crypto.createHmac('sha256', PASSWORD).update(String(exp)).digest('hex');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const makeToken = () => { const e = Date.now() + 12 * 3600e3; return e + '.' + sign(e); };
const validToken = t => { const [e, s] = String(t).split('.'); return Number(e) > Date.now() && !!s && same(s, sign(e)); };

// ---- rewriting ----
const unescape = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const escape = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function makeProx(base, self, token) {
  return u => {
    try {
      const a = new URL(u.trim(), base);
      if (!/^https?:$/.test(a.protocol)) return u;
      return `${self}/p?t=${encodeURIComponent(token)}&url=${encodeURIComponent(a.href)}`;
    } catch { return u; }
  };
}
const rewriteCss = (css, prox) => css
  .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (m, q, u) => u.startsWith('data:') || u.startsWith('#') ? m : `url("${prox(u)}")`)
  .replace(/@import\s+(['"])([^'"]+)\1/gi, (m, q, u) => `@import "${prox(u)}"`);

function rewriteHtml(html, pageUrl, self, token) {
  const b = html.match(/<base\b[^>]*\bhref\s*=\s*["']([^"']+)["']/i);
  let base = pageUrl;
  if (b) try { base = new URL(unescape(b[1]), pageUrl).href; } catch {}
  const prox = makeProx(base, self, token);
  const absolute = u => { try { return new URL(u, base).href; } catch { return u; } };

  const tag = t => {
    const name = t.slice(1).match(/^[\w-]*/)[0].toLowerCase();
    if (name === 'base') return '';
    if (name === 'meta' && /http-equiv\s*=\s*["']?(content-security-policy|refresh)/i.test(t)) return '';
    return t.replace(/(\s)(href|src|action|formaction|poster|srcset|style|integrity)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
      (m, sp, attr, a, b2, c) => {
        const v = unescape(a ?? b2 ?? c ?? ''), k = attr.toLowerCase();
        const out = val => `${sp}${k}="${escape(val)}"`;
        if (k === 'integrity') return '';
        if (k === 'style') return out(rewriteCss(v, prox));
        if (k === 'srcset') return out(v.split(/,\s+/).map(p => { const [u, ...d] = p.trim().split(/\s+/); return [prox(u), ...d].join(' '); }).join(', '));
        if (k === 'action') return `${out(prox(v || base))} data-ms-action="${escape(absolute(v || base))}"`;
        if (k === 'href' && (name === 'a' || name === 'area')) return out(v.startsWith('#') ? v : absolute(v));
        return out(prox(v));
      });
  };
  // keep script bodies untouched
  const parts = html.split(/(<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<!--[\s\S]*?-->)/gi);
  const body = parts.map((p, i) => {
    if (i % 2 === 0) return p.replace(/<[a-zA-Z](?:"[^"]*"|'[^']*'|[^'">])*>/g, tag);
    if (p.startsWith('<!--')) return p;
    const end = p.indexOf('>') + 1, open = tag(p.slice(0, end)), rest = p.slice(end);
    return open + (/^<style/i.test(p) ? rewriteCss(rest, prox) : rest);
  }).join('');

  const cfg = JSON.stringify({ url: pageUrl, proxy: self, token }).replace(/</g, '\\u003c');
  const inject = `<meta charset="utf-8"><script>(${bridge.toString().replace(/^function bridge/, 'function')})(${cfg})</script>`;
  return /<head\b[^>]*>/i.test(body) ? body.replace(/<head\b[^>]*>/i, m => m + inject) : inject + body;
}

// ---- server ----
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' };
const fail = (res, code, msg) => { res.writeHead(code, { ...CORS, 'content-type': 'text/plain; charset=utf-8' }); res.end(msg); };
let attempts = 0; setInterval(() => attempts = 0, 60000).unref();

function handle(req, res) {
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  const here = new URL(req.url, 'http://x');
  const self = process.env.PUBLIC_URL?.replace(/\/$/, '') ||
    `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`;

  if (here.pathname === '/login' && req.method === 'POST') {
    if (++attempts > 10) return fail(res, 429, 'Too many attempts, wait a minute');
    let body = '';
    req.on('data', d => { body += d; if (body.length > 1000) req.destroy(); });
    req.on('end', () => {
      const h = s => crypto.createHash('sha256').update(s).digest('hex');
      if (!same(h(body), h(PASSWORD))) return fail(res, 401, 'Wrong password');
      res.writeHead(200, { ...CORS, 'content-type': 'text/plain' }); res.end(makeToken());
    });
    return;
  }
  if (here.pathname !== '/p') return fail(res, 200, 'MS Browser proxy is running');
  const token = here.searchParams.get('t') || '';
  if (!validToken(token)) return fail(res, 401, 'Session expired. Reconnect the proxy in MS Browser settings.');

  let target;
  try { target = new URL(here.searchParams.get('url')); } catch { return fail(res, 400, 'Bad URL'); }
  if (!/^https?:$/.test(target.protocol)) return fail(res, 400, 'Only http and https');
  const host = target.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && isPrivate(host)) return fail(res, 403, 'Blocked address');

  const headers = { 'accept-encoding': 'gzip, br', 'user-agent': req.headers['user-agent'] || 'Mozilla/5.0' };
  for (const k of ['accept', 'accept-language', 'content-type', 'content-length', 'range']) if (req.headers[k]) headers[k] = req.headers[k];

  const up = (target.protocol === 'https:' ? https : http).request(target, { method: req.method, headers, lookup: safeLookup, timeout: 20000 }, r => {
    const prox = makeProx(target.href, self, token);
    const out = { ...CORS, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
      // even if opened directly, the page stays sandboxed
      'content-security-policy': 'sandbox allow-scripts allow-forms allow-popups allow-modals' };
    if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
      r.resume(); res.writeHead(r.statusCode, { ...out, location: prox(r.headers.location) }); return res.end();
    }
    const type = r.headers['content-type'] || 'application/octet-stream';
    out['content-type'] = type;
    const enc = r.headers['content-encoding'];
    const stream = enc === 'gzip' ? r.pipe(zlib.createGunzip()) : enc === 'br' ? r.pipe(zlib.createBrotliDecompress()) : r;
    stream.on('error', () => res.destroy());
    const isHtml = /text\/html|xhtml/i.test(type), isCss = /text\/css/i.test(type);
    if (!isHtml && !isCss) {
      for (const k of ['content-range', 'accept-ranges', 'content-disposition']) if (r.headers[k]) out[k] = r.headers[k];
      res.writeHead(r.statusCode, out); return stream.pipe(res);
    }
    const chunks = []; let size = 0;
    stream.on('data', c => { size += c.length; if (size > MAX_REWRITE) { up.destroy(); if (!res.headersSent) fail(res, 502, 'Page too large'); } else chunks.push(c); });
    stream.on('end', () => {
      if (res.headersSent) return;
      const buf = Buffer.concat(chunks);
      const cs = (type.match(/charset=([\w-]+)/i) || buf.toString('latin1', 0, 2000).match(/charset=["']?([\w-]+)/i) || [])[1];
      let text; try { text = new TextDecoder(cs || 'utf-8').decode(buf); } catch { text = buf.toString(); }
      out['content-type'] = (isHtml ? 'text/html' : 'text/css') + '; charset=utf-8';
      res.writeHead(r.statusCode, out);
      res.end(isHtml ? rewriteHtml(text, target.href, self, token) : rewriteCss(text, prox));
    });
  });
  up.on('timeout', () => up.destroy(new Error('Timed out')));
  up.on('error', e => res.headersSent ? res.destroy() : fail(res, 502, 'Could not load page: ' + e.message));
  req.pipe(up);
}

module.exports = { handle, rewriteHtml, isPrivate, makeToken };
if (require.main === module) {
  if (!PASSWORD || PASSWORD.length < 12) { console.error('Set PROXY_PASSWORD (12+ characters)'); process.exit(1); }
  http.createServer(handle).listen(PORT, () => console.log('Proxy on port ' + PORT));
}
