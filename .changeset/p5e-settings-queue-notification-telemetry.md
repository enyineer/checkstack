---
"@checkstack/queue-common": minor
"@checkstack/queue-backend": minor
"@checkstack/queue-frontend": minor
"@checkstack/cache-common": minor
"@checkstack/cache-backend": minor
"@checkstack/cache-frontend": minor
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-frontend": minor
"@checkstack/telemetry-common": minor
"@checkstack/telemetry-backend": minor
"@checkstack/telemetry-frontend": minor
"@checkstack/logstream-common": minor
"@checkstack/logstream-backend": minor
"@checkstack/logstream-frontend": minor
"@checkstack/metricstream-common": minor
"@checkstack/metricstream-backend": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/tracestream-common": minor
"@checkstack/tracestream-backend": minor
"@checkstack/tracestream-frontend": minor
---

Queue and cache, Notifications, Notification routing and Telemetry settings pages.

- Queue and cache (`/settings/queue-and-cache`) is owned by the queue plugin; the cache plugin contributes its section. `/infrastructure/config?tab=*` redirects to the matching section.
- Notifications (Personal: channels, subscriptions) and Notification routing (Organization: channels, retention, delivery attempts at `/settings/notification-routing/attempts`).
- Telemetry (`/settings/telemetry`): sources plus the log, metric and trace stream lists as sections (`/settings/telemetry/<kind>-streams`). Old `/<plugin>`, `/signals/<kind>/streams` and `/settings/telemetry-sources` URLs redirect. Stream detail pages stay under `/signals`.

Upgrade notes (not a breaking change to any package API):
- the `@checkstack/infrastructure-frontend` and `@checkstack/infrastructure-common` packages were removed together with `InfrastructureTabsSlot`; queue and cache pages register through settings descriptors instead. The stream plugins no longer add their own sidebar entries.
