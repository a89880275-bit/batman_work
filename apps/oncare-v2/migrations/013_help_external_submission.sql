ALTER TABLE departments ADD COLUMN external_help_allowed boolean NOT NULL DEFAULT false;
ALTER TABLE repair_requests ADD COLUMN help_entry_channel text
  CHECK (help_entry_channel IN ('EMR_CONTEXT','DIRECT_WEB','MOBILE_WEB'));
