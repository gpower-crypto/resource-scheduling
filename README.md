# Resource Scheduling
Resource-booking workspace for professional operators. **Owner-approved v1; locally verified release candidate, awaiting independent review; not externally deployed.**
- [Product and design](docs/product.md) · [Architecture](docs/architecture.md) · [API contracts](docs/contracts/v1.md)
- [Acceptance gates](docs/acceptance.md) · [Release evidence and review handoff](evidence/release-acceptance.md) · [Delivery and recovery](docs/runbook.md) · [Future hosting configuration](docs/deployment.md) · [Agent authority](AGENTS.md)

## Quick start — Docker Compose (synthetic data only)
Copy `.env.example` to `.env` and fill a URL-safe local POSTGRES_PASSWORD, a unique AUTH_SECRET (32+ characters) and SEED_PASSWORD (12+ characters). Docker Compose v2 is sufficient; no host Node installation is needed.
```sh
docker compose up -d --build --wait
docker compose run --rm --no-deps -e NODE_ENV=development -e SEED_PASSWORD app node scripts/seed.mjs
```
Open http://localhost:4173 and use the seed account below. The migration service runs before the app, and the worker runs separately. `docker compose down` stops services while preserving the database; `docker compose down --volumes` intentionally deletes the local database. Never run the local seed in production.

## Run locally with Node (alternative)
Requirements: Node 24.24.0, pnpm 10.24.0, PostgreSQL 16, Docker Compose for the database if desired. Copy .env.example to .env, choose your own URL-safe local POSTGRES_PASSWORD, matching DATABASE_URL, AUTH_SECRET (at least 32 characters), and SEED_PASSWORD (at least 12 characters). Use loopback APP_ORIGIN=http://localhost:4173. Leave calendar credentials unset.
```sh
pnpm install --frozen-lockfile
docker compose up -d postgres
pnpm db:migrate
pnpm db:seed
pnpm build
pnpm build:web
pnpm start
```
Open http://localhost:4173. Sign in as seed-admin@example.invalid, seed-scheduler@example.invalid or seed-viewer@example.invalid with your seed password. Other tenant: seed-other@example.invalid. Select 2026-12-21 for the synthetic schedule. Start pnpm worker separately if testing a locally provisioned mapping (no external account authorized).
```sh
pnpm typecheck && pnpm typecheck:web
pnpm test:contracts
pnpm test:component
pnpm lint
node apps/web/src/schedule/core/interaction.check.mjs
node apps/worker/src/provider/google.check.mjs
# Use a fresh disposable DB for integration/E2E tests.
pnpm test:migrations
node --env-file-if-exists=.env --test tests/integration/api.test.mjs
node --env-file-if-exists=.env --test tests/integration/worker.test.mjs
pnpm exec playwright install chromium
pnpm test:e2e --grep-invert 'virtualized vs full|axe scans login'
pnpm test:e2e --grep 'axe scans login'
```
The workflow uses actual PostgreSQL and Chromium on standard GitHub-hosted runners. Functional/local-runtime CI: [run 50506492605](https://github.com/gpower-crypto/resource-scheduling/actions/runs/50506492605) at cc13f46. For exact evidence and outstanding gates see [release acceptance](evidence/release-acceptance.md) and [PR #11](https://github.com/gpower-crypto/resource-scheduling/pull/11). External account configuration, live Google synchronization and cloud deployment remain deferred. Do not treat this candidate as an independently reviewed release.
