---
"@checkstack/automation-backend": major
---

A `stop` or a failing `condition` inside a `parallel` branch now ends the run.

BREAKING CHANGES:
- Before, only the branch ended and the steps after the `parallel` still ran. To guard a single branch without ending the run, use a `choose`.
- A `condition` step with `continue_on_error: true` now lets the run go on when the condition does not hold, as documented. Remove the flag to keep stopping.
