# Interview preparation

## A 60-second explanation
I built a resource scheduling workspace for exclusive studio rooms and equipment. Operators can inspect, create, drag, resize and edit bookings in a timezone-aware React timeline. The hard parts were preventing double-booking under concurrent writes, preserving local proposals when the server rejects them, making DST and keyboard interactions predictable, and importing external busy periods without treating stale data as reliable. I used PostgreSQL range exclusion plus short transactions, versioned updates and durable receipts; TanStack Query snapshots and optimistic overlays; and a separate staged calendar worker. I verified the actual API-connected app using real PostgreSQL, HTTP provider fixtures, RTL, Playwright and axe. It is locally runnable; live Google account and cloud deployment are intentionally deferred.

## Code-reading route
| Start here | Important symbols / mechanisms | What to explain |
| --- | --- | --- |
| [SQL migration](../db/migrations/0001_core.sql) | Booking exclusion, tenant FKs, receipt, calendar tables | Why the DB, not UI, owns overlap correctness |
| [Domain service](../apps/api/src/domain.mjs) | scoped, snapshot, checkAvailability, mutateBooking, match, hashRequest, nextRevision | Workspace lock, repeatable reads, savepoint + receipt, versions |
| [API server](../apps/api/src/server.mjs) | createServer, session, route | Better Auth sessions, membership, Origin/CSRF, typed problem responses |
| [Shared contracts](../packages/contracts/src/index.ts) | resolveLocal, resolveBookingInterval, scheduleSnapshot | IANA zones, gap/fold, validation on both sides |
| [React workspace](../apps/web/src/main.tsx) | WorkspaceView, Editor, Timeline, dispatch, finish, reconcile | Query lifecycle, pending operation recovery, focus and render integration |
| [Interaction core](../apps/web/src/schedule/core/interaction.mjs) | projectSchedule, acceptSnapshot, availabilityIntervals, proposeInterval, makeAxis, navigateGrid | Immutable projection, revision ordering, geometry, fail-closed local hints |
| [Pointer controller](../apps/web/src/schedule/core/pointer-controller.mjs) | installPointerController | Threshold, capture, RAF preview, edge scroll, cancel cleanup |
| [Provider boundary](../apps/worker/src/provider/google.mjs) | readGooglePages, normalizeGoogleEvent | Fixed origin, pagination, cancellation, unsupported events |
| [Worker](../apps/worker/src/worker.mjs) | claim, stage, publish, failAttempt, runOnce | Lease/fence, atomic publication, token recovery |
| [API tests](../tests/integration/api.test.mjs), [worker tests](../tests/integration/worker.test.mjs) | Real PostgreSQL and HTTP fixture | Race and recovery evidence |
| [Browser tests](../tests/e2e/scheduling.spec.ts), [benchmark](../tests/e2e/performance.spec.ts) | Two isolated contexts, response loss, axe, actual pointer, diagnostic rendering | Evidence beyond screenshots |

## Questions to rehearse

**Why not just check availability before inserting?** Two clients can both read an empty interval. A constraint enforced by PostgreSQL remains correct under concurrent inserts; the lock coordinates domain checks, receipt and revision. Half-open ranges permit adjacency. The API returns conflict details rather than leaking a raw database error.

**Why both a workspace lock and an exclusion constraint?** The lock serializes a workspace's writes (including worker publish) and gives coherent revision ordering. The exclusion is the independent invariant even for direct concurrent SQL. It trades write throughput for simpler correctness; I would measure contention before changing it.

**What if the user clicks save, the server commits and the network fails?** Keep the operation unresolved, don't display it as confirmed or blindly generate another key. Store minimal scoped recovery metadata, check the receipt, retry the same body/key if needed. The server's receipt is atomic with booking/audit/revision. The browser test actually commits a create and aborts its response, then reloads and recovers it. Cancel-loss and exhaustive multi-operation browser combinations were not separately tested.

**How do you avoid stale optimistic overwrites?** Query snapshots are the immutable base. Each operation has a separate proposal and status; only the rejected overlay is removed. Acknowledged data is kept until the authoritative revision catches up. Old occupancy remains protected while the proposal is unresolved. Polling/refetch plus revision comparison avoids replacing newer server state with older responses.

**How does virtualization help?** Only visible resource rows and time slots plus overscan/pinned focus are mounted, with visual booking overlays. On the same real API/DB diagnostic build, 100×30 and 200×40 datasets reduced DOM nodes from 47,665 to 4,644 and 106,965 to 5,724. Median full-navigation time fell from 3,373 to 605 ms and 6,638 to 1,130 ms. p95 drag frame 16.8 ms both; scroll p95 was still 66.7/50 ms. Those are measured synthetic-runner results, not a general SLA. Explain React profiler, discarded warm-up and five recorded trials; no true warm navigation or edit latency measurement.

**How do you handle daylight saving?** Store instants, use IANA timezone for labels/local input, require explicit offset in repeated hours and reject gaps. A day is local midnight to next midnight; ticks are elapsed instants. Move by elapsed duration. Tests cover 23/25-hour axes and real gap/fold API cases.

**What happens on external sync interruption?** A lease/fence and config generation guard a run; pages stage privately, publish only with terminal token. A 410 clears mirror/token and blocks until full rebuild. 429/5xx retry; authorization/unsupported/stale data blocks availability-changing writes. Local bookings are never erased by external changes. No live account was tested; explain the fixture and limitation.

**How did you verify accessibility?** Grid keyboard navigation, keyboard-operable dialogs/forms, focus retention, live notices and mobile agenda; real Playwright journeys and axe scans of login/schedule/inspector/editor/conflict/sync/mobile. Avoid saying fully WCAG compliant; manual assistive technology, zoom and device coverage remain.

**What would you improve next?** Independent review and security/manual a11y coverage first. Extract the large workspace composition into smaller modules, measure lock contention/scroll pacing only if actual workloads justify it, validate hosting proxy/TLS/session/rate limits before launch. No unnecessary feature expansion.

## Defensible resume evidence
Use wording consistent with your actual ownership and AI-assisted development process. Do not imply production users, live Google OAuth, cloud hosting or independently reviewed release.
- Built a React/TypeScript resource timeline with drag-and-drop bookings, resizing, timezone-aware views and keyboard-operable editing.
- Implemented PostgreSQL interval exclusion, versioned transactions and idempotent operation receipts; verified 20 repeated concurrent booking races and durable inbound calendar synchronization against a local HTTP fixture.
- Used TanStack Query snapshots and isolated optimistic overlays to reconcile conflicting or unknown mutation outcomes, including a real committed-response-loss/reload test.
- Profiled API-connected 3,000- and 8,000-booking synthetic datasets, reducing DOM nodes by approximately 90% and 95% versus full rendering; verified interactions and accessibility with RTL, Playwright and axe.

[Verified run](https://github.com/gpower-crypto/resource-scheduling/actions/runs/50507302889) · [Profiler run](https://github.com/gpower-crypto/resource-scheduling/actions/runs/50505129770) · [Detailed limitations](../evidence/release-acceptance.md).
