# Resource Scheduling

[Browse the application source](https://github.com/gpower-crypto/resource-scheduling/tree/work/v1-application-candidate) · [Run locally](#run-locally)

**Plan shared rooms and equipment without double-booking them.**

Resource Scheduling is a browser-based workspace for studio coordinators and operations teams. Reserve exclusive resources on a timeline, move or resize bookings, inspect changes, and resolve conflicts when another operator has booked the same time. A separate calendar worker imports external busy periods without writing to the external calendar.

React · TypeScript · TanStack Query & Virtual · Fastify · PostgreSQL · Better Auth · Playwright

![Northline Studio resource timeline with real seeded bookings](https://github.com/gpower-crypto/resource-scheduling/blob/work/v1-application-candidate/docs/screenshots/01-schedule.jpg?raw=true)

*Actual application captured in Chromium against Fastify and PostgreSQL, using synthetic Northline Studio data. No live Google account or cloud deployment.*

## What you can do

- Browse a day or three-day resource timeline, switch time zones, search resources and inspect bookings. On smaller screens, switch to an agenda.
- Create a reservation by selecting a free interval or dragging on the grid. Move bookings between resource rows and resize either edge; keyboard-operable forms provide an alternative to dragging.
- See a rejected booking draft when another operator wins a reservation, then change the proposed time. The server, not the client, decides whether a booking can commit.
- Recover a committed operation after a lost response or browser reload without creating another booking.
- Manage resources and view calendar mapping/synchronization status. Stale or unsupported external availability prevents availability-changing writes rather than appearing free.

| Inspect and edit | Recover from conflicts |
| --- | --- |
| ![Booking inspector](https://github.com/gpower-crypto/resource-scheduling/blob/work/v1-application-candidate/docs/screenshots/02-inspector.jpg?raw=true) | ![Second operator's rejected booking draft](https://github.com/gpower-crypto/resource-scheduling/blob/work/v1-application-candidate/docs/screenshots/04-conflict.jpg?raw=true) |

[**Product walkthrough**](https://github.com/gpower-crypto/resource-scheduling/blob/work/v1-application-candidate/docs/walkthrough.md) · [**Engineering architecture**](https://github.com/gpower-crypto/resource-scheduling/blob/work/v1-application-candidate/docs/engineering.md)

## Run locally

Docker Engine/Desktop with Compose v2 is enough.

```sh
git clone --branch work/v1-application-candidate https://github.com/gpower-crypto/resource-scheduling.git
cd resource-scheduling
```

1. Copy `.env.example` to `.env`. Set a URL-safe local-only `POSTGRES_PASSWORD`, a unique `AUTH_SECRET` (32+ characters), and a `SEED_PASSWORD` (12+ characters). Keep `APP_ORIGIN=http://localhost:4173`. Leave Google credential fields blank.
2. Start the services and seed the synthetic workspace. Make `SEED_PASSWORD` available in your shell as well (same value as in .env) if Compose does not pass it from the project environment.

```sh
docker compose up -d --build --wait
docker compose run --rm --no-deps -e NODE_ENV=development -e SEED_PASSWORD app node scripts/seed.mjs
```

3. Visit **http://localhost:4173**, sign in and select **21 December 2026** in the date picker. The initial dataset includes five resources and one booking, Product photography. The richer screenshots use additional synthetic reservations created through the API by the screenshot harness.

| Local test account | Role |
| --- | --- |
| `seed-admin@example.invalid` | Schedule, resources, calendar settings |
| `seed-scheduler@example.invalid` | Create, edit and cancel bookings |
| `seed-viewer@example.invalid` | Read-only |
| `seed-other@example.invalid` | Separate workspace, isolation test |

All four use your configured local `SEED_PASSWORD`. The seed is intentionally prohibited in production; self-service signup is disabled. A second seed run does not replace existing account passwords. If changing the seed password after first initialization, use a new disposable database.

`docker compose down` stops the services and keeps data. **`docker compose down --volumes` deletes the local database**; use only for an intentional reset. For a native Node setup and exact verification commands, see [local development](https://github.com/gpower-crypto/resource-scheduling/blob/work/v1-application-candidate/docs/local-development.md).

## Engineering at a glance

```mermaid
flowchart LR
  U["React UI\nTimeline + editor"] -->|"Same-origin HTTP"| A["Fastify API\nSession + validation"]
  A -->|"Transactions / receipts"| D[("PostgreSQL 16")]
  G["Google Calendar\nRead-only API"] -->|"Paginated changes"| W["Calendar worker\nLease + staging"]
  W -->|"Atomic mirror publish"| D
  A -->|"Snapshot + revision"| U
```

**Correctness before visual confirmation.** PostgreSQL range exclusion protects active bookings of an exclusive resource. The API serializes short workspace writes, verifies versions, records operation receipts and returns consistent revisioned snapshots. TanStack Query owns fetched snapshots; isolated optimistic overlays preserve pending proposals without discarding unrelated changes. The pointer controller previews locally on animation frames; mutations occur only on release or explicit form submission. Temporal distinguishes ambiguous and nonexistent local times.

**Calendar synchronization is deliberately inbound-only.** The worker stages pages and commits the mirror and terminal token together. Expired leases, 410 token invalidation, malformed/unsupported events and authorization loss have explicit recovery or blocked-availability states. The real adapter is verified with a local HTTP fixture, not a connected Google account.

[Architecture, data model and failure paths →](https://github.com/gpower-crypto/resource-scheduling/blob/work/v1-application-candidate/docs/engineering.md)

## Verified engineering evidence

Measured against synthetic data in the actual API-connected application on a GitHub-hosted Chromium runner. Five recorded trials per dataset and mode after a discarded warm-up; same API, DB and timeline layout.

| Metric | 3,000 bookings | 8,000 bookings |
| --- | ---: | ---: |
| Median full navigation, virtualized / full render | 605 / 3,373 ms | 1,130 / 6,638 ms |
| DOM nodes, virtualized / full render | 4,644 / 47,665 | 5,724 / 106,965 |
| Rendered resource rows, virtualized / full | 18 / 100 | 18 / 200 |
| p95 API response (virtualized profile) | 83.1 ms | 109.3 ms |
| p95 drag frame / preview feedback | 16.8 / 48.6 ms | 16.8 / 50.1 ms |
| p95 scroll frame | 66.7 ms | 50 ms |

Virtualization reduced median full-navigation time by 82% and 83%, and DOM nodes by 90% and 95% respectively. Scroll pacing remains uneven; the larger navigation median exceeds one second. Preview feedback is a mutation-observer proxy, not measured paint. True warm navigation and edit-response latency were not measured.

[Benchmark log data](https://github.com/gpower-crypto/resource-scheduling/blob/work/v1-application-candidate/evidence/performance-268ab12.json) · [Profiling run](https://github.com/gpower-crypto/resource-scheduling/actions/runs/50505129770) · [Method and limitations](https://github.com/gpower-crypto/resource-scheduling/blob/work/v1-application-candidate/evidence/performance-method.md)

## Tests and quality

[Functional/local-runtime CI](https://github.com/gpower-crypto/resource-scheduling/actions/runs/50507302889) passed at `76bf4f6`: frozen install, lint, TypeScript, builds, six contract tests, three editor component tests, interaction/provider checks, actual PostgreSQL migrations and integration tests, ten Playwright journeys (zero flaky), multi-screen axe scans, image build, database restoration and fresh Compose boot/worker restart. Twenty repeated overlapping-create races each admitted one booking and rejected one. No known moderate-or-higher dependency vulnerabilities were reported by the audit at that revision.

```sh
pnpm lint
pnpm typecheck && pnpm typecheck:web
pnpm test:contracts
pnpm test:component
```

[Full reproducible verification commands](https://github.com/gpower-crypto/resource-scheduling/blob/work/v1-application-candidate/docs/local-development.md) · [Acceptance evidence](https://github.com/gpower-crypto/resource-scheduling/blob/work/v1-application-candidate/evidence/release-acceptance.md) · [Screenshot capture manifest](https://github.com/gpower-crypto/resource-scheduling/blob/work/v1-application-candidate/docs/screenshots/manifest.json)

## Repository map

| Path | Responsibility |
| --- | --- |
| `apps/web/src/main.tsx` | Workspace, timeline, editor, query/mutation integration |
| `apps/web/src/schedule/core/` | Interval geometry, focus, optimistic projection, pointer lifecycle |
| `apps/api/src/` | Fastify routes, auth, authorization, transactions and receipts |
| `apps/worker/src/` | Durable inbound calendar synchronization |
| `packages/contracts/src/index.ts` | Shared Zod schemas and Temporal interval validation |
| `db/migrations/` | Database constraints, tenant keys, state and sync tables |
| `tests/` | Real database/API/worker, RTL and browser verification |

## Application scope

The application supports exclusive resources and single bookings, with read-only calendar synchronization. Recurring bookings, capacity pools and bidirectional calendar writes are outside the current scope. Local verification uses synthetic data and an HTTP calendar fixture, not a connected Google account. [Deployment configuration](https://github.com/gpower-crypto/resource-scheduling/blob/work/v1-application-candidate/docs/deployment.md) documents the hosting architecture. Automated accessibility checks are not blanket WCAG certification.
