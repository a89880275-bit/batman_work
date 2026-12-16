-- Additive HELP-only storage. No existing authentication token or session changes.
CREATE TABLE help_contexts (
 key_hash char(64) PRIMARY KEY, context jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
 consumed_at timestamptz, CHECK(expires_at>created_at)
);
CREATE INDEX help_contexts_expiry ON help_contexts(expires_at);
CREATE TABLE help_forms (
 form_hash char(64) PRIMARY KEY, context jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
 CHECK(expires_at>created_at)
);
CREATE INDEX help_forms_expiry ON help_forms(expires_at);
CREATE TABLE help_commands (
 form_hash char(64) NOT NULL REFERENCES help_forms(form_hash),
 command_id uuid NOT NULL, payload_hash char(64) NOT NULL, response jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(form_hash,command_id)
);
CREATE TABLE help_selfcare (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), form_hash char(64) NOT NULL REFERENCES help_forms(form_hash),
 equipment_type_id uuid NOT NULL REFERENCES equipment_types(id),
 guide_id uuid REFERENCES selfcare_guides(id), guide_version integer, guide_snapshot jsonb,
 result text NOT NULL CHECK(result IN('RESOLVED','UNRESOLVED','SKIPPED','NO_GUIDE')),
 reason varchar(1000) NOT NULL DEFAULT '', checked_at timestamptz NOT NULL DEFAULT now(),
 repair_id uuid UNIQUE REFERENCES repair_requests(id)
);
CREATE TABLE help_record_actors (
 department_id uuid PRIMARY KEY REFERENCES departments(id),
 user_id uuid NOT NULL UNIQUE REFERENCES users(id)
);
CREATE TABLE help_unknown_departments (
 code varchar(48) PRIMARY KEY, first_seen_at timestamptz NOT NULL DEFAULT now(),
 last_seen_at timestamptz NOT NULL DEFAULT now(), occurrences integer NOT NULL DEFAULT 1
);
ALTER TABLE repair_requests ADD COLUMN requester_extension varchar(20) NOT NULL DEFAULT '';
