---
"@checkstack/automation-backend": minor
---

Actions can now declare a richer dry run. `ActionResult.dryRun` carries a summary and the exact payload, and `dryRunPlan`, `dryRunProblems`, `redactHeaders` and `redactSecretsInText` are exported for plugins. The built-in `log`, `notify_user` and `ai_analyze` actions report what they would do (the model is not called), and the dry-run report is returned by `testStep`.
