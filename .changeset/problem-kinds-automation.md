---
"@checkstack/automation-common": minor
"@checkstack/automation-backend": minor
"@checkstack/automation-frontend": minor
"@checkstack/slo-backend": minor
---

Automations open and close problems.

- New actions `automation.open_problem` (title, severity defaulting to error, optional system, environment, key and facts) and `automation.close_problem` (the same key fields and `recoveryMinutes`). One problem per automation and key; the key is derived from the system and environment when empty. Both produce the typed `automation.problem` artifact (`problemId`, `href`, `state`, `key`). Dry runs validate the whole step and report every issue at once.
- New kind `automation.problem` for these, readable through the automation.
- New kind `automation.run-failing`: a failed run opens it, the next successful run closes it; automation managers are told without a follow. Problems are deleted with their automation.
- AI guidance section "Opening and closing problems", evidence renderers, and the SLO template "Open a problem while an SLO's error budget is low".
- `RunChange` (the run store's change listener) now carries `automationId`, `errorMessage` and `triggerEventId`.
