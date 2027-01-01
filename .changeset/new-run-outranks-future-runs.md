---
"@checkstack/healthcheck-backend": patch
---

A new result always counts as the newest one. Runs that an older version had
stored with a time in the future could still outrank the first new result on a
busy instance, or a satellite's result that arrived a few seconds after it ran,
so a new failure showed one run late.
