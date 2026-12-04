const $ = s => document.querySelector(s);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('ms_' + k)) ?? d; } catch { return d; } };
const save = k => { try { localStorage.setItem('ms_' + k, JSON.stringify(S[k])); } catch {} };

const EXT = {
  dark:   ['Dark Reader (lite)', 'Dark mode for any page', 'html{filter:invert(.92) hue-rotate(180deg);background:#fff}img,video,iframe{filter:invert(1) hue-rotate(180deg)}'],
  ads:    ['Ad Hider', 'Hides common ad boxes (not a full blocker)', '.adsbygoogle,ins.adsbygoogle,[id^="google_ads"],[class*="ad-banner"],[class*="advert"],iframe[src*="doubleclick"]{display:none!important}'],
  images: ['Image Hider', 'Hides images and video', 'img,picture,video,svg image{visibility:hidden!important}'],
  reader: ['Reader View', 'Comfortable text width', 'body{max-width:720px!important;margin:auto!important;line-height:1.7!important;font-size:18px!important}nav,aside,footer{display:none!important}']
};
const ENGINES = { DuckDuckGo: 'https://html.duckduckgo.com/html/?q=', Bing: 'https://www.bing.com/search?q=', Wikipedia: 'https://en.wikipedia.org/w/index.php?search=' };
const S = {
  settings: Object.assign({ theme: 'light', engine: 'DuckDuckGo', home: '', bar: true, proxy: '', useProxy: false, accent: '#007aff' }, load('settings', {})),
  bookmarks: load('bookmarks', [{ title: 'Wikipedia', url: 'https://www.wikipedia.org/' }, { title: 'Example', url: 'https://example.com/' }]),
  history: load('history', []), ext: load('ext', {}), scripts: load('scripts', [])
};
let token = ''; try { token = sessionStorage.getItem('ms_token') || ''; } catch {}
let tabs = [], cur, nextId = 1;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const tab = () => tabs.find(t => t.id === cur);

function toUrl(q) {
  q = q.trim();
  if (!q) return '';
  if (/^https?:\/\//i.test(q)) return q;
  if (/^[^\s]+\.[a-z]{2,}([/:?#]\S*)?$/i.test(q)) return 'https://' + q;
  return ENGINES[S.settings.engine] + encodeURIComponent(q);
}
function newTab(url = toUrl(S.settings.home), priv = false) {
  const t = { id: nextId++, hist: [url], i: 0, title: '', priv, zoom: 1, view: null };
  tabs.push(t); cur = t.id; show(t); draw();
}
function closeTab(id) {
  const n = tabs.findIndex(t => t.id === id);
  tabs[n].view.remove(); tabs.splice(n, 1);
  if (!tabs.length) return newTab();
  if (cur === id) cur = tabs[Math.max(0, n - 1)].id;
  draw();
}
function go(url, t = tab()) {
  t.hist = t.hist.slice(0, t.i + 1); t.hist.push(url); t.i++;
  show(t); draw();
}
const step = d => { const t = tab(); if (t.hist[t.i + d] !== undefined) { t.i += d; show(t); draw(); } };

function startPage(t, msg) {
  const grid = el('div', { className: 'grid' }, ...S.bookmarks.map(b =>
    el('button', { className: 'tile', onclick: () => go(b.url, t) }, el('b', { textContent: (b.title[0] || '?').toUpperCase() }), b.title)));
  const d = el('div', { className: 'view start' + (t.priv ? ' private' : '') },
    el('h1', { textContent: t.priv ? 'Private Tab' : 'MS Browser' }),
    el('p', { textContent: msg || (t.priv ? 'Pages here are not saved to history.' : 'Search or type an address above.') }));
  if (msg) d.append(el('button', { className: 'primary', textContent: 'Open proxy settings', onclick: openSettings }));
  d.append(grid);
  return d;
}
// proxy OFF: the site loads straight from your own connection
function directPage(t, url) {
  if (new URL(url).origin === location.origin) return startPage(t);
  const frame = el('iframe', { src: url, referrerPolicy: 'no-referrer' });
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals');
  if (!t.priv) { S.history.unshift({ title: t.title, url, at: Date.now() }); S.history.length = Math.min(S.history.length, 300); save('history'); }
  return el('div', { className: 'view direct' },
    el('div', { className: 'note' }, el('span', { textContent: 'Direct mode. Blank page? The site blocks embedding.' }),
      el('button', { textContent: 'Open in new tab', onclick: () => window.open(url, '_blank', 'noopener,noreferrer') })),
    frame);
}
function toggleProxy() {
  S.settings.useProxy = !S.settings.useProxy; save('settings');
  tabs.forEach(show); draw();
  if (S.settings.useProxy && (!S.settings.proxy || !token)) openSettings();
}
function show(t) {
  const url = t.hist[t.i];
  t.view?.remove();
  t.title = url ? new URL(url).hostname : '';
  if (!url) t.view = startPage(t);
  else if (!S.settings.useProxy) t.view = directPage(t, url);
  else if (!S.settings.proxy || !token) t.view = startPage(t, 'Proxy is ON but not connected. Connect it, or turn the proxy OFF.');
  else {
    t.view = el('iframe', { className: 'view', referrerPolicy: 'no-referrer' });
    // no allow-same-origin: websites can never read your bookmarks or settings
    t.view.setAttribute('sandbox', 'allow-scripts allow-forms allow-popups allow-modals');
    t.view.src = `${S.settings.proxy}/p?t=${encodeURIComponent(token)}&url=${encodeURIComponent(url)}`;
  }
  t.proxied = t.view.tagName === 'IFRAME';
  $('#views').append(t.view);
}
function draw() {
  $('#vpn').textContent = S.settings.useProxy ? 'Proxy ON' : 'Proxy OFF';
  $('#vpn').classList.toggle('primary', S.settings.useProxy);
  const t = tab(), url = t.hist[t.i];
  $('#tabs').replaceChildren(...tabs.map(x => el('div', { className: 'tab' + (x.id === cur ? ' on' : ''), onclick: () => { cur = x.id; draw(); } },
    el('span', { textContent: (x.priv ? '🕶 ' : '') + (x.title || 'Start Page') }),
    el('button', { textContent: '×', onclick: e => { e.stopPropagation(); closeTab(x.id); } }))),
    el('button', { textContent: '+', onclick: () => newTab() }));
  tabs.forEach(x => { x.view.style.display = x.id === cur ? '' : 'none'; });
  if (document.activeElement !== $('#url')) $('#url').value = url;
  $('#back').disabled = t.i === 0; $('#fwd').disabled = t.i >= t.hist.length - 1;
  $('#star').textContent = S.bookmarks.some(b => b.url === url) ? '★' : '☆';
  $('#bar').replaceChildren(...(S.settings.bar ? S.bookmarks : []).map(b => el('button', { textContent: b.title, onclick: () => go(b.url) })));
}
function theme() {
  document.documentElement.dataset.theme = S.settings.theme;
  document.documentElement.style.setProperty('--accent', S.settings.accent);
}

// ---- userscripts (Stay-style) ----
function parseScript(code) {
  const meta = k => [...code.matchAll(new RegExp('^\\s*//\\s*@' + k + '\\s+(.+)$', 'gm'))].map(m => m[1].trim());
  return { name: meta('name')[0] || 'Untitled script', match: [...meta('match'), ...meta('include')], exclude: meta('exclude'), code, on: true };
}
const glob = (p, url) => p === '<all_urls>' || new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace('://.*\\.', '://(.*\\.)?') + '$').test(url);
const matches = (s, url) => s.match.some(p => glob(p, url)) && !s.exclude.some(p => glob(p, url));

addEventListener('message', e => {
  const t = tabs.find(x => x.view.contentWindow && x.view.contentWindow === e.source), m = e.data;
  if (!t || !t.proxied || e.origin !== 'null' || !m || m.ms !== 1) return;
  if (m.url && !/^https?:\/\//i.test(m.url)) return;
  if (m.type === 'navigate') go(m.url, t);
  if (m.type === 'newtab') newTab(m.url, t.priv);
  if (m.type === 'ready') {
    t.hist[t.i] = m.url;
    e.source.postMessage({ type: 'inject',
      css: Object.keys(EXT).filter(k => S.ext[k]).map(k => EXT[k][2]).join('\n') + (t.zoom !== 1 ? `\nhtml{zoom:${t.zoom}}` : ''),
      scripts: S.scripts.filter(s => s.on && matches(s, m.url)) }, '*');
    draw();
  }
  if (m.type === 'meta') {
    t.title = String(m.title || new URL(m.url).hostname).slice(0, 100);
    if (!t.priv) { S.history.unshift({ title: t.title, url: m.url, at: Date.now() }); S.history.length = Math.min(S.history.length, 300); save('history'); }
    draw();
  }
});

// ---- panels ----
function panel(title, ...nodes) {
  $('#menu').hidden = true; $('#ptitle').textContent = title; $('#pbody').replaceChildren(...nodes);
  if (!$('#panel').open) $('#panel').showModal();
}
const row = (...n) => el('div', { className: 'row' }, ...n);
const btn = (text, onclick, className = '') => el('button', { textContent: text, onclick, className });
const info = (a, b) => el('div', { className: 'grow' }, a, el('small', { textContent: b }));
const check = (on, fn) => el('input', { type: 'checkbox', checked: !!on, onchange: e => fn(e.target.checked) });

function openBookmarks() {
  panel('Bookmarks', ...S.bookmarks.map((b, i) => row(info(b.title, b.url),
    btn('Open', () => { $('#panel').close(); go(b.url); }),
    btn('Rename', () => { const n = prompt('Name', b.title); if (n) { b.title = n; save('bookmarks'); draw(); openBookmarks(); } }),
    btn('Delete', () => { S.bookmarks.splice(i, 1); save('bookmarks'); draw(); openBookmarks(); }))));
}
function openHistory() {
  panel('History', row(btn('Clear history', () => { S.history = []; save('history'); openHistory(); })),
    ...S.history.map(h => row(info(h.title, new Date(h.at).toLocaleString() + ' · ' + h.url), btn('Open', () => { $('#panel').close(); go(h.url); }))));
}
function openExtensions() {
  panel('Extensions', ...Object.entries(EXT).map(([k, [name, desc]]) => row(info(name, desc), check(S.ext[k], v => { S.ext[k] = v; save('ext'); }))),
    row(info('Userscripts', 'Add your own features'), btn('Manage', openScripts)),
    row(info('Reload the page to apply changes.', 'Chrome Web Store extensions cannot run inside a web page.')));
}
function openScripts() {
  panel('Userscripts', row(btn('New script', () => editScript(), 'primary'),
    el('label', {}, 'Import .user.js ', el('input', { type: 'file', accept: '.js', onchange: async e => editScript(null, await e.target.files[0].text()) }))),
    ...S.scripts.map((s, i) => row(check(s.on, v => { s.on = v; save('scripts'); }), info(s.name, s.match.join(', ') || 'No @match: will not run'),
      btn('Edit', () => editScript(i)), btn('Delete', () => { S.scripts.splice(i, 1); save('scripts'); openScripts(); }))));
}
function editScript(i, code) {
  const area = el('textarea', { value: code ?? S.scripts[i]?.code ?? "// ==UserScript==\n// @name   My script\n// @match  https://example.com/*\n// ==/UserScript==\n\nGM_addStyle('h1 { color: tomato }');\n" });
  panel('Edit script', el('small', { textContent: 'Only add scripts you trust. Supports @name, @match, @include, @exclude, GM_addStyle, GM_log.' }), area,
    row(btn('Save', () => {
      const s = parseScript(area.value);
      i == null ? S.scripts.push(s) : S.scripts[i] = s;
      save('scripts'); openScripts();
    }, 'primary'), btn('Cancel', openScripts)));
}
function openSettings() {
  const st = S.settings;
  const set = (k, v) => { st[k] = v; save('settings'); theme(); draw(); };
  const select = (k, opts) => el('select', { onchange: e => set(k, e.target.value) }, ...opts.map(o => el('option', { textContent: o, selected: st[k] === o })));
  const server = el('input', { placeholder: 'https://your-proxy.example', value: st.proxy });
  const pass = el('input', { type: 'password', placeholder: 'Proxy password' });
  const status = el('small', { textContent: token ? 'Connected' : 'Not connected' });
  const connect = async () => {
    try {
      const base = new URL(server.value.trim()).origin;
      if (base === location.origin) throw Error('Proxy must be on a different address than this app');
      const r = await fetch(base + '/login', { method: 'POST', body: pass.value });
      const text = await r.text();
      if (!r.ok) throw Error(text);
      token = text; try { sessionStorage.setItem('ms_token', token); } catch {}
      set('proxy', base); status.textContent = 'Connected';
      tabs.forEach(show); draw();
    } catch (e) { status.textContent = 'Failed: ' + e.message; }
  };
  const file = el('input', { type: 'file', accept: '.json', onchange: async e => {
    try {
      const d = JSON.parse(await e.target.files[0].text());
      // bookmarks only: an imported file must not be able to add scripts or change the proxy
      S.bookmarks.push(...d.bookmarks.filter(b => /^https?:\/\//.test(b.url) && typeof b.title === 'string'));
      save('bookmarks'); draw(); alert('Bookmarks imported');
    } catch { alert('Invalid file'); }
  } });
  panel('Settings',
    row(info('Proxy server', 'Hosted separately from Vercel'), server, pass, btn('Connect', connect, 'primary'), status),
    row(info('Theme', ''), select('theme', ['light', 'dark'])),
    row(info('Accent color', ''), el('input', { type: 'color', value: st.accent, oninput: e => set('accent', e.target.value) })),
    row(info('Search engine', ''), select('engine', Object.keys(ENGINES))),
    row(info('Home page', 'Empty = start page'), el('input', { value: st.home, onchange: e => set('home', e.target.value) })),
    row(info('Bookmarks bar', ''), check(st.bar, v => set('bar', v))),
    row(info('Export bookmarks', ''), btn('Download', () => el('a', { href: URL.createObjectURL(new Blob([JSON.stringify({ bookmarks: S.bookmarks })])), download: 'ms-bookmarks.json' }).click())),
    row(info('Import bookmarks', ''), file),
    row(info('Reset', 'Erase all browser data'), btn('Erase', () => { if (confirm('Erase everything?')) { try { localStorage.clear(); sessionStorage.clear(); } catch {} location.reload(); } })));
}
function zoom(d) { const t = tab(); t.zoom = d ? Math.min(2, Math.max(.5, +(t.zoom + d).toFixed(1))) : 1; show(t); draw(); }

const MENU = [
  ['New tab', () => newTab()], ['New private tab', () => newTab('', true)],
  ['Bookmarks', openBookmarks], ['History', openHistory], ['Extensions', openExtensions], ['Userscripts', openScripts],
  ['Zoom in', () => zoom(.1)], ['Zoom out', () => zoom(-.1)], ['Reset zoom', () => zoom(0)],
  ['Full screen', () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()],
  ['Open outside proxy', () => { const u = tab().hist[tab().i]; if (u) window.open(u, '_blank', 'noopener,noreferrer'); }],
  ['Settings', openSettings]
];
$('#menu').append(...MENU.map(([n, fn]) => btn(n, () => { $('#menu').hidden = true; fn(); })));
$('#menuBtn').onclick = () => $('#menu').hidden = !$('#menu').hidden;
$('#close').onclick = () => $('#panel').close();
$('#vpn').onclick = toggleProxy;
$('#back').onclick = () => step(-1);
$('#fwd').onclick = () => step(1);
$('#reload').onclick = () => { show(tab()); draw(); };
$('#home').onclick = () => go(toUrl(S.settings.home));
$('#addr').onsubmit = e => { e.preventDefault(); const u = toUrl($('#url').value); $('#url').blur(); if (u) { try { new URL(u); go(u); } catch { alert('Invalid address'); } } };
$('#star').onclick = () => {
  const t = tab(), url = t.hist[t.i]; if (!url) return;
  const i = S.bookmarks.findIndex(b => b.url === url);
  i < 0 ? S.bookmarks.push({ title: t.title || url, url }) : S.bookmarks.splice(i, 1);
  save('bookmarks'); draw();
};
theme(); newTab();
