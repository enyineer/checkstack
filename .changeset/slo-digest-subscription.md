---
"@checkstack/slo-common": minor
"@checkstack/slo-backend": minor
"@checkstack/slo-frontend": minor
---

The weekly SLO digest is now delivered. Until now it was only emitted as the `slo.weekly.digest` hook, so nobody received it unless they built an automation on that trigger, although the docs promised delivery through notification channels.

- New "SLO digest" notification subscription (`slo.digest`), on a new `slo.digest` target with a single "All SLOs" resource. Subscribe from the bell on the SLOs page.
- Every Monday at 09:00 UTC the digest goes to its subscribers through the notification service, so channels, quiet hours and digest schedules apply. It lists the healthy, at risk and breaching counts plus the best performers and the objectives with the least error budget left, by system name. A breaching week is sent as a warning and a good week as info, never critical.
- Only users with the global SLO read or manage rule can subscribe to and receive the digest, because it names systems across every objective.
- The `slo.weekly.digest` hook and trigger are unchanged. If delivery fails, the failure is logged and the job does not fail.
