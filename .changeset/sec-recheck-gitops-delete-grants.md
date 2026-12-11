---
"@checkstack/gitops-common": major
"@checkstack/gitops-backend": patch
"@checkstack/catalog-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/satellite-backend": patch
---

A GitOps delete (deletion policy `auto`, or a confirmed orphan) now releases the deleted object's team grants exactly like the API delete. A kind that can delete names the contract procedure the API deletes the same object with (`deleteProcedure`), and the kind registry runs that procedure's declared `deletes` effect after the kind's `delete`. Systems, groups, environments, health checks, SLOs and automations deleted from Git no longer leave team grants behind.

BREAKING CHANGES:
- `EntityKindDefinition` is now a type (base interface `EntityKindDefinitionBase` plus `KindDeletion`). A kind with `delete` must also set `deleteProcedure` to its API delete procedure (for example `catalogContract.deleteSystem`); a `delete` without it no longer compiles.
