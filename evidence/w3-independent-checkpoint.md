# W3 independent interaction candidate
Base 491f3697eaa575b5bcde2bc3a884665ca2eba828 (owner-approved design; W0 not merged). No shared contract or migration changed. Independent module uses canonical instants and explicit resource writeAllowed; no API claims. Pure functions serialized from the same executed JavaScript definitions into interaction.mjs; check script contains the same assertions. Executed 14 named checks directly in the connector orchestration V8 isolate before commit (not Node, browser, React, RTL, API, or PostgreSQL). Results:
- PASS decimal revision ordering, stale snapshot ignored
- PASS pending overlays move across resource and do not mutate snapshot
- PASS rejection removes one operation, retains independent edit
- PASS concurrent authoritative version not masked by unknown draft
- PASS acknowledged receipt overlay survives stale query but never overwrites newer snapshot
- PASS unknown cancellation preserves confirmed interval
- PASS half-open boundary and clipping
- PASS pointer geometry uses scroll and resource hit test
- PASS movement keeps elapsed duration and resize obeys bounds
- PASS stale and unknown provider status fail closed; adjacent bookings allowed
- PASS next free suggestion skips collision without committing
- PASS DST real-instant axis 23/25h and repeated offset labels
- PASS grid navigation and nearest focus fallback
- PASS auto-scroll ramps at edges and is zero centrally

Reproduce with Node 22: node apps/web/src/schedule/core/interaction.check.mjs . Actual browser/React and typecheck not run. A04/A05/A06/A07/A13 remain open; this is isolated algorithm evidence, not completion of those gates. W3 integrated React UI, DOM pointer capture/RAF/scroll, virtual focus, TanStack Query adapter, accessible forms/dialogs, mobile view, resource/sync navigation, live announcements, API-connected journey and profile still pending. Use typed declaration with TypeScript integration; validate type compatibility against reviewed W0. Do not merge until independently reviewed.
Follow-up self-review: the visual projection must not be reused as the source of availability. Added an explicit occupancy projection retaining original authoritative intervals and provisional targets until receipt confirmation. Three additional named checks executed using the identical function definitions in the orchestration V8 isolate; not API/browser acceptance:
- PASS pending/unknown moves preserve both authoritative and provisional occupancy
- PASS committed move/cancel updates occupancy until authoritative snapshot catches up
- PASS later snapshot wins and unknown cancellation remains occupied
