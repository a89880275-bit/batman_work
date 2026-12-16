-- Opt-in external read-only access; existing accounts and data are retained.
ALTER TABLE departments ADD COLUMN external_view_allowed boolean NOT NULL DEFAULT false,
 ADD COLUMN external_login_user_id uuid REFERENCES users(id),
 ADD CONSTRAINT department_external_account_required CHECK(NOT external_view_allowed OR external_login_user_id IS NOT NULL);
CREATE UNIQUE INDEX department_external_login_user_unique ON departments(external_login_user_id) WHERE external_login_user_id IS NOT NULL;
