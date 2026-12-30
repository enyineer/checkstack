---
title: "Usage reports"
description: "What opt-in anonymous usage reporting sends to the Checkstack maintainers, what it never sends, how often, and how to change or disable it."
---

Usage reporting is an opt-in feature that sends anonymous product usage data to the Checkstack maintainers once a day, so they can see which features matter and where the product breaks. Nothing is sent until a platform administrator chooses a level. It is anonymous, it is never sold or shared, and no feature depends on it.

> [!NOTE]
> Usage reporting is not the OpenTelemetry telemetry feature (telemetry sources and streams), and it is not the [search statistics](/checkstack/user-guide/reference/findability-telemetry/), which never leave your server.

## The promise

- **Opt-in.** The default is off. Nothing is collected or sent until an administrator picks `basic`, `usage` or `errors`. No feature is gated on the choice.
- **Anonymous.** Your instance is identified by a random installation id (a UUID v4 generated once and stored in the database). It is not derived from your hostname, domain, license, users or IP address.
- **Ranges, not numbers.** Counts of systems, health checks, users and teams are sent as size ranges, never exactly.
- **Never sold or shared.** Reports are stored in the maintainers' own Cloudflare account, and only combined statistics are published.
- **Visible.** You can preview the exact next report and see the last one that was sent. The About page shows the current level.

## Levels

The levels are cumulative. Each one includes everything the previous one sends. You pick one level; the levels it includes show a muted check and "Included in" the chosen level, so the cards read as one choice, not as separate checkboxes.

| Level | What it adds |
|-------|--------------|
| `off` | Nothing is collected and nothing is sent. |
| `basic` | The installation id, the Checkstack version, how it is deployed, the runtime, the cache and queue backends, the built-in plugins in use, and size ranges. |
| `usage` | `basic`, plus counters for which features are used and which pages are visited (by page id only). |
| `errors` | `usage`, plus error fingerprints: the error class, the plugin and a hash of the code location. |

## Every field that is sent

A report is one JSON document. The shape is defined by `UsageReportSchema` in `@checkstack/usage-reporting-common`, and the Worker that receives it rejects anything that does not match. Fields marked `usage` or `errors` appear only at that level or above.

| Field | Level | Type | Example |
|-------|-------|------|---------|
| `schemaVersion` | basic | number | `1` |
| `installationId` | basic | UUID | `3f2b8c1e-5a47-4c0e-9d1b-7e6a2f4c8b90` |
| `level` | basic | `basic`, `usage` or `errors` | `usage` |
| `periodStart`, `periodEnd` | basic | ISO timestamps for the UTC day covered | `2026-12-08T00:00:00.000Z` |
| `basic.version` | basic | version number | `1.0.0` |
| `basic.deployment` | basic | `docker`, `kubernetes` or `other` | `docker` |
| `basic.runtime.bun` | basic | version number, or `unknown` | `1.3.4` |
| `basic.runtime.os` | basic | one of a fixed list of operating systems, or `unknown` | `linux` |
| `basic.runtime.arch` | basic | one of a fixed list of CPU architectures, or `unknown` | `arm64` |
| `basic.infrastructure` | basic | map of backend kind to backend id | `{ "queue": "bullmq", "cache": "redis" }` |
| `basic.plugins.firstParty` | basic | list of built-in plugin package names | `["@checkstack/catalog-backend", ...]` |
| `basic.plugins.thirdPartyCount` | basic | number | `2` |
| `basic.sizes` | basic | map of `<pluginId>.<noun>` to size range | `{ "catalog.systems": "11-50" }` |
| `usage.features` | usage | map of counter key to count | `{ "incident.incidents_opened": 3 }` |
| `usage.ia.routeViews` | usage | map of page id to view count (the Home page is `home`) | `{ "catalog.systems": 41, "home": 12 }` |
| `usage.ia.navSource` | usage | counts for `sidebar`, `commandPalette`, `breadcrumb`, `link`, `other` | `{ "sidebar": 30, "link": 12, ... }` |
| `usage.ia.legacyRedirects` | usage | number of old URLs that were redirected | `4` |
| `usage.ia.notFound` | usage | number of "not found" pages shown | `1` |
| `usage.dropped` | usage | optional: how many counter or error keys were dropped because of the per-day key limit or a full buffer (omitted when none) | `5` |
| `errors.fingerprints[].kind` | errors | `backend` or `frontend` | `frontend` |
| `errors.fingerprints[].errorClass` | errors | a built-in error class name, otherwise `Error` | `TypeError` |
| `errors.fingerprints[].locationHash` | errors | 16 hex characters | `9f86d081884c7d65` |
| `errors.fingerprints[].pluginId` | errors | built-in plugin id, or `unknown` | `catalog` |
| `errors.fingerprints[].count` | errors | number | `7` |

Details that are easy to miss:

- **Size ranges** are `0`, `1-10`, `11-50`, `51-200`, `201-1000` and `1001+`. The built-in plugins currently report `catalog.systems`, `healthcheck.health_checks`, `auth.users`, `auth.teams`, `dashboards.dashboards` and `statuspage.status_pages`.
- **Cluster size is not reported.** The platform has no live node registry, so reports carry no node count.
- **Queue and cache backends.** Only the built-in ones are named (`bullmq`, `memory`, `redis`). Any other backend is reported as `other`.
- **Plugins.** Only built-in plugins are listed by name. Third-party plugins are a count, because their names could identify an organization. Nothing that names a third-party plugin is ever sent: its counters, pages, health check strategies and AI tools are dropped, or reported as `other` or `third_party`, and its errors are reported as plugin `unknown` with the class `Error`.
- **Feature counters** use ids from closed lists, never text a user typed. The built-in ones are `incident.incidents_opened`, `automation.runs_started`, `ai.tool_calls.<tool name>` and `healthcheck.configurations_by_strategy.<strategy id>`. The last one is a point-in-time count of health checks per strategy, read when the report is built.
- **Page ids** look like `catalog.systems`. They identify a page, never a URL, a parameter or an entity.
- **Navigation source** is where a page view came from. Going back or forward counts as `other`.
- **Limits.** A report carries at most 500 keys per map and 200 error fingerprints.

### Example report

```json
{
  "schemaVersion": 1,
  "installationId": "3f2b8c1e-5a47-4c0e-9d1b-7e6a2f4c8b90",
  "level": "usage",
  "periodStart": "2026-12-08T00:00:00.000Z",
  "periodEnd": "2026-12-09T00:00:00.000Z",
  "basic": {
    "version": "1.0.0",
    "deployment": "docker",
    "runtime": { "bun": "1.3.4", "os": "linux", "arch": "arm64" },
    "infrastructure": { "queue": "bullmq", "cache": "redis" },
    "plugins": { "firstParty": ["@checkstack/catalog-backend"], "thirdPartyCount": 0 },
    "sizes": { "catalog.systems": "11-50", "auth.users": "1-10" }
  },
  "usage": {
    "features": {
      "incident.incidents_opened": 3,
      "healthcheck.configurations_by_strategy.http": 12
    },
    "ia": {
      "routeViews": { "catalog.systems": 41 },
      "navSource": { "sidebar": 30, "commandPalette": 5, "breadcrumb": 2, "link": 12, "other": 3 },
      "legacyRedirects": 0,
      "notFound": 1
    }
  }
}
```

## What is never sent

Usage reporting never sends user ids, emails, names, free text, URLs, query strings, hostnames, IP addresses, system, check, incident or team names, configuration values, secrets, messages or stack traces. Error fingerprints contain the error class, the plugin id and a hash; never the message, the stack or any data. The Worker that receives the report does not read or store your IP address or any request header except `Content-Type`. Its only other endpoint that reads a header is a token-protected one the maintainers use for detailed aggregates; your instance never calls it.

## When and where it is sent

One report is sent per cluster per day, however many pods run. A scheduled job runs at 03:07 UTC, builds the report for the previous UTC day from counters stored in Postgres, and POSTs it to `https://usage.checkstack.dev/v1/report` with a 5 second timeout.

- On success, the counters that the report covered are deleted.
- On failure (a timeout, a network error or a non-2xx answer), the outcome is recorded as the last report status and the queue retries the job up to twice. Nothing else is retried.
- Counters older than 7 days are deleted even while reporting is off.
- While the level is `off`, nothing is collected and counter writes are no-ops. A change of level reaches every pod within about 10 seconds.
- A secondary instance, such as a PR preview, never collects or sends.

Browsers contribute page views and client errors. They batch counts in memory and send them about once a minute. When the tab is hidden or closed, the last batch is sent with a request that outlives the page, so it is not lost. Only signed-in users contribute, and the server drops anything the current level does not collect.

## The first-login consent step

The first time a platform administrator signs in after installing, Checkstack shows a dialog titled "Help shape what Checkstack builds next". It explains the promise, shows the levels and the exact payload for the chosen level, and offers two equally weighted answers: **Don't share** and **Share usage data** (which needs a level to be picked). Nothing is pre-selected. The choice is required: the dialog has no "Decide later" and no close button, and pressing Escape or clicking outside does nothing, so it stays until an administrator picks an answer. Nothing is sent until then.

The dialog is only shown to administrators who may manage usage reports, never in kiosk mode, and never when an environment variable fixes the level. It appears again when:

- no decision has been made yet;
- you opted in (any level except `off`) and a release added a new category of data. Reports keep following your previous choice until you answer;
- you declined and a new major release of Checkstack ships. You are asked once per major release, never repeatedly within one.

## Change the level, preview and review

Open **Settings > About this installation** and pick the **Usage reports** tab (`/settings/about/usage-reports`). You need the `usage-reporting.settings.manage` access rule; administrators hold it. The tab has three cards:

- **What to share** shows the current level, who set it (an administrator or the server administrator) and lets you pick `off`, `basic`, `usage` or `errors`.
- **Next report** shows exactly what a report would contain right now at the level you pick, without changing anything or sending it. It covers the current day so far, so you can see a level's payload before opting in.
- **Last report** shows the last report that was sent or attempted, when, and its status (`Delivered`, `Failed: timed out`, `Failed: server answered 503`, or `Not sent`).

Every signed-in user can see the current level on the About page. An agent can read the status, preview the next report and read the last one (`usage-reporting.getStatus`, `usage-reporting.previewReport` and `usage-reporting.getLastReport`), but it cannot change the level: consent is a human decision.

## Environment overrides

An environment variable pre-answers the choice. The administrator is not asked, and the settings page says "Set by your server administrator." and names the variables under **How to change this**.

```env
# Fix the level for every pod (off, basic, usage or errors).
CHECKSTACK_USAGE_REPORTING=basic

# The community convention: forces the level to off and wins over everything.
DO_NOT_TRACK=1
```

| Variable | Effect |
|----------|--------|
| `CHECKSTACK_USAGE_REPORTING` | `off`, `basic`, `usage` or `errors`. An unrecognized value is ignored with a warning in the log, and the administrator decides. |
| `DO_NOT_TRACK` | `1`, `true`, `yes` or `on` forces `off`. It wins over `CHECKSTACK_USAGE_REPORTING`. |
| `CHECKSTACK_USAGE_REPORTING_ENDPOINT` | Overrides the URL reports are POSTed to (an `http` or `https` URL). Default `https://usage.checkstack.dev/v1/report`. For tests and staging. |

> [!IMPORTANT]
> These variables are read by every pod. On a multi-pod deployment, set `CHECKSTACK_USAGE_REPORTING` or `DO_NOT_TRACK` on **every** pod (for example in the shared Helm values or the common environment of all replicas). A pod without the variable follows the level stored in the database, so a single pod missed would not honor the override.

## What the receiving service stores

The receiver is a Cloudflare Worker with a D1 database at `usage.checkstack.dev`.

- **Stored:** one row per installation id and day containing the validated report as JSON, plus the receive time, schema version, level, version and deployment. There is no column for an IP address, a user agent or any header.
- **Validation:** a report must match the same schema as above, be at most 256 KB, and cover a day within the last 90 days. The Worker accepts every released schema version, so an older Checkstack keeps reporting after the format grows; an unknown or future `schemaVersion` is rejected with 400. More than 2 reports per installation per UTC day get 429, and so does a new installation once 1000 others started reporting on the same UTC day; it can report again the next day.
- **Retention:** raw reports are deleted after 90 days. A daily job (06:00 UTC, after instances have sent the previous day's report) turns yesterday's reports into aggregate statistics, which are kept.
- **Public statistics:** `https://usage.checkstack.dev/` (a script-free page) and `https://usage.checkstack.dev/v1/stats` (JSON) publish aggregates only: active installations in the last 30 days, and breakdowns by version, deployment kind, level, plugin, size range, feature and page. Any breakdown value seen by fewer than 5 installations is folded into `other`, so a rare configuration cannot be picked out. Sizes that fewer than 5 installations report are published as one number of installations, with no size name or range.

> [!NOTE]
> Cloudflare itself sees requests at its edge. The maintainers' setup instructions say to enable no request logging on the Worker.

For how the Worker is built and deployed, see [Usage reporting internals](/checkstack/developer-guide/backend/usage-reporting/).
