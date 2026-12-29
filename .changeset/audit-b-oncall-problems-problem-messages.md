---
"@checkstack/problems-common": minor
"@checkstack/problems-backend-api": minor
"@checkstack/problems-backend": minor
"@checkstack/problems-frontend": patch
"@checkstack/automation-backend": minor
"@checkstack/automation-backend-api": minor
"@checkstack/maintenance-backend": patch
"@checkstack/healthcheck-backend": patch
---

Problems tell automations and on-call paging about every change, once and in time.

- Automations and on-call pages start before the problem's notifications are sent. A slow or failing mail server no longer delays or drops them, and several backends no longer start them twice.
- New trigger **Problem no longer silenced** (`automation.problem_unmuted`): a maintenance window or incident ended and the problem it silenced is still open.
- A problem that got worse during a silence sends its "escalated" message when the silence ends, if it is still that bad.
- Pausing a health check, or switching it off for a system, closes its open problems. Deleting a system announces its open problems as resolved, so on-call pages end.
- The problem timeline names a maintenance window or an incident only to people who may see it.
- A source whose clock runs ahead no longer blocks the reports after it.
- The problem list shows an error instead of an empty list while access cannot be checked.
