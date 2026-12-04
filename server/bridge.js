// Runs inside every proxied page (sandboxed, no access to the browser app's storage).
module.exports = function bridge(cfg) {
  const send = (type, data) => parent.postMessage(Object.assign({ ms: 1, type }, data), '*');
  const abs = u => { try { return new URL(u, cfg.url).href; } catch { return null; } };
  const prox = u => {
    const a = abs(u);
    if (!a || !/^https?:/.test(a) || a.startsWith(cfg.proxy)) return u;
    return cfg.proxy + '/p?t=' + encodeURIComponent(cfg.token) + '&url=' + encodeURIComponent(a);
  };
  const f = window.fetch;
  window.fetch = (i, o) => f(typeof i === 'string' || i instanceof URL ? prox(String(i)) : i, o);
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, u, ...r) { return open.call(this, m, prox(String(u)), ...r); };
  window.open = u => { const a = abs(u); if (a) send('newtab', { url: a }); return null; };

  addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || e.defaultPrevented) return;
    const raw = a.getAttribute('href');
    if (raw.startsWith('#')) {
      e.preventDefault();
      const el = document.getElementById(raw.slice(1));
      if (el) el.scrollIntoView();
      return;
    }
    const u = abs(raw);
    if (!u || !/^https?:/.test(u)) return;
    e.preventDefault();
    send(a.target === '_blank' || e.ctrlKey || e.metaKey ? 'newtab' : 'navigate', { url: u });
  });
  addEventListener('submit', e => {
    if (e.defaultPrevented) return;
    const form = e.target;
    let target = form.getAttribute('data-ms-action') || cfg.url;
    const method = (form.getAttribute('method') || 'get').toLowerCase();
    if (method === 'get') {
      e.preventDefault();
      const u = new URL(target, cfg.url);
      u.search = new URLSearchParams(new FormData(form, e.submitter)).toString();
      send('navigate', { url: u.href });
    } else form.action = prox(target);
  });

  let ran = false;
  addEventListener('message', e => {
    if (e.source !== parent || !e.data || e.data.type !== 'inject' || ran) return;
    ran = true;
    const style = css => { const s = document.createElement('style'); s.textContent = css; document.documentElement.appendChild(s); return s; };
    style(e.data.css || '');
    const go = () => (e.data.scripts || []).forEach(s => {
      try { new Function('GM_addStyle', 'GM_log', 'GM_info', 'unsafeWindow', s.code)(style, console.log, { script: { name: s.name } }, window); }
      catch (err) { console.error('[userscript ' + s.name + ']', err); }
    });
    document.readyState === 'loading' ? addEventListener('DOMContentLoaded', go) : go();
  });
  addEventListener('DOMContentLoaded', () => send('meta', { url: cfg.url, title: document.title }));
  send('ready', { url: cfg.url });
};
