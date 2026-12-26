---
"@checkstack/healthcheck-common": minor
"@checkstack/common": patch
---

Add the `healthCheckSettingsPage` descriptor (Settings > Platform > Health checks, gated on `setPlatformNotificationDefaults`) and its routes (`healthChecks`, `healthChecksSection`). Add `healthChecksIndexLegacyTarget` and `healthcheckLegacyRedirects` so `/health-checks?tab=configure` and `/healthcheck/config?tab=configure` lead to `/settings/health-checks`. `@checkstack/common` lists `healthcheck` under the reserved `/settings` mount.
