# MS Browser

- `public/`  browser app (HTML, CSS, JS) -> Vercel
- `server/`  private proxy (Node.js, no packages) -> a host that ALLOWS proxies (e.g. your own VPS)

Vercel's fair use guidelines do not allow proxies or VPNs: https://vercel.com/docs/limits/fair-use-guidelines
`.vercelignore` keeps `server/` out of the Vercel deployment.

## 1. Browser app on Vercel
Push this folder to GitHub, import it at vercel.com/new (Framework: Other), Deploy.

## 2. Proxy
Check your host's terms first. With Node 18+:

    PROXY_PASSWORD='a-long-random-password' PUBLIC_URL='https://proxy.yourdomain.com' node server/proxy.js

Put it behind HTTPS (for example Caddy: `caddy reverse-proxy --from proxy.yourdomain.com --to :8787`).
Windows PowerShell: set `$env:PROXY_PASSWORD` first.

## Proxy is optional
The Proxy ON/OFF button is OFF by default. OFF loads sites directly (no server needed), but many sites block embedding, and extensions, userscripts and zoom do not apply.

## 3. Connect
MS Browser -> menu -> Settings -> enter proxy address and password -> Connect.

## Local test
Run the proxy with `PROXY_PASSWORD=... node server/proxy.js`, then in another terminal
`npx serve public` and connect to http://localhost:8787

## Limits
- Logins do not persist (no cookies are forwarded).
- Complex sites (YouTube, Google sign-in, banking, CAPTCHA pages) will likely break.
- Chrome Web Store extensions cannot run in a web page; use built-in extensions and userscripts.
- Userscripts support a basic subset of Stay / Tampermonkey features.
- For personal use. Do not share the password; you are responsible for traffic from your server.
