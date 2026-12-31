---
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-frontend": minor
---

The health check editor now gives a plugin's field editor inside a check item's config form a host (`useCollectorEditorHost` in `@checkstack/healthcheck-common`): Test now for that item with `runTest({ upToStepId })` and the item's last result values, and the editor's rule rows as `RuleEditor` (with a new `flat` mode that offers rules only). Test now accepts an `upToStep` from the editor, so "Run up to this step" works from a step card.
