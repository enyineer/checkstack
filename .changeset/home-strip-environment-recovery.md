---
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/triage-frontend": minor
"@checkstack/catalog-backend": minor
"@checkstack/maintenance-backend": minor
"@checkstack/screenshots": patch
---

Home's task strip honours the top-bar environment (`triage.getMyTasks` takes `environmentId`; the catalog contributes `listSystemIdsInEnvironment` to the triage directory, and task sources receive the narrowed `systemIds` and `environmentId`). Maintenance adds `maintenance_upcoming` tasks: the next windows within 7 days on systems the user can read, not only for maintenance managers. An acknowledgement (and its follow-up) is now cleared as soon as a source reports that the system recovered, with the 15-minute sweep kept as a backstop. The screenshot seed fills the strip (an acknowledged system, a snoozed system, an on-call contact and an upcoming maintenance) and the capture adds a `home-triage` shot.
