/** Ordered, append-only schema migrations. Never edit one that has shipped; add a new one. */
export const migrations: {
  id: number;
  name: string;
  sql: string;
  /** Rebuilds a table other tables point at: foreign keys are off while it runs and checked before it commits. */
  rebuild?: boolean;
}[] = [
  {
    id: 1,
    name: 'initial schema',
    sql: `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('manager','reviewer','second_reviewer','auditor')),
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE rule_sets (
  id TEXT NOT NULL,
  version TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (id, version)
);

CREATE TABLE tracks (
  id TEXT PRIMARY KEY,
  body TEXT NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  candidate_name TEXT NOT NULL,
  candidate_ref TEXT NOT NULL,
  category TEXT NOT NULL,
  kit TEXT NOT NULL,
  centre TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pass','fail','scoring','invalid')),
  state_note TEXT,
  first_score INTEGER,
  score INTEGER,
  rule_set_id TEXT NOT NULL,
  rule_set_version TEXT NOT NULL,
  track_id TEXT,
  observations TEXT,
  telemetry TEXT,
  FOREIGN KEY (rule_set_id, rule_set_version) REFERENCES rule_sets (id, version)
);
CREATE INDEX idx_sessions_started ON sessions (started_at DESC);

CREATE TABLE faults (
  session_id TEXT NOT NULL REFERENCES sessions (id),
  id INTEGER NOT NULL,
  rule_id TEXT NOT NULL,
  domain TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('minor','serious','critical')),
  points INTEGER NOT NULL CHECK (points >= 0),
  time_sec REAL NOT NULL,
  title TEXT NOT NULL,
  measurement TEXT NOT NULL,
  limit_text TEXT NOT NULL,
  source TEXT NOT NULL,
  confidence REAL NOT NULL,
  tip TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('confirmed','overturned_auto','overturned_override')),
  status_note TEXT,
  tolerance_cm REAL,
  measurements TEXT NOT NULL,
  PRIMARY KEY (session_id, id)
);

CREATE TABLE appeals (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions (id),
  fault_id INTEGER NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('review','challenged','escalated','upheld','rejected','approved')),
  reviewer_id TEXT NOT NULL REFERENCES users (id),
  second_reviewer_id TEXT REFERENCES users (id),
  override TEXT,
  candidate_statements TEXT NOT NULL,
  reanalysis TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (session_id, fault_id) REFERENCES faults (session_id, id)
);
CREATE INDEX idx_appeals_reviewer ON appeals (reviewer_id);
CREATE INDEX idx_appeals_second ON appeals (second_reviewer_id);

CREATE TABLE appeal_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  appeal_id TEXT NOT NULL REFERENCES appeals (id),
  at TEXT NOT NULL,
  text TEXT NOT NULL
);

CREATE TABLE oversight_snapshots (
  id TEXT PRIMARY KEY,
  body TEXT NOT NULL
);

CREATE TABLE audit_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor_id TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  detail TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE
);
-- The audit log is append-only at the database level as well as in the application.
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_events
BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_events
BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
`,
  },
  {
    id: 2,
    name: 'devices and ingest',
    sql: `
CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  kit TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active','revoked')),
  created_at TEXT NOT NULL,
  created_by TEXT REFERENCES users (id),
  last_seen_at TEXT
);
ALTER TABLE sessions ADD COLUMN device_id TEXT REFERENCES devices (id);
ALTER TABLE sessions ADD COLUMN client_ref TEXT;
ALTER TABLE sessions ADD COLUMN body_hash TEXT;
ALTER TABLE sessions ADD COLUMN received_at TEXT;
CREATE UNIQUE INDEX idx_sessions_client ON sessions (device_id, client_ref) WHERE client_ref IS NOT NULL;
CREATE TABLE session_segments (
  session_id TEXT NOT NULL REFERENCES sessions (id),
  idx INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  bytes INTEGER,
  received_at TEXT,
  PRIMARY KEY (session_id, idx)
);
`,
  },
  {
    id: 3,
    name: 'cameras and device health',
    sql: `
ALTER TABLE session_segments ADD COLUMN camera TEXT NOT NULL DEFAULT 'main';
CREATE TABLE device_health (
  device_id TEXT PRIMARY KEY REFERENCES devices (id),
  at TEXT NOT NULL,
  body TEXT NOT NULL
);
`,
  },
  {
    id: 4,
    name: 'candidate portal',
    sql: `
CREATE TABLE candidate_access (
  session_id TEXT PRIMARY KEY REFERENCES sessions (id),
  code_hash TEXT NOT NULL UNIQUE,
  issued_by TEXT NOT NULL REFERENCES users (id),
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  appeal_until TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_login_at TEXT
);
CREATE TABLE candidate_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL REFERENCES sessions (id),
  kind TEXT NOT NULL CHECK (kind IN ('withdraw_consent','delete_data','correct_details')),
  note TEXT NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  handled_by TEXT REFERENCES users (id),
  handled_at TEXT,
  handled_note TEXT
);
`,
  },
  {
    id: 5,
    name: 'independent assessments',
    rebuild: true,
    sql: `
CREATE TABLE users_new (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('manager','reviewer','second_reviewer','auditor','assessor')),
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
INSERT INTO users_new SELECT id, username, display_name, role, password_hash, created_at FROM users;
DROP TABLE users;
ALTER TABLE users_new RENAME TO users;

-- The scoreable rules become part of the versioned rule set.
UPDATE rule_sets SET body = json_set(body, '$.items', json('[{"ruleId":"SLOPE_ROLLBACK","title":"Rolled back on the slope start","domain":"control","severity":"minor","points":3,"limit":"limit 30 cm"},{"ruleId":"STALL","title":"Stalled the engine","domain":"control","severity":"minor","points":3,"limit":"no stall allowed"},{"ruleId":"YARD_SPEED","title":"Too fast on the straight","domain":"speed","severity":"minor","points":3,"limit":"yard limit 20 km/h"},{"ruleId":"HARSH_BRAKE","title":"Harsh braking","domain":"speed","severity":"minor","points":4,"limit":"limit 0.30 g"},{"ruleId":"BAY_CORRECTIONS","title":"Too many corrections in the bay","domain":"position","severity":"minor","points":4,"limit":"limit 3"},{"ruleId":"SCURVE_BOUNDARY","title":"Right rear wheel crossed the S-curve boundary","domain":"position","severity":"serious","points":10,"limit":"tolerance 0 cm"},{"ruleId":"KERB_DISTANCE","title":"Parked too far from the kerb","domain":"position","severity":"minor","points":2,"limit":"limit 40 cm"},{"ruleId":"MOVE_OFF_MIRROR","title":"Moved off without a mirror check","domain":"observe","severity":"serious","points":10,"limit":"check required"},{"ruleId":"SIGNAL_LATE","title":"Signalled too late before turning","domain":"rules","severity":"minor","points":2,"limit":"at least 3 s"}]'))
WHERE id = 'ET-PRACTICAL-B' AND version = '2027.1' AND json_extract(body, '$.items') IS NULL;

CREATE TABLE assessments (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions (id),
  assessor_id TEXT NOT NULL REFERENCES users (id),
  status TEXT NOT NULL CHECK (status IN ('draft','submitted','voided')),
  revision INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  assigned_by TEXT NOT NULL REFERENCES users (id),
  assigned_at TEXT NOT NULL,
  submitted_at TEXT,
  total INTEGER,
  passed INTEGER,
  voided_by TEXT REFERENCES users (id),
  voided_at TEXT,
  void_reason TEXT
);
CREATE UNIQUE INDEX idx_assessments_live ON assessments (session_id, assessor_id) WHERE status <> 'voided';
CREATE TABLE assessment_entries (
  assessment_id TEXT NOT NULL REFERENCES assessments (id),
  n INTEGER NOT NULL,
  rule_id TEXT NOT NULL,
  time_sec REAL NOT NULL,
  note TEXT NOT NULL,
  points INTEGER,
  domain TEXT,
  severity TEXT,
  PRIMARY KEY (assessment_id, n)
);
CREATE TRIGGER assessment_locked_update BEFORE UPDATE ON assessments WHEN OLD.status = 'submitted'
BEGIN SELECT RAISE(ABORT, 'submitted assessment is locked'); END;
CREATE TRIGGER assessment_locked_delete BEFORE DELETE ON assessments WHEN OLD.status = 'submitted'
BEGIN SELECT RAISE(ABORT, 'submitted assessment is locked'); END;
CREATE TRIGGER entry_locked_insert BEFORE INSERT ON assessment_entries
WHEN (SELECT status FROM assessments WHERE id = NEW.assessment_id) = 'submitted'
BEGIN SELECT RAISE(ABORT, 'submitted assessment is locked'); END;
CREATE TRIGGER entry_locked_update BEFORE UPDATE ON assessment_entries
WHEN (SELECT status FROM assessments WHERE id = OLD.assessment_id) = 'submitted'
BEGIN SELECT RAISE(ABORT, 'submitted assessment is locked'); END;
CREATE TRIGGER entry_locked_delete BEFORE DELETE ON assessment_entries
WHEN (SELECT status FROM assessments WHERE id = OLD.assessment_id) = 'submitted'
BEGIN SELECT RAISE(ABORT, 'submitted assessment is locked'); END;
`,
  },
  {
    id: 6,
    name: 'revoked sign-in tokens',
    sql: `
CREATE TABLE revoked_tokens (
  token_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
`,
  },
];
