---
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-frontend": minor
---

The rolled-up row of the dashboards "Health status" panel is named after its system ("Checkout API (overall)", or "Overall status" when the name is unknown) instead of the bare word "System", in the app and on wall screens. `buildHealthStatusFrame` takes an optional `systemName`.
