---
"@checkstack/backend-api": minor
"@checkstack/backend": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/telemetry-backend": minor
"@checkstack/gitops-frontend": minor
---

Upgrade safety of the 1.0 config bounds, and paging for the GitOps status lists.

- `@checkstack/backend-api` exports `parseStoredConfig({ schema, data, onBoundViolation })` and `Versioned.parseStoredAssumingV1({ rawData, onBoundViolation })`. Bounds enforce on WRITE; a READ of a stored config that only violates bound-type issues (`too_big`, `too_small`, string format or regex) keeps the stored value, still applies defaults to the rest, and reports the field paths once. Any other issue still throws.
- `ConfigService.get` (auth strategies, integration connections, notification channels, queue and cache configs) uses it and logs ONE warning per read naming the plugin, the config id and the field paths ("exceeds the 1.0 limit; save the config to fix"), so a config stored by 0.x that exceeds a tightened bound no longer fails to load after the upgrade.
- The health-check run executor (strategy and collector configs) and the telemetry source runner and derive dispatcher read stored configs the same way.
- GitOps status page: the Sync errors and Orphaned lists page through their entries (Previous / Next, using `total`) instead of showing only the first 100.
