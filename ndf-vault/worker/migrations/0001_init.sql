CREATE TABLE IF NOT EXISTS people (
  id TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  role TEXT NOT NULL,
  lang TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT,
  seen_before_at TEXT,
  blocked INTEGER NOT NULL,
  note TEXT NOT NULL,
  terms_version TEXT NOT NULL,
  terms_at TEXT,
  nda_version TEXT NOT NULL,
  nda_at TEXT,
  PRIMARY KEY (id),
  UNIQUE (email)
);
CREATE TABLE IF NOT EXISTS applications (
  id TEXT NOT NULL,
  reference TEXT NOT NULL,
  email TEXT NOT NULL,
  person_id TEXT,
  name TEXT NOT NULL,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  message TEXT NOT NULL,
  referral TEXT NOT NULL,
  invitation TEXT NOT NULL,
  answers TEXT NOT NULL,
  lang TEXT NOT NULL,
  status TEXT NOT NULL,
  priority INTEGER NOT NULL,
  rules_priority INTEGER NOT NULL,
  priority_source TEXT NOT NULL,
  score TEXT NOT NULL,
  flags TEXT NOT NULL,
  assessment TEXT,
  thread TEXT NOT NULL,
  created_at TEXT NOT NULL,
  verified_at TEXT,
  decided_at TEXT,
  decision TEXT,
  note TEXT NOT NULL,
  license_id TEXT,
  country TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  device TEXT NOT NULL,
  PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS applications_status_priority ON applications (status, priority);
CREATE INDEX IF NOT EXISTS applications_email ON applications (email);
CREATE TABLE IF NOT EXISTS license_types (
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  level INTEGER NOT NULL,
  folders TEXT NOT NULL,
  protection TEXT NOT NULL,
  allow_download INTEGER NOT NULL,
  max_devices INTEGER NOT NULL,
  require_terms INTEGER NOT NULL,
  require_nda INTEGER NOT NULL,
  idle_minutes INTEGER NOT NULL,
  duration_days INTEGER,
  starts TEXT NOT NULL,
  activate_within_days INTEGER,
  archived INTEGER NOT NULL,
  sort INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS licenses (
  id TEXT NOT NULL,
  number TEXT NOT NULL,
  type_id TEXT,
  type_name TEXT NOT NULL,
  person_id TEXT,
  email TEXT,
  holder_name TEXT NOT NULL,
  holder_company TEXT NOT NULL,
  key_hash TEXT,
  key_hint TEXT,
  level INTEGER NOT NULL,
  folders TEXT NOT NULL,
  protection TEXT NOT NULL,
  allow_download INTEGER NOT NULL,
  max_devices INTEGER NOT NULL,
  require_terms INTEGER NOT NULL,
  require_nda INTEGER NOT NULL,
  idle_minutes INTEGER NOT NULL,
  status TEXT NOT NULL,
  starts TEXT NOT NULL,
  duration_days INTEGER,
  issued_at TEXT NOT NULL,
  activate_by TEXT,
  activated_at TEXT,
  expires_at TEXT,
  suspended_at TEXT,
  revoked_at TEXT,
  reason TEXT NOT NULL,
  application_id TEXT,
  note TEXT NOT NULL,
  reminded TEXT NOT NULL,
  last_seen_at TEXT,
  PRIMARY KEY (id),
  UNIQUE (number),
  UNIQUE (key_hash)
);
CREATE INDEX IF NOT EXISTS licenses_email ON licenses (email);
CREATE INDEX IF NOT EXISTS licenses_person_id ON licenses (person_id);
CREATE INDEX IF NOT EXISTS licenses_status_expires_at ON licenses (status, expires_at);
CREATE TABLE IF NOT EXISTS challenges (
  id TEXT NOT NULL,
  purpose TEXT NOT NULL,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  payload TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  lang TEXT NOT NULL,
  PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS challenges_expires_at ON challenges (expires_at);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  role TEXT NOT NULL,
  license_id TEXT,
  stage TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  idle_minutes INTEGER NOT NULL,
  revoked_at TEXT,
  ip_hash TEXT NOT NULL,
  country TEXT NOT NULL,
  device TEXT NOT NULL,
  PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS sessions_person_id ON sessions (person_id);
CREATE INDEX IF NOT EXISTS sessions_license_id ON sessions (license_id);
CREATE INDEX IF NOT EXISTS sessions_expires_at ON sessions (expires_at);
CREATE TABLE IF NOT EXISTS events (
  seq INTEGER NOT NULL,
  at TEXT NOT NULL,
  actor_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  target TEXT NOT NULL,
  detail TEXT NOT NULL,
  severity TEXT NOT NULL,
  country TEXT NOT NULL,
  device TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  prev TEXT NOT NULL,
  mac TEXT NOT NULL,
  PRIMARY KEY (seq)
);
CREATE INDEX IF NOT EXISTS events_action_seq ON events (action, seq);
CREATE INDEX IF NOT EXISTS events_actor_id_seq ON events (actor_id, seq);
CREATE INDEX IF NOT EXISTS events_target_id_seq ON events (target_id, seq);
CREATE INDEX IF NOT EXISTS events_at ON events (at);
CREATE TABLE IF NOT EXISTS mail (
  id TEXT NOT NULL,
  at TEXT NOT NULL,
  to_email TEXT NOT NULL,
  kind TEXT NOT NULL,
  lang TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT NOT NULL,
  PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS mail_at ON mail (at);
CREATE TABLE IF NOT EXISTS folders (
  id TEXT NOT NULL,
  parent_id TEXT,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  idx TEXT NOT NULL,
  sort INTEGER NOT NULL,
  PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS documents (
  id TEXT NOT NULL,
  folder_id TEXT NOT NULL,
  name TEXT NOT NULL,
  ext TEXT NOT NULL,
  kind TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  pages INTEGER NOT NULL,
  level INTEGER NOT NULL,
  protection TEXT NOT NULL,
  published_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  stored INTEGER NOT NULL,
  opens INTEGER NOT NULL,
  last_opened_at TEXT,
  PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS documents_folder_id ON documents (folder_id);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  document_id TEXT,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL,
  answer TEXT NOT NULL,
  answered_at TEXT,
  PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS messages_status_created_at ON messages (status, created_at);
CREATE INDEX IF NOT EXISTS messages_person_id ON messages (person_id);
CREATE TABLE IF NOT EXISTS owner_auth (
  person_id TEXT NOT NULL,
  secret TEXT NOT NULL,
  enabled_at TEXT,
  last_counter INTEGER NOT NULL,
  recovery TEXT NOT NULL,
  PRIMARY KEY (person_id)
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (key)
);
CREATE TABLE IF NOT EXISTS counters (
  key TEXT NOT NULL,
  window INTEGER NOT NULL,
  count INTEGER NOT NULL,
  until INTEGER NOT NULL,
  PRIMARY KEY (key, window)
);
CREATE INDEX IF NOT EXISTS counters_until ON counters (until);
