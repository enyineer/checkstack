---
"@checkstack/automation-backend": patch
---

Secret values read for a run are removed from memory whenever this instance stops executing the run, also when resuming it is canceled or fails.
