-- One row per (installation, reporting period). Deliberately NO column for an
-- IP address, a user agent or any request header: the Worker never reads them.
CREATE TABLE reports (
  installation_id TEXT NOT NULL,
  period_start    TEXT NOT NULL, -- ISO 8601 UTC, normalised with toISOString()
  received_at     TEXT NOT NULL,
  schema_version  INTEGER NOT NULL,
  level           TEXT NOT NULL,
  version         TEXT NOT NULL,
  deployment      TEXT NOT NULL,
  payload         TEXT NOT NULL, -- the validated report as JSON
  PRIMARY KEY (installation_id, period_start)
);

-- Window queries for the stats (period_start) and retention (received_at).
CREATE INDEX reports_period_start_idx ON reports (period_start);
CREATE INDEX reports_received_at_idx ON reports (received_at);

-- Daily aggregate snapshots written by the cron.
CREATE TABLE daily_stats (
  day    TEXT NOT NULL, -- YYYY-MM-DD (UTC)
  metric TEXT NOT NULL,
  key    TEXT NOT NULL,
  value  INTEGER NOT NULL,
  PRIMARY KEY (day, metric, key)
);

-- Accepted reports per installation per UTC day, for the 429 decision. An
-- atomic counter, so re-sending the same period cannot bypass the limit.
CREATE TABLE rate_limits (
  installation_id TEXT NOT NULL,
  day             TEXT NOT NULL,
  count           INTEGER NOT NULL,
  PRIMARY KEY (installation_id, day)
);
