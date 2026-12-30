---
"@checkstack/automation-backend": patch
---

An automation with a `numeric_state` trigger that has no id keeps working after the upgrade from 0.x. The trigger moved to the health check plugin and its automatic id changed from `automation_numeric_state` to `healthcheck_numeric_state`, so a condition that compares `trigger.id` with the former id no longer matched, and pending `for` timers and counted `window` events were lost. An automation that refers to the former id now gets it as the id of its trigger, also when it comes from a GitOps repository. Timers and events follow their trigger. Automations that already use the new id are not changed.
