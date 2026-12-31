-- PortalChalu reports. `voter` is a salted daily hash of an anonymous
-- browser id — never a raw IP, phone number, or account id.
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  portal TEXT NOT NULL,
  fn TEXT NOT NULL,
  ok INTEGER NOT NULL,
  at INTEGER NOT NULL,
  voter TEXT
);
CREATE INDEX IF NOT EXISTS idx_reports_at ON reports (at);
CREATE INDEX IF NOT EXISTS idx_reports_voter ON reports (voter, at);

-- Upgrading a v0.1 database instead of creating fresh:
--   ALTER TABLE reports ADD COLUMN voter TEXT;
--   CREATE INDEX idx_reports_voter ON reports (voter, at);

-- Automatic site checks (cron, operator ছাড়া): latest result per portal.
CREATE TABLE IF NOT EXISTS auto_status (
  portal TEXT PRIMARY KEY, state TEXT NOT NULL, code INTEGER,
  ms INTEGER, at INTEGER NOT NULL, fails INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS auto_hourly (
  portal TEXT NOT NULL, hour INTEGER NOT NULL,
  total INTEGER NOT NULL DEFAULT 0, down INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (portal, hour)
);
