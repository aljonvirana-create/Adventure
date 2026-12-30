# Deploying WILDBOUND 3D

`server.py` (Python stdlib only) serves the built `dist/` bundle, `/health`, `/ws` multiplayer, RBAC accounts (`data/users.json`), and per-account cloud saves (`data/saves/<user>.json`) on one port.

## 1. Local build & run

```bash
npm ci
npm run build
python server.py
```

By default `server.py` binds `127.0.0.1:8000` locally (or `0.0.0.0:$PORT` when `PORT` is set or running in a container).

## 2. Docker (single command)

```bash
docker build -t wildbound-3d .
docker run -d --name wildbound -p 8000:8000 -v wildbound-data:/app/data wildbound-3d
```

Mount a persistent volume at **`/app/data`** so `users.json` and `saves/*.json` survive container restarts and upgrades.

## 3. Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `HOST` | `127.0.0.1` local / `0.0.0.0` container | Bind address |
| `PORT` | `8000` | HTTP + WebSocket port |
| `WILDBOUND_MAX_CONN_PER_IP` | `20` | Concurrent WebSocket cap per client IP |
| `WILDBOUND_ALLOWED_ORIGINS` | unset (same-host/localhost) | Comma-separated allowed WS `Origin` URLs (CSWSH guard) |
| `WILDBOUND_SESSION_TTL_DAYS` | `30` | Session token expiry TTL in days |
| `WILDBOUND_BACKUP_KEEP` | `5` | Rotating backup snapshots retained in `data/backups/` |
| `WILDBOUND_ENABLE_HSTS` | `0` | Set to `1` behind HTTPS proxy to emit HSTS header |
| `WILDBOUND_DEBUG` | unset | Set to `WS` to enable request/WS logs |

Security defaults: HTML responses emit a tight `Content-Security-Policy` plus `X-Content-Type-Options`, `Referrer-Policy`, and `X-Frame-Options`. Auth endpoints apply sliding-window brute-force lockout, build removals enforce piece ownership (`owner` or `mod`/`admin`), and audit events log without passwords or tokens.

## 4. Health check & PaaS hosting

- Health endpoint: **`GET /health`** -> `200 OK` JSON (`{"status":"ok","rooms":...,"players":...,"uptimeSec":...}`).
- Works out of the box with the included `Dockerfile` on **Railway**, **Render**, **Fly.io**, or any VPS with Docker + Caddy/Nginx.
- Attach a persistent disk/volume to `/app/data` in your host dashboard.

## 5. HTTPS & WSS notes

- Put TLS termination (Caddy, Nginx, Cloudflare, or your PaaS proxy) in front of port `8000` and forward WebSocket upgrades on `/ws`.
- The client automatically upgrades `ws://` to `wss://` when served over `https://`.
- Three.js r160 is bundled locally in `dist/lib/three.min.js` (no external CDN required).
