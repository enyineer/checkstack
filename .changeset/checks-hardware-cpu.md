---
"@checkstack/collector-hardware-backend": patch
---

The CPU collector no longer counts virtual machine guest time twice, and reports a load average of 0.00 instead of leaving it out. CPU usage on virtual machine hosts can read higher than before.
