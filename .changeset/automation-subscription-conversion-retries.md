---
"@checkstack/automation-backend": patch
---

Converting webhook subscriptions of early versions into automations is tried again in the background when the subscriptions cannot be read or an automation cannot be stored. Before, this waited for the next start without an error. The converted automations then also get the current format and their secrets move to the secret store without a restart, even when some subscriptions still have to wait. Only one instance converts at a time.
