# Future hosting configuration — not provisioned
Owner direction 2026-12-19: GCP, Vercel and Supabase. No deployment, credentials, paid plan or cloud resource creation authorized. This is a configuration plan; external validation is deferred.

## Recommended topology
Vercel static React/Vite UI -> same-origin /api/* proxy -> GCP Cloud Run Fastify service -> Supabase PostgreSQL. Separate Cloud Run worker pool (or equivalent always-running worker) uses the same database. The API image also serves dist-web, so first cloud smoke can use one origin on GCP before enabling Vercel. Do not use a Vercel serverless function as the perpetual calendar polling worker. No migration to Supabase Auth: Better Auth sessions and tenant checks remain application-owned.

## Configuration
GCP: build the existing Dockerfile for linux/amd64, push to authorized Artifact Registry only later. Service command node apps/api/src/server.mjs, HOST=0.0.0.0, Cloud Run injected PORT, HTTPS public APP_ORIGIN equal to the actual browser origin, AUTH_SECRET and DATABASE_URL from Secret Manager. Readiness /health/ready, liveness /health/live. Worker command node apps/worker/src/worker.mjs, no HTTP port; worker pool uses persistent execution and controlled instance count. No scale-to-zero assumption for polling. Run migrations as a separate one-shot job (node scripts/migrate-auth.mjs && node scripts/migrate.mjs), not concurrently at every instance startup. Same image digest and same secret across API instances. Budget/region/instance sizing and service identities require separate authorization. The current in-memory request rate limits are per process; verify trusted proxy IP handling and distributed/edge abuse controls before multi-instance public release.
Supabase: use direct Postgres connection when routable or session-mode pooler on port 5432 for IPv4; session affinity required by migration advisory locks. Do not use transaction-mode pooling for migration locks. Use verified TLS, certificate validation and secret storage; don't disable TLS verification. Confirm PostgreSQL version, btree_gist support, pg role privileges, migration checksums, and session/connection budget; prefer dedicated least-privilege runtime and migration roles, grant only needed tables/sequence permissions, keep application schema outside exposed Data API or revoke grants/disable Data API (verify actual platform settings). No browser DB URL or service role key. Backups/restores tested on staging before real data.
Vercel: repository root, install pnpm install --frozen-lockfile, build pnpm build:web, output dist-web, Node version supported by chosen plan (match tested Node 24 where available). Example routing (placeholder URL, not committed as active configuration):
```json
{"rewrites":[{"source":"/api/:path*","destination":"https://<CLOUD-RUN-API-HOST>/api/:path*"},{"source":"/((?!api/|assets/).*)","destination":"/index.html"}]}
```
Verify exact SPA rewrite syntax against deployed Vercel routing, static assets and deep links. Keep relative API paths; don't introduce cross-origin credentials or wildcard CORS. Confirm proxy passes Origin and Set-Cookie unchanged and uses public APP_ORIGIN for Better Auth and CSRF, secure cookies, no API caching, trusted forwarded IP handling, and no cross-tenant leak. Treat preview origins as isolated environment, not production trusted origins. Prefer GCP single-origin deployment if proxy security/session tests fail. Protect upstream direct access with supported ingress/auth architecture after choosing proxy pattern; do not assume Vercel proxy itself proves identity. Static hosting security headers equivalent to app CSP must be configured.
Google Calendar: read-only OAuth consent, encrypted refresh token and secret key provisioned by authorized admin only; live validation remains deferred. Worker fails closed with missing credentials. No actual OAuth client or account configuration.
 
## Acceptance before external launch
Separate approved credentials and spend, verify migrations and restore, TLS, direct/pooled connections, least privilege, secure cookies and CSRF, request rate limits, proxy/preview behavior, health/readiness, tenant isolation, worker restart and lease recovery. Deploy smoke on a fresh staging database with explicit test-only accounts; never run synthetic seed against production. Rollback via prior image/build and compatible schema. No cloud readiness claim based solely on local CI.
 
Official references checked 2026-12-19:
- https://docs.cloud.google.com/run/docs/container-contract
- https://docs.cloud.google.com/run/docs/deploy-worker-pools
- https://vercel.com/docs/frameworks/frontend/vite
- https://vercel.com/docs/routing/rewrites
- https://supabase.com/docs/guides/database/connecting-to-postgres
- https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits
