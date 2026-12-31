---
"@checkstack/oncall-backend-api": minor
---

New package: the contract other plugins use to contribute to on-call. `ScheduleProvider` (`listShifts`, `listSchedules`, optional `createAlert` / `resolveAlert`), `ExternalUserRef` and `scheduleProviderExtensionPoint`. The native provider registers through the same extension point as external ones (GoAlert, PagerDuty), so resolution never branches on where a schedule lives.
