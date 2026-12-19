-- Resource Scheduling v1, contract owner only.
-- Auth-library-owned tables deferred to 0002 once the selected supported
-- Better Auth version's generated schema can be verified. This migration
-- provides domain identity references without inventing a session schema.
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE workspace (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  default_zone text NOT NULL CHECK (length(default_zone) BETWEEN 1 AND 128),
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0)
);
-- Subject IDs are opaque strings from the auth library, not emails.
-- Add verified FK to auth user table in 0002 (same ownership).
CREATE TABLE membership (
  workspace_id uuid NOT NULL REFERENCES workspace(id),
  user_id text NOT NULL CHECK (length(user_id) BETWEEN 1 AND 128),
  role text NOT NULL CHECK (role IN ('ADMIN','SCHEDULER','VIEWER')),
  PRIMARY KEY (workspace_id,user_id)
);
CREATE TABLE resource (
  workspace_id uuid NOT NULL REFERENCES workspace(id),
  id uuid NOT NULL,
  group_name text NOT NULL CHECK (length(trim(group_name)) BETWEEN 1 AND 120),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  zone text NOT NULL CHECK (length(zone) BETWEEN 1 AND 128),
  archived_at timestamptz,
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  PRIMARY KEY (workspace_id,id)
);
CREATE TABLE booking (
  workspace_id uuid NOT NULL,
  id uuid NOT NULL,
  resource_id uuid NOT NULL,
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 120),
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  entry_zone text NOT NULL CHECK (length(entry_zone) BETWEEN 1 AND 128),
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  state text NOT NULL DEFAULT 'ACTIVE' CHECK (state IN ('ACTIVE','CANCELLED')),
  created_by text NOT NULL,
  updated_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,id),
  FOREIGN KEY(workspace_id,resource_id) REFERENCES resource(workspace_id,id),
  FOREIGN KEY(workspace_id,created_by) REFERENCES membership(workspace_id,user_id),
  FOREIGN KEY(workspace_id,updated_by) REFERENCES membership(workspace_id,user_id),
  CONSTRAINT booking_duration CHECK (
    isfinite(start_at) AND isfinite(end_at)
    AND end_at - start_at BETWEEN interval '15 minutes' AND interval '168 hours'
  ),
  CONSTRAINT booking_minute_precision CHECK (
    extract(epoch FROM start_at)::numeric % 60 = 0
    AND extract(epoch FROM end_at)::numeric % 60 = 0
  ),
  CONSTRAINT exclusive_active_booking EXCLUDE USING gist (
    workspace_id WITH =, resource_id WITH =,
    tstzrange(start_at,end_at,'[)') WITH &&
  ) WHERE (state = 'ACTIVE')
);
CREATE INDEX booking_window_idx ON booking(workspace_id,resource_id,start_at,end_at)
  WHERE state = 'ACTIVE';
CREATE TABLE mutation_receipt (
  workspace_id uuid NOT NULL,
  actor_id text NOT NULL,
  key uuid NOT NULL,
  request_hash text NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  status integer NOT NULL CHECK (status BETWEEN 200 AND 499),
  body jsonb NOT NULL CHECK (jsonb_typeof(body) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,actor_id,key),
  FOREIGN KEY(workspace_id,actor_id) REFERENCES membership(workspace_id,user_id)
);
CREATE TABLE audit (
  workspace_id uuid NOT NULL REFERENCES workspace(id),
  id uuid NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('USER','SYSTEM')),
  actor_id text NOT NULL,
  entity_id uuid NOT NULL,
  operation_id uuid,
  kind text NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  before_state jsonb,
  after_state jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,id)
);
CREATE INDEX audit_history_idx ON audit(workspace_id,entity_id,occurred_at DESC,id DESC);
-- Encrypted provider credentials remain server-side, provisioned separately.
CREATE TABLE calendar_connection (
  workspace_id uuid NOT NULL REFERENCES workspace(id),
  id uuid NOT NULL,
  encrypted_refresh_token bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,id)
);
CREATE TABLE calendar_mapping (
  workspace_id uuid NOT NULL,
  id uuid NOT NULL,
  resource_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  calendar_id text NOT NULL CHECK (length(calendar_id) BETWEEN 1 AND 1024),
  calendar_zone text NOT NULL CHECK (length(calendar_zone) BETWEEN 1 AND 128),
  config_generation bigint NOT NULL DEFAULT 1 CHECK (config_generation > 0),
  state text NOT NULL DEFAULT 'RESYNC_REQUIRED' CHECK (state IN
    ('RESYNC_REQUIRED','READY','RETRYING','AUTH_REQUIRED','UNSUPPORTED','FAILED')),
  sync_token text,
  last_success_at timestamptz,
  last_attempt_at timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  fence bigint NOT NULL DEFAULT 0 CHECK (fence >= 0),
  failure_count integer NOT NULL DEFAULT 0 CHECK (failure_count >= 0),
  blocking_reason text,
  PRIMARY KEY(workspace_id,id),
  UNIQUE(workspace_id,resource_id),
  UNIQUE(workspace_id,calendar_id),
  FOREIGN KEY(workspace_id,resource_id) REFERENCES resource(workspace_id,id),
  FOREIGN KEY(workspace_id,connection_id) REFERENCES calendar_connection(workspace_id,id),
  CHECK (state NOT IN ('RESYNC_REQUIRED','AUTH_REQUIRED') OR sync_token IS NULL)
);
CREATE INDEX calendar_due_idx ON calendar_mapping(next_attempt_at,lease_until);
CREATE TABLE external_event (
  workspace_id uuid NOT NULL,
  mapping_id uuid NOT NULL,
  provider_event_id text NOT NULL CHECK (length(provider_event_id) BETWEEN 1 AND 1024),
  id uuid NOT NULL,
  etag text,
  kind text NOT NULL CHECK (kind IN ('TIMED','ALL_DAY','UNSUPPORTED')),
  start_at timestamptz,
  end_at timestamptz,
  blocking boolean NOT NULL,
  unsupported_reason text,
  source_updated timestamptz,
  snapshot_generation bigint NOT NULL CHECK (snapshot_generation >= 0),
  PRIMARY KEY(workspace_id,mapping_id,provider_event_id),
  UNIQUE(workspace_id,id),
  FOREIGN KEY(workspace_id,mapping_id) REFERENCES calendar_mapping(workspace_id,id) ON DELETE CASCADE,
  CHECK ((kind = 'UNSUPPORTED' AND unsupported_reason IS NOT NULL AND blocking)
    OR (kind <> 'UNSUPPORTED' AND start_at IS NOT NULL AND end_at IS NOT NULL
      AND isfinite(start_at) AND isfinite(end_at) AND end_at > start_at AND unsupported_reason IS NULL))
);
CREATE INDEX external_window_idx ON external_event(workspace_id,mapping_id,start_at,end_at)
  WHERE blocking;
CREATE TABLE sync_attempt (
  workspace_id uuid NOT NULL,
  mapping_id uuid NOT NULL,
  run_id uuid NOT NULL,
  fence bigint NOT NULL,
  config_generation bigint NOT NULL,
  mode text NOT NULL CHECK(mode IN ('FULL','INCREMENTAL')),
  status text NOT NULL CHECK(status IN ('RUNNING','PUBLISHED','FAILED','ABANDONED')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  error_class text,
  page_count integer NOT NULL DEFAULT 0 CHECK(page_count BETWEEN 0 AND 100),
  PRIMARY KEY(workspace_id,mapping_id,run_id),
  FOREIGN KEY(workspace_id,mapping_id) REFERENCES calendar_mapping(workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE sync_stage (
  workspace_id uuid NOT NULL,
  mapping_id uuid NOT NULL,
  run_id uuid NOT NULL,
  provider_event_id text NOT NULL,
  payload jsonb NOT NULL CHECK(jsonb_typeof(payload) = 'object'),
  PRIMARY KEY(workspace_id,mapping_id,run_id,provider_event_id),
  FOREIGN KEY(workspace_id,mapping_id,run_id)
    REFERENCES sync_attempt(workspace_id,mapping_id,run_id) ON DELETE CASCADE
);
CREATE VIEW external_collision AS
SELECT b.workspace_id,b.id AS booking_id,e.id AS external_block_id,b.resource_id
FROM booking b
JOIN calendar_mapping m ON m.workspace_id=b.workspace_id AND m.resource_id=b.resource_id
JOIN external_event e ON e.workspace_id=m.workspace_id AND e.mapping_id=m.id
WHERE b.state='ACTIVE' AND e.blocking AND e.kind <> 'UNSUPPORTED'
  AND b.start_at < e.end_at AND e.start_at < b.end_at;
