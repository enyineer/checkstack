---
"@checkstack/oncall-backend-api": minor
---

`ScheduleProvider.resolveAlert` now also receives `externalServiceId` (the same value as `createAlert`), because a provider whose alert API is keyed by the service (GoAlert's generic API) cannot close an alert without it. The package has not been released yet, so no published provider is affected. Adds the pure external-user matching shared by on-call and provider tests: `buildVerifiedEmailIndex`, `matchExternalUsers` and `normalizeEmail` (a manual mapping first, then a verified, non-placeholder email; an email two users share matches nobody).
