---
"@checkstack/automation-backend": patch
---

Converting webhook subscriptions of early versions into automations is tried again in the background when the subscriptions cannot be read or an automation cannot be stored. Before, this waited for the next start without an error. Only one instance converts at a time.
