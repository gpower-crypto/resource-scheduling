# W2 independent provider-boundary candidate
Base 491f3697eaa575b5bcde2bc3a884665ca2eba828 (owner-approved design; no reviewed W0 merge). Scope: pure read-only Calendar events.list boundary with fixed origin, encoding, injected access-token/refresh and staging hooks, terminal cursor semantics, normalization and fail-closed freshness. No real Google requests or OAuth configuration. Tests used controlled in-memory response transport, not actual HTTP fixture server or DB. The same function definitions were executed in the connector orchestration V8 isolate and serialized into google.mjs. 11 named checks passed:
- PASS fixed request parameters and encoded calendar identity
- PASS full sync stages every page and returns only terminal token
- PASS incremental pages retain original sync token and apply id-only cancellation
- PASS same duplicate normalized identity is staged once
- PASS inconsistent duplicate and repeated token fail before publication
- PASS malformed or ambiguous page never produces terminal token
- PASS 410 invalidation, retryable error and interrupted page
- PASS 401 refresh only once; 403 access loss vs rate limit
- PASS timed canonicalization and metadata privacy
- PASS all-day exclusive end and unsupported recurrence fail closed
- PASS stale unsupported and unknown external data cannot authorize writes

Reproduce: node apps/worker/src/provider/google.check.mjs . No Node invocation or full worker integration claimed. Date-boundary function is injected; test fixture resolves Singapore only, real Temporal calendar-zone implementation must be integrated with W0. DB lease/fence, encrypted credentials, durable staging, atomic publication, token invalidation clearing mirror and blocking writes, retries and endpoint/UI integration remain outstanding. A09–A11 not passed. Provider response time precision normalized to milliseconds; canonical API conversion to whole seconds and consistency with SQL external intervals must be reviewed before integration. Validate empty-list item shape and API schema against official reference. No live verification/deployment. Independent review pending.
Follow-up: exported a conservative whole-second rounding helper for the eventual API projection of external occupancy. Four additional isolated cases passed in the orchestration V8 isolate; integration must apply the helper to original validated RFC3339 boundaries, not already-truncated milliseconds. Not yet integrated with normalization/persistence. The original provider boundary remains unreviewed and A09–A11 remain open.
