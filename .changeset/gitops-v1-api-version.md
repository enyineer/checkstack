---
"@checkstack/gitops-common": minor
"@checkstack/gitops-backend": minor
"@checkstack/gitops-frontend": minor
"@checkstack/catalog-backend": minor
"@checkstack/automation-backend": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/slo-backend": minor
"@checkstack/satellite-backend": minor
"@checkstack/dependency-backend": minor
"@checkstack/anomaly-backend": minor
---

The current GitOps manifest `apiVersion` is now `checkstack.io/v1`. Kinds are stable from 1.0, so the envelope no longer advertises an alpha version: kind examples, generated JSON Schemas, the AI writing-files guidance, the Validate YAML panel, `gitops.validateManifest` output and stored provenance all use `checkstack.io/v1`.

`checkstack.io/v1alpha1` stays accepted forever as an alias of `checkstack.io/v1`: a repository that still writes it keeps syncing unchanged, with no warning. The kind registry normalizes the alias on every lookup, so one registered kind answers to both spellings. Stored provenance rows are rewritten to the current version on their next sync, and the persisted kind id snapshot migrates the old spelling forward.
