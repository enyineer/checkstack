# @checkstack/usage-ingest

The Cloudflare Worker + D1 database behind `https://usage.checkstack.dev`. It
receives the opt-in, anonymous usage reports that Checkstack instances send once
a day and publishes aggregate statistics. Private package: it is deployed, never
published to npm.

| Route | Behavior |
|-------|----------|
| `POST /v1/report` | JSON only, at most 256 KB, validated with the shared schema of the report's declared `schemaVersion` (every released version stays accepted, see "Schema versions"). An unknown or future `schemaVersion` gives 400, more than 2 reports per installation per UTC day gives 429, success is `202 {"ok":true}`. Upserts by `(installation_id, period_start)`. |
| `GET /v1/stats` | Public aggregates only (active installations in the last 30 days; breakdowns by version, deployment, level, plugin, size bucket; top features and pages). Every bucket with fewer than 5 installations is folded into `"other"`. `Cache-Control: public, max-age=3600`, CORS `*`. The computed response is also stored in the Workers Cache API (`caches.default`, one hour, keyed by URL), so repeated requests never rescan D1. |
| `GET /` | The same aggregates as a script-free HTML page with inline SVG charts, plus the active-installation trend from `daily_stats` (up to a year). |
| `GET /v1/metrics` | Private. Detailed, unfolded aggregates as Prometheus text for the maintainers' own Checkstack instance, behind `Authorization: Bearer <INSIGHTS_TOKEN>`. 404 when the secret is not set, 401 for a wrong token, never cached. Aggregates only: no installation id, no payload. Breakdowns cover installations active in the last 30 days; feature, page, navigation and error counts cover the last 7 days. |

Everything else is a 404. On `POST /v1/report` the Worker reads the `Content-Type`
header and nothing else; `Authorization` is read only on `GET /v1/metrics`, which
reporting instances never call. No IP address, user agent or other header is read
or stored, and there is no column for one. A daily cron (06:00 UTC, after instances send their report at 03:07 UTC) snapshots yesterday into `daily_stats`
and deletes raw reports older than 90 days. Either
step runs even when the other one fails. A test pins the cron to run after the send time. Cloudflare itself still sees
requests at its edge; enable no request logging on this Worker.

## Schema versions

The report schema is versioned (`SCHEMA_VERSION` in
`core/usage-reporting-common/src/report.ts`). A release that adds a category adds a
new `UsageReportSchemaV<N>` and registers it in `usageReportSchemas`; the Worker
validates each report with the schema of the version it declares and keeps accepting
every older version, because instances that have not upgraded keep sending them.
Aggregation reads stored reports of any accepted version. The release that adds
a schema version also deploys the Worker that accepts it (see "Deploy"), next to
the image build, so it is live before instances upgrade.

## Abuse and rate limiting

The per-installation limit (2 reports per UTC day) is keyed by the installation id
the report itself carries, so it stops accidental loops but NOT a client that sends
random ids. Two things keep such a client from harming the service:

- At most 1000 new installations are accepted per UTC day, over all senders
  (`MAX_NEW_INSTALLATIONS_PER_DAY`); the next one gets 429 and can report again the
  day after. Installations that reported before are not affected. Raise the number
  when real growth reaches it.
- The aggregations read the stored reports in pages of a fixed size and list a
  fixed number of keys, so their memory does not grow with the stored data.

A determined sender can still inflate the active-installation count.

A Cloudflare rate-limiting rule in front of the Worker blocks floods per IP
address: more than 10 `POST /v1/report` requests in 10 seconds from one address
are blocked for 10 seconds (the limits the Free plan allows). The rule is code,
in `edge/rate-limits.ts`; the deploy workflow applies it with
`edge/apply-rate-limits.ts` after `wrangler deploy`. Change the file and release,
never the dashboard: the next deploy puts the values from the file back. The
script only touches rules whose description starts with `[usage-ingest] `; other
rate-limiting rules in the zone are kept. Preview a change without writing it:

```bash
CLOUDFLARE_API_TOKEN=... bun core/usage-ingest/edge/apply-rate-limits.ts --check
```

The Worker itself never reads or stores the client IP.

## One-time setup

1. Create the database and note the `database_id` it prints:
   ```bash
   cd core/usage-ingest
   bunx wrangler login
   bunx wrangler d1 create checkstack-usage
   ```
2. Paste the id into `wrangler.toml` (`database_id`, currently a placeholder) and commit it.
3. Apply the migrations once by hand to check the setup:
   ```bash
   bunx wrangler d1 migrations apply checkstack-usage --remote
   ```
4. The `routes` entry makes `usage.checkstack.dev` a Workers custom domain. The
   `checkstack.dev` zone must be on the same Cloudflare account; the first
   `wrangler deploy` creates the DNS record and certificate.
5. Create an API token (Cloudflare dashboard, My Profile, API Tokens) scoped to
   exactly: Account / Workers Scripts / Edit, Account / D1 / Edit, and on the
   `checkstack.dev` zone Zone / Workers Routes / Edit and Zone / WAF / Edit (for
   the rate-limiting rules). Add DNS edit on that zone
   only if the first custom-domain deploy reports a missing DNS permission.
6. In GitHub, create the environment `usage-ingest` (Settings, Environments)
   and add the secrets `CLOUDFLARE_API_TOKEN` (the token) and
   `CLOUDFLARE_ACCOUNT_ID` (the account id) to it, so only the deploy job can
   read them. Repository secrets of the same names also work. Add protection
   rules to the environment if wanted.

## Read the data

Three ways, from least to most detail:

- **Public aggregates:** `https://usage.checkstack.dev/` (HTML) and
  `https://usage.checkstack.dev/v1/stats` (JSON). Buckets under 5 installations
  are folded into `other`, and the response is cached for an hour.
- **Cloudflare dashboard:** Storage & Databases, D1, `checkstack-usage`,
  Console. Runs any SQL below in the browser.
- **wrangler** (signed in with `bunx wrangler login`), from `core/usage-ingest`:

  ```bash
  bunx wrangler d1 execute checkstack-usage --remote --command "SELECT day, value AS installs FROM daily_stats WHERE metric = 'active_installations' ORDER BY day DESC LIMIT 90"
  ```

  Add `--json` for machine-readable output.

Raw reports are kept for 90 days; `daily_stats` keeps the daily aggregates for
good. Useful queries:

```sql
-- Active installations in the last 30 days, by version and deployment.
SELECT version, deployment, count(DISTINCT installation_id) AS installs
FROM reports WHERE period_start >= date('now', '-30 days')
GROUP BY version, deployment ORDER BY installs DESC;

-- Most used features (level "usage" and above), last 30 days.
SELECT f.key AS feature, count(DISTINCT r.installation_id) AS installs, sum(f.value) AS total
FROM reports r, json_each(r.payload, '$.usage.features') f
WHERE r.period_start >= date('now', '-30 days')
GROUP BY f.key ORDER BY installs DESC LIMIT 30;

-- Error fingerprints (level "errors"), last 7 days. locationHash is
-- sha256("file:function") of the top in-repo frame, 16 hex characters.
SELECT e.value ->> 'pluginId' AS plugin, e.value ->> 'errorClass' AS error,
       e.value ->> 'locationHash' AS location,
       sum(e.value ->> 'count') AS occurrences, count(DISTINCT r.installation_id) AS installs
FROM reports r, json_each(r.payload, '$.errors.fingerprints') e
WHERE r.period_start >= date('now', '-7 days')
GROUP BY plugin, error, location ORDER BY installs DESC, occurrences DESC LIMIT 30;

-- Daily trend of any snapshot metric (see aggregate.ts for the metric names).
SELECT day, key, value FROM daily_stats WHERE metric = 'active_installations' ORDER BY day DESC;
```

## Private insights

`GET /v1/metrics` feeds a private Checkstack instance through a Prometheus scrape
telemetry source. Set the token once; it is a Worker secret, never in the repo:

```bash
cd core/usage-ingest
TOKEN=$(openssl rand -hex 32); printf %s "$TOKEN" | pbcopy; printf %s "$TOKEN" | bunx wrangler secret put INSIGHTS_TOKEN; unset TOKEN
```

The token is now on the clipboard: store it as a Checkstack secret and reference
it as `${{ secrets.<NAME> }}` in the scrape source's bearer token. Rotate it the
same way (the Worker picks up a new secret without a redeploy).

## Local development

```bash
bunx wrangler d1 migrations apply checkstack-usage --local
bunx wrangler dev
curl -X POST localhost:8787/v1/report -H 'content-type: application/json' -d @report.json
curl localhost:8787/v1/stats
```

Run the tests with `bun test core/usage-ingest/` from the repository root. They
run the real migrations against an in-memory SQLite that stands in for D1.

## Deploy

`.github/workflows/deploy-usage-ingest.yml` deploys stable releases only:
`release.yml` calls it when changesets published a release. Release candidates
(`release-candidate.yml`, `v*-rc.*` tags) never deploy it, and neither does a
merge without a release. A manual dispatch redeploys the current `main` when
needed. The workflow tests, applies migrations with
`wrangler d1 migrations apply checkstack-usage --remote`, then runs
`wrangler deploy`, in the `usage-ingest` environment with the
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets. Migrations are
append-only, as for every database in this repository: add a new numbered file,
never edit an applied one.
