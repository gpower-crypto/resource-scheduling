# Local development and verification

## Docker quick start
See [README](../README.md). Compose starts PostgreSQL, runs the migration service, then starts the API/UI container and separate worker. Only loopback ports are published. Configure a fresh synthetic database; do not reuse a production connection. Seed accounts use the password you choose. Keep Google settings unset. Run the same commands as README and visit http://localhost:4173.

## Native development
Requirements: Node 24.24.0, pnpm 10.24.0, PostgreSQL 16; Docker can supply only the database. Copy .env.example to .env, populate the same secrets as above and set `DATABASE_URL=postgresql://scheduling:<your-url-safe-local-password>@127.0.0.1:5432/scheduling`. Use `APP_ORIGIN=http://localhost:4173`. Export the variables for test subprocesses; for a POSIX shell, `set -a; . ./.env; set +a` with shell-safe values. On Windows use PowerShell environment variables or Docker-only quick start.
```sh
pnpm install --frozen-lockfile
docker compose up -d postgres
pnpm db:migrate
pnpm db:seed
pnpm build
pnpm build:web
pnpm start
```
The worker is separately runnable with `pnpm worker`; no account configuration is needed for local-only scheduling. Check `/health/live` and `/health/ready`.

## Automated verification (fresh disposable database)
Run in repository root, with exported DATABASE_URL, AUTH_SECRET, APP_ORIGIN and SEED_PASSWORD. For Playwright use APP_ORIGIN=http://127.0.0.1:4173 (matching test server origin). Stop any already-running API at that port before the browser suite; Playwright starts its own server. Tests mutate synthetic data, so begin with a fresh database and run in this order.

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck && pnpm typecheck:web
pnpm build && pnpm build:web
pnpm test:contracts
pnpm test:component
node apps/web/src/schedule/core/interaction.check.mjs
node apps/worker/src/provider/google.check.mjs
pnpm db:migrate && pnpm db:migrate && pnpm db:seed
pnpm test:migrations
node --test tests/integration/api.test.mjs
node --test tests/integration/worker.test.mjs
pnpm exec playwright install chromium
pnpm test:e2e --grep-invert 'virtualized vs full|axe scans login'
AXE_ONLY=1 pnpm test:e2e --grep 'axe scans login'
pnpm audit --audit-level moderate
```

Run the two Playwright invocations separately (fresh server process and login-rate-limit window). The POSIX environment assignment above can be replaced by `$env:AXE_ONLY='1'` in PowerShell before the second command, then remove it afterwards. JSON reports are written under test-results/; failure traces/screenshots are not committed. The provider integration uses a local HTTP fixture and real DB staging/publication.

## Reproduce performance
Use a disposable database only, the same env as above, and no existing server at 4173. The diagnostic build explicitly enables full rendering and React profiling; it is not the production build.
```sh
PERF_SEED=1 node scripts/seed-performance.mjs
VITE_PERF_COMPARE=1 pnpm build:web
PERF_SEED=1 pnpm test:e2e --grep 'virtualized vs full'
pnpm build:web
```
[Method](../evidence/performance-method.md) and [measurements](../evidence/performance-268ab12.json). Results vary by runner and hardware.

## Reproduce screenshot captures
Use a separate fresh synthetic DB seeded with the ordinary seed, build and start the app, install Chromium, export the environment above, then run `PORTFOLIO_CAPTURE=1 node scripts/capture-portfolio.mjs`. It signs in using local seed credentials and creates additional illustrative bookings through the real API; it intentionally fails if the dataset already conflicts. Output under test-results/portfolio/ includes JPEGs and a manifest. Never use actual customer data. [Screenshot manifest](screenshots/manifest.json).

## Operations
[Runbook](runbook.md) covers backup, recovery and worker leases; [future hosting plan](deployment.md) is not a provisioned cloud environment.
