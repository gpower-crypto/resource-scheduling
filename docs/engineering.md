# Engineering architecture

The implemented system is a single-origin React/Fastify application and a separate DB-backed inbound calendar worker. The database is the final authority for exclusive resource bookings. This is intentionally a bounded application, not a general calendar service.

## Runtime and ownership

```mermaid
flowchart TB
  subgraph Browser
    T["Timeline: TanStack Virtual + pointer controller"]
    E["Editor / inspector / agenda"]
    Q["TanStack Query snapshots + isolated operation overlays"]
    T --> Q
    E --> Q
  end
  Q -->|"HTTP session + CSRF / If-Match / operation key"| A["Fastify routes + Better Auth"]
  A --> S["Workspace-scoped domain transactions"]
  S --> P[("PostgreSQL 16\nbooking · resource · receipt · audit · revision")]
  G["Google Calendar read-only event listing"] --> W["Separate worker: lease / stage / publish"]
  W --> P
  C["Shared Zod contracts + Temporal"] -. validates .-> S
  C -. validates .-> Q
```

Local Compose includes DB, one-shot migration, API/UI and worker. Static frontend and API are served on one origin by default, which simplifies session cookies and CSRF. The browser never connects to PostgreSQL. Better Auth manages sessions; server-side membership checks are separate from authentication.

## Booking invariants and consistency
Bookings are half-open UTC intervals [start,end); touching intervals are legal, overlap is not. The active-booking GiST exclusion constraint in `0001_core.sql` prevents overlapping time ranges for the same workspace/resource even if a concurrent direct write bypasses application availability checks. Composite tenant keys prevent cross-workspace resource references. Workspace writes acquire a short workspace row lock, then sorted resource locks for changes; this coarse serialization makes revisions and worker publication predictable at the cost of per-workspace write throughput. Reads use a repeatable-read transaction to return consistent bookings, busy blocks, sync states and revision. A higher-scale design could partition write ownership and revise the snapshot contract; no need for distributed locks here.

```mermaid
sequenceDiagram
  participant U as Browser A
  participant V as Browser B
  participant API as Fastify
  participant DB as PostgreSQL
  U->>API: POST booking + operation key
  V->>API: POST overlapping interval + different key
  API->>DB: Workspace lock, check interval, insert
  DB-->>API: Commit booking, receipt, revision
  API-->>U: 201 + authoritative booking
  API->>DB: Second locked transaction, detect conflict
  DB-->>API: Record rejected receipt
  API-->>V: 409 + conflict details
  Note over V: Retain proposal; refresh snapshot
```

Edits/cancel use an explicit version via If-Match; stale versions return 412 with the latest booking. A receipt is scoped to actor/workspace/key and bound to a hash of the method/path/body/version. Same request replays the same result; same key/different request is rejected. Booking, audit, revision and receipt commit together; expected domain failures roll back to a savepoint and record a rejected receipt. Unknown transport outcome can be resolved by receipt lookup or identical replay.

## Frontend engineering
`main.tsx` composes the workspace and invokes the small interaction core. TanStack Query holds the authoritative snapshot; per-booking overlays store proposals separately. The projection protects original and provisional occupancy while an outcome is unknown; acknowledgement persists until a sufficiently new snapshot, rejection discards only the rejected overlay, and lower revisions cannot replace newer snapshots. In-flight recovery metadata is scoped by actor/workspace in session storage and cleared on access invalidation/sign-out. It is not an offline mutation queue. Fifteen-second polling plus mutation invalidation keeps snapshots current.

Timeline rows and time cells use TanStack Virtual; a focused cell is pinned so keyboard navigation can retain an element outside overscan. Axis ticks represent elapsed instants, not assumed 24-hour wall days. Geometry functions handle clipping, snapping, move duration, resize clamp and next-free search. Pointer events capture only after a movement threshold; RAF previews and edge scrolling avoid network calls during dragging. Form editing is the non-drag alternative. Accessibility semantics are separated from visual booking controls; axe and real keyboard/pointer tests verify the implemented surfaces, not complete screen-reader certification.

## Time zones
Canonical UTC instants, IANA zone and explicit local offset for a repeated wall time. Temporal rejects gaps (spring forward) and demands an occurrence for ambiguous times (fall back); local midnight to next midnight can represent 23 or 25 elapsed hours. Moving preserves elapsed duration; manual dates allow overnight bookings. API validates independently of the grid.

## Calendar mirror and failure handling
```mermaid
flowchart TD
  L["Claim due mapping: lease + fence"] --> F["Read full / incremental pages"]
  F --> S["Stage normalized changes per run"]
  S -->|Terminal token| P["Lock workspace/resource; verify fence + config generation"]
  P --> M["Publish mirror + next token atomically"]
  P -->|Lease lost| X["Discard / abandon stage; do not publish"]
  F -->|410| R["Invalidate token + mirror; block writes; full rebuild"]
  F -->|429 / transient| B["Backoff; retain safe prior snapshot until stale"]
  F -->|Authorization / unsupported| U["Block mapped availability"]
```
Google list requests keep parameters stable across pages; cancellations with only ID remove matching events; transparent events do not block; unsupported recurrence fails closed. A full rebuild cannot publish partial pages. External busy blocks may collide with existing local reservations; preserve both rather than silently deleting local work. Mapped availability becomes unconfirmed after the freshness window. Unmapped resources stay local. External changes between polls are not globally serialized with Google. The production adapter pins the Google origin, uses read-only requests and decrypts a provisioned refresh token at runtime. Real OAuth configuration remains deferred.

## Data model (conceptual)
```mermaid
erDiagram
    WORKSPACE ||--o{ MEMBERSHIP : grants
    WORKSPACE ||--o{ RESOURCE : contains
    RESOURCE ||--o{ BOOKING : reserves
    WORKSPACE ||--o{ MUTATION_RECEIPT : records
    WORKSPACE ||--o{ AUDIT : records
    RESOURCE ||--o| CALENDAR_MAPPING : maps
    CALENDAR_MAPPING ||--o{ EXTERNAL_EVENT : imports
    CALENDAR_MAPPING ||--o{ SYNC_ATTEMPT : attempts
    SYNC_ATTEMPT ||--o{ SYNC_STAGE : stages
```

## Trade-offs and boundaries
- PostgreSQL instead of an application-only check or distributed lock: strong invariant, clear transactions, modest scale. Workspace-level lock sacrifices write concurrency; measured snapshot data is not a production load test.
- Polling instead of sockets: less infrastructure, explicit stale handling; cross-client refresh is not instantaneous.
- No local recurring bookings or capacity pools: exclusive physical-resource invariant remains clear.
- Native dialog/form alternative and virtualization: practical keyboard/scroll interaction, but manual screen reader and exhaustive device testing are incomplete.
- Node ESM JavaScript backend with shared TypeScript contracts, not a fully TypeScript backend. React is TypeScript. Some UI composition remains in a large main.tsx; future extraction is maintainability work, not a claim of modular perfection.
- No live OAuth or hosting provisioned. See [deployment plan](deployment.md), [original design decisions](architecture.md) and [actual evidence](../evidence/release-acceptance.md).
