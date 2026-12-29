/** Ordered, append-only schema migrations. Never edit one that has shipped; add a new one. */
export const migrations: { id: number; name: string; sql: string }[] = [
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
];
