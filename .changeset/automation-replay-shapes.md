---
"@checkstack/automation-backend": patch
"@checkstack/automation-frontend": patch
---

Testing a step or a script with the data of a past run now uses the same shape as a real run: `artifacts.<actionId>.<name>` for step results, and `var` is filled from the run's variables while the run is in progress.
