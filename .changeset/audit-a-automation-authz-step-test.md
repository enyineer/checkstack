---
"@checkstack/automation-backend": major
"@checkstack/automation-common": major
---

Testing a step, and using a stored secret in an automation, need the matching rights.

BREAKING CHANGES:
- `testStep` needs manage on the automation instead of operate, because the caller supplies the step. Its `dryRun` and `execute` modes also need what saving the same step needs: the right to choose the automation's service account and to use the secrets of the step. Use `manualRun` to run a saved automation with operate.
- Without the permission to use secrets, you can only save a step that uses a secret as the automation already does: the same kind of step, address and script. Enter the value again, or ask someone who may use secrets in configuration.
