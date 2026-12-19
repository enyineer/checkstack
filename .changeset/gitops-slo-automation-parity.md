---
"@checkstack/slo-backend": patch
"@checkstack/automation-backend": patch
---

GitOps SLO and Automation writes use the same write path as the API. SLOs now get the initial downtime reconcile, cache invalidation, status broadcast and the check-on-system validation; deleting an SLO broadcasts its status. Automations now validate every action config and require the `run-as` application to exist (an invalid manifest fails the sync and the validator reports it), and secrets, outcome latches and problems are handled as for API writes.
