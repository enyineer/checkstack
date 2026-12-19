---
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/status-page-common": minor
---

Public status pages now agree with the app's status. The health widgets
(status banner, system health, group status) resolve each system by the same
rule Home and the Systems list use: the triage verdict (open incidents,
in-progress maintenance, failing checks, ...) combined with the measured check
health. A page no longer says "All systems operational" during an open major
incident, and a system that is Down in the app is no longer Operational on the
public page.

`@checkstack/status-page-common` adds `statusKindToPublic` (the one mapping from
the app's status vocabulary to the public one) and an optional `impact` on
incident items, which the incidents widget sets for open incidents and the
page-wide overall status now rolls up.
