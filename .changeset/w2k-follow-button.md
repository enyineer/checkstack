---
"@checkstack/notification-common": minor
"@checkstack/notification-frontend": minor
"@checkstack/anomaly-common": patch
"@checkstack/dependency-common": patch
"@checkstack/healthcheck-common": patch
"@checkstack/incident-common": patch
"@checkstack/maintenance-common": patch
"@checkstack/satellite-common": patch
---

The Follow button of a list page is about that page. On Health checks it says "Follow health checks", its menu shows only health check alerts, and stopping it leaves your other follows alone. An alert type can name what it is about with the optional `things` of `defineAlertType`. The menu fits a phone, wraps long names and shows when more follows below.
