# Local release acceptance and independent review handoff — 2026-12-19
## Disposition
Internally verified **functional/local-runtime candidate**, not independently accepted or merged. Source revision `cc13f46b8c630678d85478824816693777ab0672`, tree `08d59542b38167ddcbdd3c17e34fb646671ee744`, [CI run 50506492605](https://github.com/gpower-crypto/resource-scheduling/actions/runs/50506492605), job 155841115362, completed **success**. Standard ubuntu-latest runner, Node 24.24.0, pnpm 10.24.0, real PostgreSQL 16 services and Chromium. Subsequent documentation-only consolidation preserves the verified implementation; exact source SHA and run remain the evidence basis. PR #11 targets main, main remains 8e147331c20cfb283fb0180e66af02c50a02fd25. No independent reviewer approved; earlier drafts #1/#8/#9/#10 retained as historical workstreams, no separate merge. Owner review of prior run does not constitute independent acceptance.

## Actual functional verification
- Frozen committed lock installation; ESLint/source hygiene; TypeScript for shared contracts and web; both builds. Backend is Node ESM JS with shared Zod/TS contracts, not fully typed TS.
- Six contract tests and three actual booking editor RTL tests passed; 17 named interaction checks (14+3) and 11 provider boundary checks plus four precision cases; repeated migrations, seeded tenant/roles, real DB exclusion/FK test, real API and HTTP fixture calendar worker integration passed.
- API integration: 20 repeated simultaneous overlapping creates assert one 201, one 409 and exactly one active row; different resources both commit; touching/one-minute overlap/zero-duration/overnight; concurrent edit/version, cancel/edit, move/create; DST gap and both offsets; resource archive guard; tenant/role/session/CSRF/receipt scope.
- Real worker: full and incremental pagination with terminal token, id-only cancellation, 410 invalidation, partial failure, recurrence fail closed, 429/401 recovery, stale lease/fence and replacement publication. Provider fixture only, no live Google calls.
- Nine functional Playwright journeys passed (19.0s reported); separate accessibility journey passed (5.4s reported). Two independent explicit browser contexts verify distinct seed admin/scheduler identities, winning 201, losing 409 with correct conflicting booking ID, retained draft, only winning booking in snapshot, conflict-dialog axe. Real pointer create/preview/Escape, move across resources, both resize edges, keyboard edit/resize/cancel, DST and responsive agenda, lost-create-response/reload receipt, resources/sync and permission clear. Axe scans login, schedule, editor, inspector, conflict, synchronization and mobile agenda without reported violations in tested WCAG tags. No blanket WCAG claim.
- Image built, container readiness passed, backup and restore with PG16 tools preserved 34 booking rows. Fresh Compose boot with automatic migration, explicit seeded local auth and schedule check; worker killed and restarted and same smoke passed again. This is idle/local worker lifecycle, not live provider crash test; DB fault test separately covers stale lease.
- Moderate-level dependency audit: no known vulnerabilities found. No claim of complete security certification.

## Performance evidence
[Diagnostic run 50505129770](https://github.com/gpower-crypto/resource-scheduling/actions/runs/50505129770) at 268ab12fce9a7e4a037988721d8a7f12c9d88f6d: performance step passed; overall run failed on Axe/Playwright context setup, now corrected with no product code change in cc13f46. See [recorded log data](performance-268ab12.json) and [prior rendering comparison](performance-4572b469.json).
| Recorded metric | 100 resources / 3,000 bookings | 200 resources / 8,000 bookings |
|---|---:|---:|
| Median navigation virtual / full | 605 / 3373 ms | 1130 / 6638 ms |
| DOM nodes virtual / full | 4644 / 47665 | 5724 / 106965 |
| Rendered rows virtual / full | 18 / 100 | 18 / 200 |
| API p95 virtual | 83.1 ms | 109.3 ms |
| Median React render duration virtual / full (sum across commits) | 225 / 2026.1 ms | 293.9 / 4546.7 ms |
| p95 drag frame virtual | 16.8 ms | 16.8 ms |
| p95 preview feedback virtual | 48.6 ms | 50.1 ms |
| p95 scroll frame virtual | 66.7 ms | 50 ms |
Gesture targets <=33ms and <=100ms and API <=500ms met on reference diagnostic build. Navigation is full-page, not true warm in-app navigation; stretch median exceeds 1s, scroll still has uneven frame pacing. Preview is mutation-observer proxy, not paint timing. No edit-response measure or general production performance guarantee. Full raw artifact retained on original run subject to 3-day expiry; committed job-log data is durable. No marginal optimization or unnecessary repeat benchmark per owner direction.

## Acceptance gate disposition
PASS = core specified automated behavior passed; PARTIAL = meaningful evidence with explicit residual oracle not exercised. Independent acceptance of disposition still required.
| Gate | Disposition and residual |
|---|---|
| A01–A03 | PASS core real API/database overlap, race, interval, version, archive assertions. Tests use concurrent Promise.all requests, not a separate synchronization barrier at the database lock. |
| A04 | PARTIAL: DST gap/repeated offset, elapsed duration and 23/25h timeline logic passed; complete Singapore/Kolkata/NY browser display matrix not individually exercised. |
| A05 | PARTIAL: optimistic reducer ordering/rollback and independent pending operation checks, API conflict/receipt, two-browser create conflict and committed-create lost-response recovery passed. Full cancel-loss and same-booking concurrent edit browser matrix not separately demonstrated. |
| A06 | PARTIAL: real pointer create/preview/Escape, cross-resource move, both resize edges persisted; isolated pointer checks and keyboard/form alternatives. Exhaustive invalid-slot/pointercancel and touch hardware coverage not demonstrated. |
| A07–A08 | PARTIAL: keyboard grid/editor and multi-screen axe pass including conflict/mobile; manual screen reader, true browser zoom, contrast/reduced motion/target-size and complete keyboard-only focus walkthrough remain independent/manual review work. |
| A09–A10 | PASS core durable HTTP fixture sync/fault and provider-boundary checks, stale lease; full live OAuth and real account deferred. |
| A11–A12 | PARTIAL: worker collision detection/retention and stale write gate, real role/tenant/session/CSRF checks. Complete integrated collision-resolution and exhaustive adversarial security matrix not demonstrated. |
| A13 | PARTIAL: responsive 320px agenda, resource/sync, permission clearing and lost-response reload; exhaustive offline/reconnect/zoom/deep link matrix not demonstrated. |
| A14 | PARTIAL: recorded profiling and gesture targets met, navigation and scroll limitations above; true warm navigation and edit latency not measured. |
| A15 | PASS core local CI, fresh Compose, migrations/seed, auth, readiness, worker process restart, image and PG16 restore; not a production disaster recovery test. |
| A16 | DEFERRED external: live Google Calendar and cloud provisioning not authorized; [hosting configuration](../docs/deployment.md) documented for GCP/Vercel/Supabase. |
No hidden waivers or changed acceptance targets. The owner's scope direction is to stop marginal tuning/feature expansion and record limitations. Reviewer assesses remaining coverage and risk against original gates; do not self-approve.

## Independent reviewer checklist
1. Read original owner-approved decisions and shared contracts; inspect migrations, exclusion constraint, tenant scoping, lock ordering, version/receipt semantics and real SQL evidence.
2. Inspect provider boundary, mapping and token privacy, staged publish, stale leases, auth loss and collision guard; assess worker/API lock coordination.
3. Inspect optimistic state and pointer/keyboard/focus semantics against actual browser tests, including lost-response recovery and conflict retention.
4. Run README quick start and verify local journeys; review accessibility manually where available and assess recorded coverage gaps, security limitations and measured performance.
5. Confirm no fixture secrets/public account setup, no deployment/spend; check immutable exact tested commit, candidate doc-only consolidation, actual run and original design/contract diffs. Submit an independent review on PR #11; address material findings, then merge only under authorized rules. Do not merge predecessor PRs separately.

## Durable evidence and limits
Previous [W0 run](https://github.com/gpower-crypto/resource-scheduling/actions/runs/50501540761), [failed/repaired prior checkpoint](integrated-checkpoint-2026-12-19.md), [W0 remediated run](w0-remediated-run.md). Run 50506492605 had passing tests but its artifact upload warned that the report directory was empty. Logs remain valid; the follow-up test-harness change uses absolute report paths and explicitly checks that both JSON reports exist before uploading. Check the latest PR run for actual artifact availability. No prior missing artifact is represented as uploaded. All code/changes remain in assigned private repo. No paid runners, billing changes, deployments or live calendar configuration; actual included-minute consumption unavailable. Manual independent review is the remaining release authority boundary.

## Portfolio handoff verification
Run 50507302889 at 76bf4f6 was fully green with both report files and uploaded artifact 17317766175, 10 browser tests, zero flaky, 35 restored booking rows. Run [50512952453](https://github.com/gpower-crypto/resource-scheduling/actions/runs/50512952453) at 9b25ff2 also green, captured seven authentic screens against a fresh synthetic DB through real API; artifact 17319876630. Images are committed with capture SHA-256 manifest in docs/screenshots/. The portfolio documentation adds no product feature or runtime change. Independent review still required. See docs/public-release-review.md for publication concerns; private-source locators were removed from the current architecture document, not from history.
