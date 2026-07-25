# Production vs local disk map

Use this to keep the machine clean without breaking production (`https://bingochampgame.lat`).

Docker builds use repo root as context (`deploy/docker-compose.yml` → `context: ..`) but only **COPY** specific paths. Anything not copied cannot affect the running app **unless** you upload it with `smart-deploy.ps1`.

## Relevant for production (keep)

| Path | Why |
|------|-----|
| `backend/src/**` | Game server source |
| `backend/package.json`, `package-lock.json`, `tsconfig.json` | Backend image build |
| `frontend/src/**`, `frontend/index.html`, `frontend/vite.config.*`, `frontend/tailwind.*`, `frontend/tsconfig.*`, `frontend/package*.json` | Player app build |
| `admin/src/**`, `admin/index.html`, `admin/vite.config.*`, `admin/tailwind.*`, `admin/tsconfig.*`, `admin/package*.json` | Admin web build |
| `admin/public/bingo-champ-admin.apk` (+ `.version.json`) | Served + copied into backend APK folder |
| `admin/public/bingo-champ-gateway.apk` (+ `.version.json`) | Gateway APK distribution |
| `deploy/Dockerfile.*`, `deploy/docker-compose.yml`, `deploy/nginx/**`, `deploy/smart-deploy.ps1`, `deploy/setup-*.sh`, `deploy/env.example` | Deploy / HTTPS / rebuild |
| `README.md`, `docs/**` (optional) | Human docs only — not in runtime image |
| `sms-gateway-app/app/src/**` (+ Gradle project files) | Only needed when **rebuilding** the gateway APK |

## Irrelevant for production (safe to remove locally)

Moved under `_irrelevant/` or listed below. **None of these are COPY’d into Docker images.**

### Already moved → `_irrelevant/`

- `one-off-scripts/` — ad-hoc `_check_*`, `_diag_*`, `_fix_*`, `_wallet_prod.json`, etc.
- `logs/` — tunnel / Cloudflare log files

### Safe to delete on disk (regenerated or local-only) — large

| Path | Approx size | Notes |
|------|-------------|--------|
| `.android-build/` | ~1.5 GB | Local Android build cache (gitignored) |
| `admin/tools/` | ~630 MB | Bundled JDK / cmdline-tools for local APK builds |
| `admin/android/` build outputs (`.gradle`, `app/build`, `build`) | hundreds of MB | Keep project sources if you rebuild admin APK; delete `**/build` and `.gradle` anytime |
| `sms-gateway-app/app/build/` | ~100 MB | Gradle intermediates |
| `sms-gateway-app/.gradle/` | varies | Gradle cache |
| `frontend/dist/` | ~50 MB | Rebuilt inside Docker |
| `admin/dist/` | ~180 MB | Rebuilt inside Docker |
| `backend/data/` | small | **Local** wallet/game JSON only — production uses Docker volume `backend-data` |
| `**/node_modules/` | large | Reinstalled with `npm ci` in Docker / locally |
| `scripts/.gemini_api_key` | tiny | Secret; never deploy |

### Ops scripts (`scripts/**`)

Not in the Docker image. Keep if you still use voice/tunnel helpers; otherwise archive under `_irrelevant/ops-scripts/`. Removing them does **not** change production.

## Guarantees

1. `.dockerignore` excludes `_irrelevant/`, build caches, `dist`, local data, tools, and logs.
2. `.gitignore` ignores `_irrelevant/` and the large local caches so they are not committed.
3. Production containers only receive what Dockerfiles **COPY** (see `deploy/Dockerfile.backend`, `deploy/Dockerfile.web`).
