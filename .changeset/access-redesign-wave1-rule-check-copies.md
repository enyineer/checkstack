---
"@checkstack/auth-common": patch
"@checkstack/auth-backend": patch
"@checkstack/command-common": patch
"@checkstack/command-backend": patch
"@checkstack/catalog-common": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/secrets-common": patch
"@checkstack/secrets-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/navigation-backend": patch
"@checkstack/usage-reporting-backend": patch
"@checkstack/notification-backend": patch
---

Every hand-written copy of the access-rule check now uses the shared `isRuleGranted`, so holding a higher level of a rule (for example `foo.bar.manage`) satisfies the lower ones (`foo.bar.read`) everywhere: delegation and service-account bind checks (a caller holding `x.manage` may hand out `x.read`), command search and guest commands, automation run-as checks, health check, secrets, dashboards, telemetry sink, navigation, usage-reporting and notification-strategy gates.
