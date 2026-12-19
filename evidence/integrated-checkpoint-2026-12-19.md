# Integrated implementation checkpoint — 2026-12-19

Candidate: `268ab12fce9a7e4a037988721d8a7f12c9d88f6d` ([PR #11](https://github.com/gpower-crypto/resource-scheduling/pull/11)). W0: `ea12f97611294a2b560191672a1c768d857749a1` ([PR #8](https://github.com/gpower-crypto/resource-scheduling/pull/8), [green CI](https://github.com/gpower-crypto/resource-scheduling/actions/runs/50501540761)). Candidate-only ancestry reconciliation includes W0, with integrated manifest/lock retained. Main still `8e147331c20cfb283fb0180e66af02c50a02fd25`. All review gates remain pending; no merge to main.

## Actual results
- [50504181060](https://github.com/gpower-crypto/resource-scheduling/actions/runs/50504181060) at 4572b469: functional E2E 8/8, API/DB/worker, lint/types/build, contract and RTL, audit, performance comparison passed; image built, restore failed on PG client version. Raw trial evidence in candidate evidence/performance-4572b469.json.
- [50504734388](https://github.com/gpower-crypto/resource-scheduling/actions/runs/50504734388) at 4b5eea55: frozen install, lint/types/build, six contract tests, three RTL tests, 17 interaction assertions, provider checks, migrations, real concurrent API and HTTP worker suites, nine of ten browser tests, image build, PG16 backup/restore 34 bookings and audit passed. Multi-surface axe journey stopped at sign-in; probable fixture runner rate limit (not confirmed by response capture). Performance skipped. 
- [50505129770](https://github.com/gpower-crypto/resource-scheduling/actions/runs/50505129770) at 268ab12: frozen install, lint/types/build, contracts/RTL, isolated checks, real DB/API/worker, Chromium installation, image/backup/restore/container readiness succeeded. Combined functional browser step failed; exact cause not yet established because job log endpoint returned 404 during active run. React/gesture performance step executing at last observation; audit and artifact upload pending. Do not infer final pass. Inspect completed log and fix actual failure, preserving production rate limits and previous successful tests.

## Acceptance disposition (not blanket release certification)
| Gate | Disposition |
|---|---|
| A01–03 | Core real DB/API concurrency, interval boundaries, cross-resource create, version/move/cancel and archive tests passed, including 20 repeat races. |
| A04 | DST gap/repeated offset API, 23/25h axis and editor checks passed; complete display matrix/manual operator walkthrough pending. |
| A05 | Receipt replay, stale version rejection, isolated optimistic overlays, committed-create lost-response/reload E2E passed; full cancel-loss and multi-operation browser matrix pending. |
| A06 | Pointer creation preview/Escape and actual move/end resize API persistence passed on 4b5eea55; cross-resource/each-edge/pointercancel mobile matrix incomplete. |
| A07–08 | Keyboard-grid/edit and initial schedule axe checks passed; expanded multi-surface browser gate open, manual screen reader/zoom/focus audit outstanding. |
| A09–10 | Provider boundary checks and real PostgreSQL HTTP-fixture full/incremental/failure/lease tests passed; external account not configured. |
| A11–12 | Sync write guard, tenant/role/session/CSRF/idempotency assertions passed; full collision resolution and security coverage matrix incomplete. |
| A13 | Responsive agenda, committed receipt reload, resource/sync and workspace-permission clearing verified on earlier revisions; complete offline/zoom/deep-link matrix pending. |
| A14 | Real 3000/8000 booking benchmark passed at 4572b469: median navigation 952/1068ms vs 2872/6706ms, DOM 4644/5724 vs 47665/106965, API p95 137.1/127.1ms. Scroll p95 83.3/50ms not drag p95. Latest React/gesture profiling pending, separate edit response and true warm navigation thresholds not yet measured. |
| A15 | Frozen install, migrations/seed, image build and matching PG16 backup/restore passed; container readiness passed 268ab12; full Compose boot and worker process kill/restart not independently demonstrated. |
| A16 | External Google account/configuration/live synchronization/cloud deployment deferred by owner. |

Backend runtime modules use Node ESM JS with shared TypeScript/Zod contracts (not wholly statically typed backend); frontend and contracts compile with TypeScript. No live provider setup, deployments, paid runners or billing changes; actual account minute consumption unavailable. Independent reviewer unavailable in session; PR #1/#8/#11 reviews empty. No self-approval. Next action: inspect latest completed job log and artifact, resolve browser/performance failures, finish outstanding acceptance evidence and obtain independent review before authorized merges. No routine owner approval needed for development.
