---
"@checkstack/common": patch
"@checkstack/dashboards-backend": patch
"@checkstack/automation-common": patch
"@checkstack/automation-backend": patch
"@checkstack/healthcheck-backend": patch
---

`isDefault` on an access rule is documented as inert (deprecated; roles get access through capabilities). Dashboards that listed the replaced `users` role in their visible roles now point at Viewer (read from the auth `getReplacedRoles` procedure at boot, idempotent). Comments and tests now name the current `secrets.secret-reference.operate` rule.
