-- 4단계: 업무 원본과 알림 이벤트/사용자 상태를 분리합니다. 기존 자료를 삭제하거나 과거 신규이벤트를 재생성하지 않습니다.
CREATE TABLE notification_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, repair_id uuid NOT NULL REFERENCES repair_requests(id),
 event_type text NOT NULL CHECK(event_type IN ('NEW_WEB_REQUEST','UNACCEPTED_REMINDER','ASSIGNED','REASSIGNED','REQUEST_CANCELLED')),
 title varchar(150) NOT NULL, message varchar(300) NOT NULL, priority text NOT NULL CHECK(priority IN ('NORMAL','HIGH')),
 created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES users(id),
 deduplication_key varchar(180) NOT NULL UNIQUE, reminder_round integer,
 resolved_at timestamptz, is_test boolean NOT NULL,
 CHECK((event_type='UNACCEPTED_REMINDER' AND reminder_round BETWEEN 1 AND 10) OR (event_type<>'UNACCEPTED_REMINDER' AND reminder_round IS NULL))
);
CREATE TABLE notification_recipients (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, event_id bigint NOT NULL REFERENCES notification_events(id),
 user_id uuid NOT NULL REFERENCES users(id), read_at timestamptz, dismissed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(event_id,user_id)
);
CREATE TABLE notification_preferences (
 user_id uuid PRIMARY KEY REFERENCES users(id), sound_enabled boolean NOT NULL DEFAULT false,
 popup_enabled boolean NOT NULL DEFAULT true, browser_notification_enabled boolean NOT NULL DEFAULT false,
 sound_volume integer NOT NULL DEFAULT 50 CHECK(sound_volume BETWEEN 0 AND 100),
 version integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE notification_settings (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), new_request_enabled boolean NOT NULL DEFAULT true,
 poll_seconds integer NOT NULL DEFAULT 30 CHECK(poll_seconds BETWEEN 5 AND 300),
 reminder_enabled boolean NOT NULL DEFAULT true, first_reminder_minutes integer NOT NULL DEFAULT 5 CHECK(first_reminder_minutes BETWEEN 1 AND 1440),
 repeat_reminder_minutes integer NOT NULL DEFAULT 10 CHECK(repeat_reminder_minutes BETWEEN 1 AND 1440),
 max_reminders integer NOT NULL DEFAULT 3 CHECK(max_reminders BETWEEN 0 AND 10),
 recipient_roles text[] NOT NULL DEFAULT ARRAY['TECHNICIAN','ADMIN']::text[] CHECK(recipient_roles <@ ARRAY['TECHNICIAN','ADMIN']::text[] AND cardinality(recipient_roles)>0),
 recipient_user_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[], retention_days integer NOT NULL DEFAULT 90 CHECK(retention_days BETWEEN 7 AND 3650),
 after_hours_policy text NOT NULL DEFAULT 'UNCONFIRMED' CHECK(after_hours_policy IN ('UNCONFIRMED','INFORMATION_ONLY')),
 after_hours_note varchar(200) NOT NULL DEFAULT '업무시간·야간·휴일 대응정책 미확정. 긴급 장애는 내선 8750으로 문의하세요.',
 version integer NOT NULL DEFAULT 1, updated_by uuid REFERENCES users(id), updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO notification_settings(singleton) VALUES(true);
CREATE TABLE notification_presentations (
 event_id bigint NOT NULL, user_id uuid NOT NULL, browser_id uuid NOT NULL, displayed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(event_id,user_id,browser_id), FOREIGN KEY(event_id,user_id) REFERENCES notification_recipients(event_id,user_id)
);
CREATE TABLE notification_browser_leases (
 user_id uuid NOT NULL REFERENCES users(id), browser_id uuid NOT NULL, tab_id uuid NOT NULL,
 expires_at timestamptz NOT NULL, PRIMARY KEY(user_id,browser_id)
);
CREATE TABLE notification_rate_limits (
 user_id uuid PRIMARY KEY REFERENCES users(id), window_start timestamptz NOT NULL, requests integer NOT NULL CHECK(requests>0)
);
CREATE INDEX notification_events_repair ON notification_events(repair_id,event_type,id);
CREATE INDEX notification_events_active ON notification_events(id) WHERE resolved_at IS NULL;
CREATE INDEX notification_recipients_unread ON notification_recipients(user_id,event_id) WHERE read_at IS NULL AND dismissed_at IS NULL;
CREATE INDEX notification_recipients_user ON notification_recipients(user_id,event_id DESC);
CREATE TRIGGER notification_prefs_touch BEFORE UPDATE ON notification_preferences FOR EACH ROW EXECUTE FUNCTION touch_foundation_row();
CREATE TRIGGER notification_settings_touch BEFORE UPDATE ON notification_settings FOR EACH ROW EXECUTE FUNCTION touch_foundation_row();
DO $$ DECLARE tbl text; BEGIN
 FOREACH tbl IN ARRAY ARRAY['notification_events','notification_recipients','notification_preferences','notification_settings','notification_presentations'] LOOP
 EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION prevent_foundation_delete()',tbl);
 END LOOP;
END $$;
CREATE TRIGGER notification_presentation_immutable BEFORE UPDATE ON notification_presentations FOR EACH ROW EXECUTE FUNCTION prevent_audit_update();
